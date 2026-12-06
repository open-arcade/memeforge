require('dotenv').config();
const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: true } });
const PORT = process.env.PORT || 3000;
const rooms = new Map();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.get('/api/health', (_req,res) => res.json({ok:true, service:'memeforge-party'}));
app.get('/api/templates', async (_req,res) => {
  try { const r = await fetch('https://api.imgflip.com/get_memes'); const j = await r.json(); if (!j.success) throw new Error('Imgflip unavailable'); res.json({memes:j.data.memes || []}); }
  catch(e) { console.error(e); res.status(502).json({error:'Could not load meme templates right now.'}); }
});
app.post('/api/caption', async (req,res) => {
  const key = process.env.IMGFLIP_API_KEY;
  if (!key) return res.status(503).json({error:'Meme generation needs IMGFLIP_API_KEY in Render Environment.'});
  const {templateId, top='', bottom=''} = req.body || {};
  if (!templateId || (!String(top).trim() && !String(bottom).trim())) return res.status(400).json({error:'Choose a template and write a caption.'});
  const form = new URLSearchParams({template_id:String(templateId), text0:String(top).slice(0,250), text1:String(bottom).slice(0,250)});
  try { const r = await fetch('https://api.imgflip.com/caption_image', {method:'POST',headers:{'Authorization':`Bearer ${key}`,'Content-Type':'application/x-www-form-urlencoded'},body:form}); const j=await r.json(); if(!j.success) return res.status(502).json({error:j.error_message || 'Imgflip could not create that meme.'}); res.json({imageUrl:j.data.url,pageUrl:j.data.page_url}); }
  catch(e) { console.error(e); res.status(502).json({error:'Meme generation failed. Try again.'}); }
});
app.get('*', (_req,res) => res.sendFile(path.join(__dirname,'public','index.html')));
function code(){ let s=''; const chars='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; do { s=''; for(let i=0;i<5;i++) s+=chars[Math.floor(Math.random()*chars.length)]; } while(rooms.has(s)); return s; }
function cleanName(s){ return String(s||'Player').trim().replace(/[<>]/g,'').slice(0,18) || 'Player'; }
function playerBySocket(room,sid){ return [...room.players.values()].find(p=>p.socketId===sid); }
function publicRoom(room){ return {code:room.code,hostId:room.hostId,phase:room.phase,round:room.round,rounds:room.rounds,deadline:room.deadline,players:[...room.players.values()].map(p=>({id:p.id,name:p.name,score:p.score,connected:p.connected,submitted:room.submissions.has(p.id)})),submissions:room.phase==='results' ? [...room.submissions.values()].map(s=>({...s, votes:Object.values(s.votes).reduce((a,v)=>a+v,0), up:Object.values(s.votes).filter(v=>v===1).length, down:Object.values(s.votes).filter(v=>v===-1).length})) : room.phase==='voting' ? [...room.submissions.values()].map(s=>({id:s.id,ownerId:s.ownerId,imageUrl:s.imageUrl,votes:Object.values(s.votes).reduce((a,v)=>a+v,0)})) : []}; }
function emitRoom(room){ io.to(room.code).emit('room:update', publicRoom(room)); }
function endPhase(room){ if(room.timer) clearTimeout(room.timer); room.timer=null; }
function setPhaseTimer(room,ms,fn){ endPhase(room); room.deadline=Date.now()+ms; room.timer=setTimeout(()=>{ if(rooms.get(room.code)===room) fn(); },ms); }
function startVoting(room){ if(room.phase!=='creating') return; room.phase='voting'; const arr=[...room.submissions.values()]; for(let i=arr.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[arr[i],arr[j]]=[arr[j],arr[i]];} room.voteOrder=arr.map(s=>s.id); setPhaseTimer(room,45000,()=>finishRound(room)); emitRoom(room); }
function finishRound(room){ if(room.phase!=='voting') return; endPhase(room); room.phase='results'; for(const s of room.submissions.values()){ const up=Object.values(s.votes).filter(v=>v===1).length; const down=Object.values(s.votes).filter(v=>v===-1).length; s.up=up;s.down=down;s.net=up-down; const owner=room.players.get(s.ownerId); if(owner) owner.score+=s.net; } room.deadline=0; emitRoom(room); }
function startRound(room){ endPhase(room); room.round++; room.phase='creating'; room.submissions=new Map(); room.voteOrder=[]; setPhaseTimer(room,90000,()=>startVoting(room)); emitRoom(room); }
function removePlayer(room,p){ room.players.delete(p.id); if(room.hostId===p.id){ const next=room.players.values().next().value; room.hostId=next?next.id:null; } if(!room.players.size){endPhase(room);rooms.delete(room.code);return;} if(room.phase==='creating' && room.players.size>=2 && [...room.players.values()].every(x=>room.submissions.has(x.id))) startVoting(room); emitRoom(room); }
io.on('connection', socket=>{
 socket.on('room:create', ({name,playerId}={})=>{ const id=String(playerId||socket.id).slice(0,80); const room={code:code(),hostId:id,players:new Map(),phase:'lobby',round:0,rounds:5,submissions:new Map(),voteOrder:[],deadline:0,timer:null}; room.players.set(id,{id,name:cleanName(name),socketId:socket.id,connected:true,score:0}); rooms.set(room.code,room); socket.join(room.code); socket.data={room:room.code,playerId:id}; socket.emit('room:joined',{playerId:id,room:publicRoom(room)}); emitRoom(room); });
 socket.on('room:join',({code:raw,name,playerId}={})=>{const room=rooms.get(String(raw||'').toUpperCase()); if(!room)return socket.emit('game:error','Room not found. Check the code.'); const id=String(playerId||socket.id).slice(0,80); let p=room.players.get(id); if(!p && room.players.size>=8)return socket.emit('game:error','This room is full (8 players max).'); if(!p){if(room.phase!=='lobby')return socket.emit('game:error','This game has already started.');p={id,name:cleanName(name),score:0};room.players.set(id,p);} p.name=cleanName(name||p.name);p.socketId=socket.id;p.connected=true;socket.join(room.code);socket.data={room:room.code,playerId:id};socket.emit('room:joined',{playerId:id,room:publicRoom(room)});emitRoom(room);});
 socket.on('room:reconnect',({code:raw,playerId}={})=>{const room=rooms.get(String(raw||'').toUpperCase());const p=room&&room.players.get(String(playerId||''));if(!p)return socket.emit('game:error','That room session is no longer available. Ask the host for a new code.');p.socketId=socket.id;p.connected=true;socket.join(room.code);socket.data={room:room.code,playerId:p.id};socket.emit('room:joined',{playerId:p.id,room:publicRoom(room)});emitRoom(room);});
 socket.on('game:start',()=>{const room=rooms.get(socket.data.room);const p=room&&playerBySocket(room,socket.id);if(!room||!p||room.hostId!==p.id)return socket.emit('game:error','Only the host can start.');if(room.phase!=='lobby'||room.players.size<2)return socket.emit('game:error','You need at least 2 players.');room.round=0;for(const x of room.players.values())x.score=0;startRound(room);});
 socket.on('meme:submit',({imageUrl,templateName}={})=>{const room=rooms.get(socket.data.room);const p=room&&playerBySocket(room,socket.id);if(!room||!p||room.phase!=='creating')return;if(Date.now()>room.deadline)return socket.emit('game:error','Time is up!');if(room.submissions.has(p.id))return socket.emit('game:error','You already submitted this round.');if(typeof imageUrl!=='string'||!/^https:\/\/i\.imgflip\.com\//.test(imageUrl))return socket.emit('game:error','That meme image is not valid.');room.submissions.set(p.id,{id:p.id,ownerId:p.id,ownerName:p.name,imageUrl,templateName:String(templateName||'Meme').slice(0,80),votes:{}});emitRoom(room);if([...room.players.values()].every(x=>room.submissions.has(x.id)))startVoting(room);});
 socket.on('vote:cast',({submissionId,value}={})=>{const room=rooms.get(socket.data.room);const p=room&&playerBySocket(room,socket.id);if(!room||!p||room.phase!=='voting')return;if(value!==1&&value!==-1)return socket.emit('game:error','Invalid vote.');const s=room.submissions.get(String(submissionId));if(!s)return socket.emit('game:error','Meme not found.');if(s.ownerId===p.id)return socket.emit('game:error','You cannot vote on your own meme.');if(Object.prototype.hasOwnProperty.call(s.votes,p.id))return socket.emit('game:error','You already voted on this meme.');s.votes[p.id]=value;io.to(room.code).emit('vote:progress',{submissionId:s.id,count:Object.keys(s.votes).length});const eligible=[...room.players.keys()].filter(id=>id!==s.ownerId);if([...room.submissions.values()].every(sub=>eligible.every(id=>Object.prototype.hasOwnProperty.call(sub.votes,id))))finishRound(room);else emitRoom(room);});
 socket.on('round:next',()=>{const room=rooms.get(socket.data.room);const p=room&&playerBySocket(room,socket.id);if(!room||!p||room.hostId!==p.id)return socket.emit('game:error','Only the host can continue.');if(room.phase!=='results')return;if(room.round>=room.rounds){room.phase='finished';emitRoom(room);}else startRound(room);});
 socket.on('room:leave',()=>{const room=rooms.get(socket.data.room);const p=room&&playerBySocket(room,socket.id);if(room&&p){socket.leave(room.code);removePlayer(room,p);}socket.data={};});
 socket.on('disconnect',()=>{const room=rooms.get(socket.data.room);const p=room&&playerBySocket(room,socket.id);if(p){p.connected=false;setTimeout(()=>{const live=rooms.get(room.code);const still=live&&live.players.get(p.id);if(still&&!still.connected){removePlayer(live,still);}},30000);emitRoom(room);}});
});
server.listen(PORT,'0.0.0.0',()=>console.log(`MemeForge party server listening on ${PORT}`));
