const state = {
  memes: [],
  filtered: [],
  visibleCount: 20,
  selected: null,
  generatedUrl: null
};

const els = {
  grid: document.getElementById("templateGrid"),
  count: document.getElementById("templateCount"),
  search: document.getElementById("templateSearch"),
  empty: document.getElementById("emptyState"),
  loadMore: document.getElementById("loadMore"),
  error: document.getElementById("errorBanner"),
  surprise: document.getElementById("surpriseButton"),
  modal: document.getElementById("editorModal"),
  close: document.getElementById("closeEditor"),
  previewImage: document.getElementById("previewImage"),
  previewTop: document.getElementById("previewTop"),
  previewBottom: document.getElementById("previewBottom"),
  topText: document.getElementById("topText"),
  bottomText: document.getElementById("bottomText"),
  font: document.getElementById("fontSelect"),
  fontSize: document.getElementById("fontSize"),
  fontSizeValue: document.getElementById("fontSizeValue"),
  generate: document.getElementById("generateButton"),
  status: document.getElementById("generationStatus"),
  result: document.getElementById("resultPanel"),
  resultImage: document.getElementById("resultImage"),
  download: document.getElementById("downloadButton"),
  openImgflip: document.getElementById("openImgflip"),
  templateName: document.getElementById("selectedTemplateName")
};

async function loadTemplates() {
  try {
    const response = await fetch("/api/templates");
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Could not load templates.");
    state.memes = payload.memes || [];
    state.filtered = [...state.memes];
    els.count.textContent = `${state.memes.length} TEMPLATES`;
    renderTemplates();
  } catch (error) {
    els.grid.innerHTML = "";
    els.error.textContent = `${error.message} Check your connection and refresh the page.`;
    els.error.classList.remove("hidden");
    els.count.textContent = "TEMPLATES UNAVAILABLE";
  }
}

function renderTemplates() {
  const visible = state.filtered.slice(0, state.visibleCount);
  els.grid.innerHTML = visible.map(meme => `
    <article class="template-card" data-id="${escapeHtml(meme.id)}" tabindex="0" role="button" aria-label="Use ${escapeHtml(meme.name)} template">
      <div class="template-image-wrap"><img class="template-image" src="${escapeHtml(meme.url)}" alt="${escapeHtml(meme.name)}" loading="lazy"></div>
      <div class="template-card-info"><span class="template-name">${escapeHtml(meme.name)}</span><span class="template-arrow">↗</span></div>
    </article>
  `).join("");

  els.empty.classList.toggle("hidden", state.filtered.length !== 0);
  els.loadMore.classList.toggle("hidden", state.visibleCount >= state.filtered.length);
  els.count.textContent = `${state.filtered.length} TEMPLATES`;
  els.grid.querySelectorAll(".template-card").forEach(card => {
    const open = () => selectTemplate(card.dataset.id);
    card.addEventListener("click", open);
    card.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        open();
      }
    });
  });
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function selectTemplate(id) {
  const meme = state.memes.find(item => String(item.id) === String(id));
  if (!meme) return;
  state.selected = meme;
  state.generatedUrl = null;
  els.previewImage.src = meme.url;
  els.previewImage.alt = meme.name;
  els.templateName.textContent = `${meme.name} · ${meme.width} × ${meme.height}`;
  els.topText.value = "";
  els.bottomText.value = "";
  els.result.classList.add("hidden");
  els.status.classList.add("hidden");
  updatePreview();
  els.modal.classList.remove("hidden");
  document.body.style.overflow = "hidden";
  els.topText.focus();
}

function closeEditor() {
  els.modal.classList.add("hidden");
  document.body.style.overflow = "";
}

function updatePreview() {
  els.previewTop.textContent = els.topText.value;
  els.previewBottom.textContent = els.bottomText.value;
  const font = els.font.value === "arial" ? "Arial, sans-serif" : "Impact, Haettenschweiler, sans-serif";
  [els.previewTop, els.previewBottom].forEach(node => node.style.fontFamily = font);
  els.fontSizeValue.textContent = `${els.fontSize.value}px`;
  const size = Math.max(16, Number(els.fontSize.value) * 0.65);
  [els.previewTop, els.previewBottom].forEach(node => node.style.fontSize = `${size}px`);
}

async function generateMeme() {
  if (!state.selected) return;
  const top = els.topText.value.trim();
  const bottom = els.bottomText.value.trim();
  if (!top && !bottom) {
    showStatus("Add at least one caption before generating.", true);
    return;
  }

  const meme = state.selected;
  const scale = Number(els.fontSize.value) / 50;
  const boxes = [
    { text: top, x: Math.round(meme.width * 0.04), y: Math.round(meme.height * 0.025), width: Math.round(meme.width * 0.92), height: Math.round(meme.height * 0.22), color: "#ffffff", outlineColor: "#000000" },
    { text: bottom, x: Math.round(meme.width * 0.04), y: Math.round(meme.height * 0.75), width: Math.round(meme.width * 0.92), height: Math.round(meme.height * 0.22), color: "#ffffff", outlineColor: "#000000" }
  ].filter(box => box.text);

  els.generate.disabled = true;
  els.generate.textContent = "Generating…";
  els.result.classList.add("hidden");
  showStatus("Creating your meme…", false);

  try {
    const response = await fetch("/api/caption", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        templateId: meme.id,
        boxes,
        font: els.font.value,
        maxFontSize: Math.round(50 * scale)
      })
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Generation failed.");

    state.generatedUrl = payload.imageUrl;
    els.resultImage.src = payload.imageUrl;
    els.download.href = `/api/download?url=${encodeURIComponent(payload.imageUrl)}`;
    els.openImgflip.href = payload.pageUrl;
    els.result.classList.remove("hidden");
    showStatus("Your meme is ready.", false);
    els.result.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (error) {
    showStatus(error.message, true);
  } finally {
    els.generate.disabled = false;
    els.generate.innerHTML = 'Generate meme <span>↗</span>';
  }
}

function showStatus(message, isError) {
  els.status.textContent = message;
  els.status.style.color = isError ? "#ff9ba9" : "#c5b5ff";
  els.status.classList.remove("hidden");
}

els.search.addEventListener("input", () => {
  const query = els.search.value.toLowerCase().trim();
  state.filtered = state.memes.filter(meme => meme.name.toLowerCase().includes(query));
  state.visibleCount = 20;
  renderTemplates();
});

els.loadMore.addEventListener("click", () => {
  state.visibleCount += 20;
  renderTemplates();
});

els.surprise.addEventListener("click", () => {
  if (!state.memes.length) return;
  const meme = state.memes[Math.floor(Math.random() * state.memes.length)];
  selectTemplate(meme.id);
});

els.close.addEventListener("click", closeEditor);
els.modal.addEventListener("click", event => {
  if (event.target === els.modal) closeEditor();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !els.modal.classList.contains("hidden")) closeEditor();
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    els.search.focus();
  }
});
[els.topText, els.bottomText, els.font, els.fontSize].forEach(el => {
  el.addEventListener("input", updatePreview);
  el.addEventListener("change", updatePreview);
});
els.generate.addEventListener("click", generateMeme);

loadTemplates();
