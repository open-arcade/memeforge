// MEMEFORGE_PARTY_V2_SERVER — this is the NEW multiplayer server.
// The homepage is explicitly served from /public/index.html at GET /.

"use strict";

const express = require("express");
const http = require("http");
const path = require("path");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: true, methods: ["GET", "POST"] },
  pingInterval: 25000,
  pingTimeout: 20000
});

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, "public");
const INDEX_FILE = path.join(PUBLIC_DIR, "index.html");
const VERSION = "memeforge-party-v2.0.0";

app.disable("x-powered-by");
app.use(express.json({ limit: "32kb" }));
app.use(express.static(PUBLIC_DIR, { extensions: ["html"] }));

// Explicit homepage route: this prevents the old "Cannot GET /" deployment issue.
app.get("/", (_req, res) => {
  res.sendFile(INDEX_FILE, (err) => {
    if (err) {
      console.error("Could not serve homepage:", err);
      if (!res.headersSent) {
        res.status(500).send("MemeForge Party could not find public/index.html. Check the GitHub folder structure.");
      }
    }
  });
});

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    app: "MemeForge Party",
    version: VERSION,
    homepage: require("fs").existsSync(INDEX_FILE)
  });
});

const FALLBACK_TEMPLATES = [
  { id: "181913649", name: "Drake Hotline Bling", url: "https://i.imgflip.com/30b1gx.jpg" },
  { id: "112126428", name: "Distracted Boyfriend", url: "https://i.imgflip.com/1ur9b0.jpg" },
  { id: "87743020", name: "Two Buttons", url: "https://i.imgflip.com/1g8my4.jpg" },
  { id: "124822590", name: "Left Exit 12 Off Ramp", url: "https://i.imgflip.com/22bdq6.jpg" },
  { id: "131087935", name: "Running Away Balloon", url: "https://i.imgflip.com/261o3j.jpg" },
  { id: "129242436", name: "Change My Mind", url: "https://i.imgflip.com/24y43o.jpg" },
  { id: "438680", name: "Batman Slapping Robin", url: "https://i.imgflip.com/9ehk.jpg" },
  { id: "102156234", name: "Mocking SpongeBob", url: "https://i.imgflip.com/1otk96.jpg" }
];

let templateCache = null;
let templateCacheAt = 0;

async function getTemplates() {
  const now = Date.now();
  if (templateCache && now - templateCacheAt < 30 * 60 * 1000) return templateCache;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const response = await fetch("https://api.imgflip.com/get_memes", { signal: controller.signal });
    clearTimeout(timeout);

    if (response.ok) {
      const body = await response.json();
      if (body.success && body.data && Array.isArray(body.data.memes)) {
        const usable = body.data.memes
          .filter((m) => m && m.id && m.name && typeof m.url === "string")
          .slice(0, 60)
          .map((m) => ({ id: String(m.id), name: String(m.name).slice(0, 80), url: m.url }));
        if (usable.length) {
          templateCache = usable;
          templateCacheAt = now;
          return templateCache;
        }
      }
    }
  } catch (error) {
    console.warn("Imgflip template list unavailable; using built-in fallback list:", error.message);
  }

  templateCache = FALLBACK_TEMPLATES;
  templateCacheAt = now;
  return templateCache;
}

app.get("/api/templates", async (_req, res) => {
  const templates = await getTemplates();
  res.set("Cache-Control", "public, max-age=900");
  res.json({ success: true, templates });
});

const rooms = new Map();
const MAX_PLAYERS = 8;
const WRITE_SECONDS = 60;
const VOTE_SECONDS = 45;

function cleanText(value, maxLength = 100) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, maxLength);
}

function cleanName(value) {
  return cleanText(value, 18).replace(/\s+/g, " ") || "Meme Goblin";
}

function makeCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code;
  do {
    code = Array.from({ length: 5 }, () => alphabet[crypto.randomInt(alphabet.length)]).join("");
  } while (rooms.has(code));
  return code;
}

function clearRoomTimer(room) {
  if (room.timer) clearTimeout(room.timer);
  room.timer = null;
}

function getPlayerList(room) {
  return Array.from(room.players.values()).map((p) => ({
    id: p.id,
    name: p.name,
    isHost: p.id === room.hostId,
    submitted: room.submissions.has(p.id)
  }));
}

