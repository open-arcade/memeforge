// MEMEFORGE_PARTY_V2_CLIENT — paired with server.js version 2.0.0.
"use strict";

const socket = io();

const $ = (id) => document.getElementById(id);
const homeScreen = $("home-screen");
const roomScreen = $("room-screen");
const homeError = $("home-error");
const toast = $("toast");

let currentState = null;
let templates = [];
let selectedTemplate = null;
let hasSubmitted = false;
let toastTimer = null;
let timerInterval = null;

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
}

function setHomeError(message) {
  homeError.textContent = message || "";
}

function playerName() {
  return $("player-name").value.trim().slice(0, 18) || "Meme Goblin";
}

function emitAck(eventName, payload) {
  return new Promise((resolve) => {
    socket.emit(eventName, payload, (response) => resolve(response || { ok: false, error: "No response from server." }));
  });
}

function enterRoom() {
  homeScreen.classList.add("hidden");
  roomScreen.classList.remove("hidden");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function returnHome() {
  currentState = null;
  hasSubmitted = false;
  selectedTemplate = null;
  if (timerInterval) clearInterval(timerInterval);
  timerInterval = null;
  roomScreen.classList.add("hidden");
  homeScreen.classList.remove("hidden");
}

function updateTimer() {
  const timer = $("timer");
  if (!currentState || !currentState.timerEndsAt) {
    timer.classList.add("hidden");
    if (timerInterval) clearInterval(timerInterval);
    timerInterval = null;
    return;
  }

  timer.classList.remove("hidden");
  const tick = () => {
    const seconds = Math.max(0, Math.ceil((currentState.timerEndsAt - Date.now()) / 1000));
    timer.textContent = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
    timer.classList.toggle("urgent", seconds <= 10);
  };
  tick();
  if (timerInterval) clearInterval(timerInterval);
  timerInterval = setInterval(tick, 250);
}

function renderPlayers(state) {
  $("player-count").textContent = `${state.players.length}/8`;
  const list = $("player-list");
  list.replaceChildren();
  state.players.forEach((player, index) => {
    const li = document.createElement("li");
    const wrap = document.createElement("span");
    wrap.className = "player-name-wrap";
    const avatar = document.createElement("span");
    avatar.className = "player-avatar";
    avatar.textContent = ["✦", "☻", "★", "ツ", "✿", "⚡", "☄", "♟"][index % 8];
    const name = document.createElement("span");
    name.textContent = player.name;
    name.style.overflow = "hidden";
    name.style.textOverflow = "ellipsis";
    wrap.append(avatar, name);
    li.append(wrap);
    if (player.isHost) {
      const host = document.createElement("span");
      host.className = "host-tag";
      host.textContent = "HOST";
      li.append(host);
    } else if (player.submitted && state.phase === "writing") {
      const ready = document.createElement("span");
      ready.className = "ready-tag";
      ready.textContent = "READY ✓";
      li.append(ready);
    }
    list.append(li);
  });
}

function showPhase(phase) {
  ["lobby", "writing", "voting", "results"].forEach((name) => {
    $(`${name}-view`).classList.toggle("hidden", name !== phase);
  });
  const labels = { lobby: "WAITING ROOM", writing: "MAKE A MEME", voting: "VOTE", results: "THE VERDICT" };
  $("phase-pill").textContent = labels[phase] || "MEMEFEST";
}

function renderState(state) {
  currentState = state;
  enterRoom();
  $("display-room-code").textContent = state.code;
  $("round-label").textContent = `ROUND ${state.round}`;
  $("game-message").textContent = state.message || "";
  $("start-round").classList.toggle("hidden", state.hostId !== state.yourId);
  $("host-hint").classList.toggle("hidden", state.hostId === state.yourId);
  $("next-round").classList.toggle("hidden", state.hostId !== state.yourId);
  $("next-host-hint").classList.toggle("hidden", state.hostId === state.yourId);
  renderPlayers(state);
  showPhase(state.phase);
  updateTimer();

  if (state.phase === "lobby") {
    $("start-round").disabled = state.players.length < 2;
    $("start-round").querySelector("span").textContent = state.round ? "PLAY ANOTHER ROUND" : "START THE ROUND";
  }
  if (state.phase === "writing") {
    $("start-round").disabled = true;
    if (state.players.some((p) => p.id === state.yourId && p.submitted)) {
      hasSubmitted = true;
      $("submit-meme").disabled = true;
      $("submit-status").textContent = "Submitted! Waiting for everyone else…";
    }
  }
  if (state.phase === "voting") renderVoting(state);
  if (state.phase === "results") renderResults(state);
}

async function loadTemplates() {
  const grid = $("template-grid");
  try {
    const response = await fetch("/api/templates");
    if (!response.ok) throw new Error("Template request failed");
    const data = await response.json();
    templates = Array.isArray(data.templates) ? data.templates : [];
  } catch (_error) {
    grid.innerHTML = '<div class="loading-note">Could not load templates. Refresh the page to try again.</div>';
    return;
  }
  grid.replaceChildren();
  if (!templates.length) {
    grid.innerHTML = '<div class="loading-note">No templates found. Refresh and try again.</div>';
    return;
  }
  templates.forEach((template, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "template-choice";
    button.dataset.templateId = template.id;
    const image = document.createElement("img");
    image.src = template.url;
    image.alt = template.name;
    image.loading = "lazy";
    image.onerror = () => { image.style.visibility = "hidden"; };
    const name = document.createElement("span");
    name.textContent = template.name;
    button.append(image, name);
    button.addEventListener("click", () => {
      selectedTemplate = template;
      grid.querySelectorAll(".template-choice").forEach((item) => item.classList.toggle("selected", item === button));
      renderPreview();
    });
    grid.append(button);
    if (index === 0 && !selectedTemplate) {
      selectedTemplate = template;
      button.classList.add("selected");
    }
  });
  renderPreview();
}

function renderMemeCanvas(container, data, className = "meme-canvas") {
  container.className = className;
  container.replaceChildren();
  if (data.templateUrl) {
    const img = document.createElement("img");
    img.src = data.templateUrl;
    img.alt = data.templateName || "Meme template";
    img.loading = "lazy";
    container.append(img);
  }
  if (data.topText) {
    const top = document.createElement("div");
    top.className = "meme-text top";
    top.textContent = data.topText;
    container.append(top);
  }
  if (data.bottomText) {
    const bottom = document.createElement("div");
    bottom.className = "meme-text bottom";
    bottom.textContent = data.bottomText;
    container.append(bottom);
  }
}

function renderPreview() {
  const preview = $("meme-preview");
  preview.replaceChildren();
  if (!selectedTemplate) {
    const empty = document.createElement("div");
    empty.className = "preview-empty";
    empty.textContent = "PICK A TEMPLATE";
    preview.append(empty);
    return;
  }
  renderMemeCanvas(preview, {
    templateUrl: selectedTemplate.url,
    templateName: selectedTemplate.name,
    topText: $("top-caption").value,
    bottomText: $("bottom-caption").value
  }, "meme-preview");
}

function renderVoting(state) {
  const grid = $("voting-grid");
  grid.replaceChildren();
  const submissions = state.submissions || [];
  if (!submissions.length) {
    grid.textContent = "No memes were submitted this round.";
    return;
  }
  submissions.forEach((submission, index) => {
    const card = document.createElement("article");
    card.className = `meme-card${submission.isMine ? " mine" : ""}`;
    const top = document.createElement("div");
    top.className = "meme-card-top";
    top.textContent = `ANONYMOUS ENTRY #${index + 1}`;
    card.append(top);

    const canvas = document.createElement("div");
    renderMemeCanvas(canvas, submission);
    card.append(canvas);

    if (submission.isMine) {
      const note = document.createElement("div");
      note.className = "your-meme-note";
      note.textContent = "THIS ONE IS YOURS — NO VOTING!";
      card.append(note);
    } else {
      const controls = document.createElement("div");
      controls.className = "vote-controls";
      const up = document.createElement("button");
      up.className = `vote-button up${submission.myVote === 1 ? " selected" : ""}`;
      up.textContent = "▲ UPVOTE";
      up.addEventListener("click", async () => {
        const result = await emitAck("castVote", { submissionId: submission.id, value: 1 });
        if (!result.ok) showToast(result.error);
      });
      const score = document.createElement("span");
      score.className = "vote-score";
      score.textContent = submission.score > 0 ? `+${submission.score}` : String(submission.score);
      const down = document.createElement("button");
      down.className = `vote-button down${submission.myVote === -1 ? " selected" : ""}`;
      down.textContent = "▼ DOWNVOTE";
      down.addEventListener("click", async () => {
        const result = await emitAck("castVote", { submissionId: submission.id, value: -1 });
        if (!result.ok) showToast(result.error);
      });
      controls.append(up, score, down);
      card.append(controls);
    }
    grid.append(card);
  });
}

function renderResults(state) {
  const list = $("results-list");
  list.replaceChildren();
  const results = state.results || [];
  $("winner-name").textContent = state.winner || "NO WINNER THIS ROUND";
  if (!results.length) {
    list.textContent = "No memes made it to the scoreboard. Next round?";
    return;
  }
  results.forEach((result, index) => {
    const item = document.createElement("div");
    item.className = "result-item";
    const rank = document.createElement("div");
    rank.className = "result-rank";
    rank.textContent = `#${index + 1}`;
    const info = document.createElement("div");
    info.className = "result-info";
    const name = document.createElement("strong");
    name.textContent = result.playerName;
    const detail = document.createElement("span");
    detail.textContent = `${result.templateName} · ▲ ${result.up}  ▼ ${result.down}`;
    info.append(name, detail);
    const score = document.createElement("div");
    score.className = "result-score";
    score.textContent = result.score > 0 ? `+${result.score}` : String(result.score);
    const scoreLabel = document.createElement("span");
    scoreLabel.textContent = "POINTS";
    score.append(scoreLabel);
    item.append(rank, info, score);
    list.append(item);
  });
}

$("create-room").addEventListener("click", async () => {
  setHomeError("");
  if (!socket.connected) return setHomeError("Connecting to the game server… try again in a moment.");
  const result = await emitAck("createRoom", { name: playerName() });
  if (!result.ok) setHomeError(result.error || "Could not create a room.");
});

$("join-room").addEventListener("click", async () => {
  setHomeError("");
  if (!socket.connected) return setHomeError("Connecting to the game server… try again in a moment.");
  const code = $("room-code").value.trim().toUpperCase();
  if (code.length !== 5) return setHomeError("Enter the 5-character room code.");
  const result = await emitAck("joinRoom", { name: playerName(), code });
  if (!result.ok) setHomeError(result.error || "Could not join that room.");
});

$("room-code").addEventListener("input", (event) => {
  event.target.value = event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5);
});

