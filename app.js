const socket = io();
const $ = id => document.getElementById(id);
let roomCode="", isHost=false, latestRoom=null, templates=[], timerHandle=null, submitted=false;
const sections=["home","lobby","game"];
function show(name){sections.forEach(s=>$(s).classList.toggle("hidden",s!==name));}
function username(){return $("username").value.trim()||"Meme Goblin";}
function err(id,msg){$(id).textContent=msg||"";}
function enterRoom(code){roomCode=code; $("roomLabel").textContent=code; show("lobby");}
$("createBtn").onclick=()=>socket.emit("room:create",{name:username()},r=>{if(!r.ok)return err("homeError",r.error);isHost=true;enterRoom(r.code);});
$("joinBtn").onclick=()=>socket.emit("room:join",{code:$("roomCode").value,name:username()},r=>{if(!r.ok)return err("homeError",r.error);isHost=false;enterRoom(r.code);});
$("roomCode").addEventListener("keydown",e=>{if(e.key==="Enter")$("joinBtn").click();});
$("copyCode").onclick=()=>navigator.clipboard?.writeText(roomCode);
$("startBtn").onclick=()=>socket.emit("game:start",r=>{if(r&&!r.ok)err("lobbyError",r.error);});
$("nextBtn").onclick=()=>socket.emit("game:next");
socket.on("room:update",room=>{
 latestRoom=room; isHost=room.hostId===socket.id;
 if(room.phase==="lobby"){show("lobby");$("roomLabel").textContent=room.code;$("copyCode").textContent=room.code;
  $("players").innerHTML=room.players.map((p,i)=>`<span class="player" style="--tilt:${(i%2?2:-2)}deg">${escapeHtml(p.name)} ${p.id===room.hostId?"👑":""}</span>`).join("");
  $("startBtn").classList.toggle("hidden",!isHost);return;}
 show("game");$("phaseEyebrow").textContent=`ROUND ${room.round}`;
 $("phaseTitle").textContent=room.phase==="making"?"MAKE YOUR MEME":room.phase==="voting"?"JUDGE THE MEMES":"THE RESULTS ARE IN";
 ["making","voting","results"].forEach(x=>$(x).classList.toggle("hidden",room.phase!==x));
 if(room.phase==="making"){
   $("waiting").classList.toggle("hidden",!room.players.find(p=>p.id===socket.id)?.submitted);
   $("submitMeme").disabled=!!room.players.find(p=>p.id===socket.id)?.submitted;
   $("submitStatus").textContent=room.players.find(p=>p.id===socket.id)?.submitted?"Submitted! Waiting for the other goblins…":"";
 }
 if(room.phase==="voting") renderSubmissions(room.submissions,false);
 if(room.phase==="results"){renderSubmissions(room.submissions,true);$("nextBtn").classList.toggle("hidden",!isHost);}
 startTimer(room.endsAt);
});
function startTimer(end){clearInterval(timerHandle);const tick=()=>{$("timer").textContent=Math.max(0,Math.ceil((end-Date.now())/1000));};tick();timerHandle=setInterval(tick,250);}
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function renderSubmissions(list,results){
 const target=$(results?"resultsGrid":"submissions");
 target.innerHTML=list.map((s,i)=>`<article class="meme-card" style="--tilt:${i%2?1.2:-1.2}deg"><img src="${s.image}" alt="Meme submission"><p>${results?`<b>${escapeHtml(s.name||"Mystery goblin")}</b><br>`:""}${escapeHtml(s.text||"")}</p>${results?`<strong>⬆ ${s.up} &nbsp; ⬇ ${s.down} &nbsp; SCORE ${s.up-s.down}</strong>`:`<div class="vote-actions"><button data-vote="1" data-id="${s.id}" ${!s.canVote||s.myVote?"disabled":""}>⬆ UPVOTE</button><button data-vote="-1" data-id="${s.id}" ${!s.canVote||s.myVote?"disabled":""}>⬇ DOWNVOTE</button></div>`}</article>`).join("")||"<p>No memes submitted. Absolute scenes.</p>";
 target.querySelectorAll("[data-vote]").forEach(b=>b.onclick=()=>socket.emit("vote:cast",{target:b.dataset.id,value:Number(b.dataset.vote)},r=>{if(!r.ok)alert(r.error);}));
}
async function loadTemplates(){
 try{const r=await fetch("/api/templates");const d=await r.json();templates=d.memes||[];
 $("templateSelect").innerHTML=templates.slice(0,100).map(t=>`<option value="${t.id}" data-url="${t.url}">${escapeHtml(t.name)}</option>`).join("");
 if(templates.length)updatePreview();
 }catch(e){$("templateSelect").innerHTML='<option value="">Templates unavailable — try refreshing</option>';}
}
function updatePreview(){const o=$("templateSelect").selectedOptions[0];$("templatePreview").src=o?.dataset.url||"";}
$("templateSelect").onchange=updatePreview;
$("submitMeme").onclick=()=>{
 const img=$("templatePreview");if(!img.src)return $("submitStatus").textContent="Pick a template first!";
 const canvas=document.createElement("canvas"),ctx=canvas.getContext("2d");
 canvas.width=600;canvas.height=img.naturalHeight*600/img.naturalWidth||400;
 ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
 const draw=(text,y)=>{if(!text)return;ctx.font="bold 38px Impact, sans-serif";ctx.textAlign="center";ctx.lineWidth=5;ctx.strokeStyle="black";ctx.fillStyle="white";ctx.strokeText(text.toUpperCase(),300,y,560);ctx.fillText(text.toUpperCase(),300,y,560);};
 draw($("topText").value,48);draw($("bottomText").value,canvas.height-20);
 const image=canvas.toDataURL("image/jpeg",.78);
 socket.emit("meme:submit",{image,text:[$("topText").value,$("bottomText").value].filter(Boolean).join(" / ")},r=>{$("submitStatus").textContent=r.ok?"Submitted!":"Oops: "+r.error;});
};
loadTemplates();
