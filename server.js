require("dotenv").config();
const express = require("express");
const http = require("http");
const path = require("path");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 2e6 });
const PORT = process.env.PORT || 3000;
app.use(express.static(path.join(__dirname, "public")));
app.get("/api/health", (_req, res) => res.json({ ok: true, service: "MemeForge Party" }));
app.get("/api/templates", async (_req, res) => {
  try {
    const response = await fetch("https://api.imgflip.com/get_memes");
    if (!response.ok) throw new Error("Imgflip request failed");
    const payload = await response.json();
    if (!payload.success) throw new Error("Imgflip did not return templates");
    res.json({ memes: payload.data.memes || [] });
  } catch (error) {
    console.error("Template loading failed:", error);
    res.status(502).json({ error: "Could not load templates right now." });
  }
});

const rooms = new Map();
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function makeCode() {
  let code;
  do { code = Array.from({length: 5}, () => alphabet[Math.floor(Math.random()*alphabet.length)]).join(""); }
  while (rooms.has(code));
  return code;
}
function safeRoom(room) {
  return {
    code: room.code, phase: room.phase, hostId: room.hostId,
    round: room.round, endsAt: room.endsAt,
    players: [...room.players.values()].map(p => ({ id:p.id, name:p.name, score:p.score, submitted:!!room.submissions[p.id] })),
    submissions: room.phase === "voting" || room.phase === "results"
      ? Object.values(room.submissions).map(s => ({
          id:s.id, playerId: room.phase === "results" ? s.playerId : null,
          name: room.phase === "results" ? (room.players.get(s.playerId)?.name || "A mysterious meme goblin") : null,
          image:s.image, text:s.text,
          up:Object.values(room.votes).filter(v=>v.target===s.id && v.value===1).length,
          down:Object.values(room.votes).filter(v=>v.target===s.id && v.value===-1).length,
          myVote: null
        })) : []
  };
}
function emitRoom(room) {
  const snapshot = safeRoom(room);
  for (const p of room.players.values()) {
    const personal = {...snapshot, submissions:snapshot.submissions.map(s=>{
      const original = Object.values(room.submissions).find(item => item.id === s.id);
      return {
        ...s, myVote: room.votes[p.id+"_"+s.id]?.value || 0,
        canVote: !!original && original.playerId !== p.id
      };
    })};
    io.to(p.id).emit("room:update", personal);
  }
}
function beginVoting(room) {
  if (room.phase !== "making") return;
  room.phase = "voting";
  room.endsAt = Date.now() + 45000;
  emitRoom(room);
  setTimeout(() => {
    if (rooms.get(room.code) !== room || room.phase !== "voting") return;
    finishRound(room);
  }, 45000);
}
function finishRound(room) {
  room.phase = "results";
  room.endsAt = 0;
  const totals = {};
  for (const sub of Object.values(room.submissions)) totals[sub.playerId] = 0;
  for (const vote of Object.values(room.votes)) {
    const sub = Object.values(room.submissions).find(s=>s.id===vote.target);
    if (sub) totals[sub.playerId] = (totals[sub.playerId] || 0) + vote.value;
  }
  for (const [id, value] of Object.entries(totals)) {
    const p = room.players.get(id); if (p) p.score += value;
  }
  emitRoom(room);
}
io.on("connection", socket => {
  socket.on("room:create", ({name}, cb=()=>{}) => {
    const code = makeCode();
    const room = {code, hostId:socket.id, phase:"lobby", round:0, endsAt:0,
      players:new Map(), submissions:{}, votes:{}};
    room.players.set(socket.id, {id:socket.id, name:String(name||"Meme Goblin").slice(0,18), score:0});
    rooms.set(code, room); socket.join(code); cb({ok:true, code}); emitRoom(room);
  });
  socket.on("room:join", ({code,name}, cb=()=>{}) => {
    code = String(code||"").toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) return cb({ok:false, error:"Room not found. Check the code!"});
    if (room.phase !== "lobby") return cb({ok:false, error:"This game has already started."});
    if (room.players.size >= 8) return cb({ok:false, error:"Room is full (8 players max)."});
    room.players.set(socket.id, {id:socket.id, name:String(name||"Meme Goblin").slice(0,18), score:0});
    socket.join(code); cb({ok:true, code}); emitRoom(room);
  });
  socket.on("game:start", cb=>(() => {
    const room = [...rooms.values()].find(r=>r.players.has(socket.id));
    if (!room || room.hostId !== socket.id) return;
    if (room.players.size < 2) return cb && cb({ok:false,error:"You need at least 2 players."});
    room.round++; room.phase="making"; room.submissions={}; room.votes={};
    room.endsAt=Date.now()+60000; emitRoom(room);
    setTimeout(()=>{ if(rooms.get(room.code)===room && room.phase==="making") beginVoting(room); },60000);
    if (cb) cb({ok:true});
  })());
  socket.on("meme:submit", ({image,text}, cb=()=>{}) => {
    const room = [...rooms.values()].find(r=>r.players.has(socket.id));
    if (!room || room.phase!=="making") return cb({ok:false,error:"The meme round isn't open."});
    if (room.submissions[socket.id]) return cb({ok:false,error:"You already submitted!"});
    if (typeof image!=="string" || !image.startsWith("data:image/") || image.length>1_500_000)
      return cb({ok:false,error:"That image is too large or invalid. Try a smaller template."});
    room.submissions[socket.id]={id:socket.id+"_"+Date.now(), playerId:socket.id, image, text:String(text||"").slice(0,160)};
    cb({ok:true}); emitRoom(room);
    if (Object.keys(room.submissions).length===room.players.size) beginVoting(room);
  });
  socket.on("vote:cast", ({target,value}, cb=()=>{}) => {
    const room = [...rooms.values()].find(r=>r.players.has(socket.id));
    if (!room || room.phase!=="voting") return cb({ok:false,error:"Voting is closed."});
    const sub=Object.values(room.submissions).find(s=>s.id===target);
    if (!sub || sub.playerId===socket.id) return cb({ok:false,error:"You can't vote for that meme."});
    const key=socket.id+"_"+target;
    if (room.votes[key]) return cb({ok:false,error:"You've already voted on this meme."});
    if (value!==1 && value!==-1) return cb({ok:false,error:"Invalid vote."});
    room.votes[key]={target,value}; cb({ok:true}); emitRoom(room);
  });
  socket.on("game:next", cb=>(() => {
    const room=[...rooms.values()].find(r=>r.players.has(socket.id));
    if(!room || room.hostId!==socket.id || room.phase!=="results") return;
    room.round++; room.phase="making"; room.submissions={}; room.votes={}; room.endsAt=Date.now()+60000; emitRoom(room);
    setTimeout(()=>{if(rooms.get(room.code)===room && room.phase==="making") beginVoting(room);},60000);
    if(cb) cb({ok:true});
  })());
  socket.on("disconnect", () => {
    for (const [code,room] of rooms) {
      if (!room.players.has(socket.id)) continue;
      room.players.delete(socket.id);
      if (!room.players.size) { rooms.delete(code); break; }
      if (room.hostId===socket.id) room.hostId=room.players.keys().next().value;
      if (room.phase==="making" && Object.keys(room.submissions).length===room.players.size) beginVoting(room);
      emitRoom(room); break;
    }
  });
});
server.listen(PORT, "0.0.0.0", () => console.log(`MemeForge Party listening on ${PORT}`));