$("room-code").addEventListener("keydown", (event) => {
  if (event.key === "Enter") $("join-room").click();
});
$("player-name").addEventListener("keydown", (event) => {
  if (event.key === "Enter") $("create-room").click();
});

$("start-round").addEventListener("click", async () => {
  const result = await emitAck("startRound", {});
  if (!result.ok) showToast(result.error);
});
$("next-round").addEventListener("click", async () => {
  const result = await emitAck("startRound", {});
  if (!result.ok) showToast(result.error);
});

$("submit-meme").addEventListener("click", async () => {
  if (!selectedTemplate) return showToast("Pick a template first.");
  $("submit-meme").disabled = true;
  const result = await emitAck("submitMeme", {
    templateId: selectedTemplate.id,
    topText: $("top-caption").value,
    bottomText: $("bottom-caption").value
  });
  if (!result.ok) {
    $("submit-meme").disabled = false;
    showToast(result.error);
    return;
  }
  hasSubmitted = true;
  $("submit-status").textContent = "Locked in. Waiting for the others…";
  $("submit-meme").querySelector("span").textContent = "SUBMITTED";
});

$("top-caption").addEventListener("input", renderPreview);
$("bottom-caption").addEventListener("input", renderPreview);

$("copy-code").addEventListener("click", async () => {
  if (!currentState) return;
  try {
    await navigator.clipboard.writeText(currentState.code);
    showToast("Room code copied!");
  } catch (_error) {
    showToast(`Your room code is ${currentState.code}`);
  }
});

$("leave-room").addEventListener("click", () => {
  socket.emit("leaveRoom");
  returnHome();
});

socket.on("roomState", (state) => {
  // Clear a stale submission lock when a new writing round begins.
  if (!currentState || state.round !== currentState.round || state.phase === "lobby") {
    hasSubmitted = false;
    $("submit-meme").disabled = false;
    $("submit-meme").querySelector("span").textContent = "LOCK IT IN";
    $("submit-status").textContent = "Your meme is not submitted yet.";
  }
  renderState(state);
});

socket.on("connect", () => {
  $("create-room").disabled = false;
  $("join-room").disabled = false;
});
socket.on("disconnect", () => {
  if (currentState) showToast("Connection lost. Trying to reconnect…");
});
socket.on("connect_error", () => {
  setHomeError("Could not connect to the game server. Refresh the page and try again.");
});

loadTemplates();