function calculateScore(room, submissionId) {
  const votes = room.votes.get(submissionId);
  if (!votes) return { score: 0, up: 0, down: 0 };
  let up = 0;
  let down = 0;
  for (const value of votes.values()) {
    if (value === 1) up++;
    if (value === -1) down++;
  }
  return { score: up - down, up, down };
}

function getRoomState(room, viewerId) {
  const state = {
    code: room.code,
    phase: room.phase,
    round: room.round,
    hostId: room.hostId,
    yourId: viewerId,
    players: getPlayerList(room),
    timerEndsAt: room.timerEndsAt || null,
    message: room.message || ""
  };

  if (room.phase === "voting") {
    state.submissions = Array.from(room.submissions.values()).map((submission) => {
      const score = calculateScore(room, submission.id);
      const myVote = room.votes.get(submission.id)?.get(viewerId) || 0;
      return {
        id: submission.id,
        templateId: submission.templateId,
        templateUrl: submission.templateUrl,
        templateName: submission.templateName,
        topText: submission.topText,
        bottomText: submission.bottomText,
        isMine: submission.playerId === viewerId,
        myVote,
        score: score.score
      };
    });
  }

  if (room.phase === "results") {
    state.results = Array.from(room.submissions.values()).map((submission) => {
      const score = calculateScore(room, submission.id);
      const player = room.players.get(submission.playerId);
      return {
        id: submission.id,
        playerName: player ? player.name : submission.playerName,
        templateUrl: submission.templateUrl,
        templateName: submission.templateName,
        topText: submission.topText,
        bottomText: submission.bottomText,
        score: score.score,
        up: score.up,
        down: score.down
      };
    }).sort((a, b) => b.score - a.score || b.up - a.up);
    state.winner = state.results.length ? state.results[0].playerName : null;
  }

  return state;
}

function broadcastRoom(room) {
  for (const player of room.players.values()) {
    io.to(player.id).emit("roomState", getRoomState(room, player.id));
  }
}

function endRoundToResults(room, message = "") {
  if (room.phase === "results") return;
  clearRoomTimer(room);
  room.phase = "results";
  room.timerEndsAt = null;
  room.message = message;
  broadcastRoom(room);
}

function beginVoting(room) {
  if (room.phase !== "writing") return;
  clearRoomTimer(room);

  if (room.submissions.size < 2) {
    endRoundToResults(room, "Not enough memes were submitted for voting. Start another round and try again!");
    return;
  }

  room.phase = "voting";
  room.message = "Voting is open. Rate every meme except your own!";
  room.timerEndsAt = Date.now() + VOTE_SECONDS * 1000;
  room.timer = setTimeout(() => endRoundToResults(room), VOTE_SECONDS * 1000);
  broadcastRoom(room);
}

async function startRound(room) {
  if (room.players.size < 2) {
    room.message = "You need at least 2 players to start.";
    broadcastRoom(room);
    return;
  }

  clearRoomTimer(room);
  room.round += 1;
  room.phase = "writing";
  room.message = "Make something cursed. You have 60 seconds.";
  room.submissions = new Map();
  room.votes = new Map();
  room.timerEndsAt = Date.now() + WRITE_SECONDS * 1000;
  room.timer = setTimeout(() => beginVoting(room), WRITE_SECONDS * 1000);
  broadcastRoom(room);
}

function leaveRoom(socket, intentional = false) {
  const code = socket.data.roomCode;
  if (!code) return;
  const room = rooms.get(code);
  socket.data.roomCode = null;
  socket.leave(code);
  if (!room) return;

  room.players.delete(socket.id);
  if (room.players.size === 0) {
    clearRoomTimer(room);
    rooms.delete(code);
    return;
  }

  if (room.hostId === socket.id) {
    room.hostId = room.players.keys().next().value;
    room.message = "The host left, so a new host has been selected.";
  } else if (intentional) {
    room.message = "A player left the room.";
  }
  broadcastRoom(room);
}

io.on("connection", (socket) => {
  socket.on("createRoom", async (payload = {}, ack = () => {}) => {
    if (socket.data.roomCode) leaveRoom(socket);
    const name = cleanName(payload.name);
    const code = makeCode();
    const room = {
      code,
      hostId: socket.id,
      players: new Map([[socket.id, { id: socket.id, name }]]),
      phase: "lobby",
      round: 0,
      submissions: new Map(),
      votes: new Map(),
      timer: null,
      timerEndsAt: null,
      message: "Room created. Send the code to your friends!"
    };
    rooms.set(code, room);
    socket.data.roomCode = code;
    socket.join(code);
    ack({ ok: true, code });
    broadcastRoom(room);
  });

  socket.on("joinRoom", (payload = {}, ack = () => {}) => {
    const code = cleanText(payload.code, 5).toUpperCase();
    const name = cleanName(payload.name);
    const room = rooms.get(code);

    if (!room) return ack({ ok: false, error: "Room not found. Check the code and try again." });
    if (room.phase !== "lobby") return ack({ ok: false, error: "This round has already started. Ask the host to open a new room." });
    if (room.players.size >= MAX_PLAYERS) return ack({ ok: false, error: "This room is full (8 players maximum)." });

    if (socket.data.roomCode) leaveRoom(socket);
    room.players.set(socket.id, { id: socket.id, name });
    socket.data.roomCode = code;
    socket.join(code);
    ack({ ok: true, code });
    room.message = `${name} joined the chaos.`;
    broadcastRoom(room);
  });

  socket.on("startRound", async (_payload, ack = () => {}) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room) return ack({ ok: false, error: "You are not in a room." });
    if (room.hostId !== socket.id) return ack({ ok: false, error: "Only the host can start the round." });
    if (room.phase !== "lobby" && room.phase !== "results") return ack({ ok: false, error: "A round is already running." });
    if (room.players.size < 2) return ack({ ok: false, error: "You need at least 2 players." });
    ack({ ok: true });
    await startRound(room);
  });

  socket.on("submitMeme", async (payload = {}, ack = () => {}) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.phase !== "writing") return ack({ ok: false, error: "The meme-making phase is closed." });
    if (room.submissions.has(socket.id)) return ack({ ok: false, error: "You already submitted this round." });

    const templates = await getTemplates();
    const template = templates.find((item) => item.id === String(payload.templateId));
    if (!template) return ack({ ok: false, error: "That template is unavailable. Choose another one." });

    const topText = cleanText(payload.topText, 100);
    const bottomText = cleanText(payload.bottomText, 100);
    if (!topText && !bottomText) return ack({ ok: false, error: "Add at least one caption before submitting." });

    const player = room.players.get(socket.id);
    const submission = {
      id: crypto.randomUUID(),
      playerId: socket.id,
      playerName: player ? player.name : "Player",
      templateId: template.id,
      templateUrl: template.url,
      templateName: template.name,
      topText,
      bottomText
    };

    room.submissions.set(socket.id, submission);
    ack({ ok: true });
    room.message = `${room.submissions.size}/${room.players.size} memes submitted.`;
    broadcastRoom(room);
    if (room.submissions.size >= room.players.size) beginVoting(room);
  });

  socket.on("castVote", (payload = {}, ack = () => {}) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.phase !== "voting") return ack({ ok: false, error: "Voting is closed." });

    const target = Array.from(room.submissions.values()).find((item) => item.id === String(payload.submissionId));
    if (!target) return ack({ ok: false, error: "That meme is no longer available." });
    if (target.playerId === socket.id) return ack({ ok: false, error: "You cannot vote on your own meme." });

    const value = Number(payload.value);
    if (value !== 1 && value !== -1) return ack({ ok: false, error: "Choose an upvote or downvote." });

    if (!room.votes.has(target.id)) room.votes.set(target.id, new Map());
    room.votes.get(target.id).set(socket.id, value);
    ack({ ok: true });
    broadcastRoom(room);
  });

  socket.on("leaveRoom", () => leaveRoom(socket, true));

  socket.on("disconnect", () => leaveRoom(socket));
});

app.get("/api", (_req, res) => {
  res.json({ app: "MemeForge Party", version: VERSION, routes: ["/", "/api/health", "/api/templates"] });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`MemeForge Party v2 running on port ${PORT}`);
  console.log(`Serving homepage from: ${INDEX_FILE}`);
});
