/* ===================================================================
 *  App-Logik: Übersicht, Suche, Kategorie-Filter (linke Leiste),
 *  Detail-Ansicht, Hinzufügen/Bearbeiten, Archiv.
 *
 *  Auth-Modell:
 *   - Ohne Login darf man BROWSEN (Titel, Kategorien, YouTube/Original-Links).
 *   - Die Noten selbst (PDF ansehen, Download, Piano Mode) gibt es NUR angemeldet.
 *   - Hinzufügen/Bearbeiten/Archiv ebenfalls nur angemeldet.
 * =================================================================== */

const grid       = document.getElementById("grid");
const filtersEl  = document.getElementById("filters");
const searchEl   = document.getElementById("search");
const countEl    = document.getElementById("count");
const emptyEl    = document.getElementById("empty");
const filterReset = document.getElementById("filter-reset");
const viewAllBtn = document.getElementById("view-all");
const viewArchiveBtn = document.getElementById("view-archive");
const viewWishesBtn = document.getElementById("view-wishes");
const wishBadge = document.getElementById("wish-badge");
const toastEl = document.getElementById("toast");

const viewer     = document.getElementById("viewer");
const vFrame     = document.getElementById("viewer-frame");
const vTitle     = document.getElementById("viewer-title");
const vDownload  = document.getElementById("viewer-download");
const vSource    = document.getElementById("viewer-source");
const vClose     = document.getElementById("viewer-close");
const vPiano     = document.getElementById("viewer-piano");

/* Add/Edit-Modal */
const addBtn        = document.getElementById("add-btn");
const addModal      = document.getElementById("add-modal");
const addForm       = document.getElementById("add-form");
const addTitleEl    = document.getElementById("add-title");
const addSourceEl   = document.getElementById("add-source");
const addYoutubeEl  = document.getElementById("add-youtube");
const addFileEl     = document.getElementById("add-file");
const addCatsEl     = document.getElementById("add-cats");
const addError      = document.getElementById("add-error");
const addCancel     = document.getElementById("add-cancel");
const addClose      = document.getElementById("add-close");
const addSubmit     = document.getElementById("add-submit");
const modalTitleEl  = document.getElementById("add-modal-title");
const newcatName    = document.getElementById("newcat-name");
const newcatColor   = document.getElementById("newcat-color");
const newcatAdd     = document.getElementById("newcat-add");
const addPdfCurrent = document.getElementById("add-pdf-current");
const removePdfChk  = document.getElementById("add-remove-pdf");
const newcatRow     = document.querySelector(".newcat");

/* Detail */
const detailModal   = document.getElementById("detail-modal");
const detailTitle   = document.getElementById("detail-title");
const detailCats    = document.getElementById("detail-cats");
const detailActions = document.getElementById("detail-actions");
const detailTools   = document.getElementById("detail-tools");
const detailClose   = document.getElementById("detail-close");

let activeFilters = new Set();
let query = "";
let PIECES = [];
let view = "all";         // "all" | "archive" | "wishes"
let currentUser = null;   // wird von auth.js gesetzt

function isAuthed() { return !!currentUser; }

/* Kleiner Hinweis-Toast unten */
let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("show"), 4000);
}

/* Besitzt das Stück ein PDF? */
function hasPdf(piece) { return !!(piece.pdf && piece.pdf.trim()); }

function catColor(cat) {
  return (CATEGORY_COLORS && CATEGORY_COLORS[cat]) || DEFAULT_COLOR || "#6ea8fe";
}

/* ===================================================================
 *  Daten laden
 * =================================================================== */
async function loadCategories() {
  try {
    const res = await fetch("/api/categories");
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    CATEGORIES = data.map((c) => c.name);
    CATEGORY_COLORS = {};
    data.forEach((c) => { CATEGORY_COLORS[c.name] = c.color || DEFAULT_COLOR; });
  } catch (err) {
    console.error("Kategorien konnten nicht geladen werden:", err);
  }
}

async function loadPieces() {
  const url = view === "archive" ? "/api/archive" : view === "wishes" ? "/api/wishes" : "/api/pieces";
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    PIECES = data.map((p) => ({
      id:         p.id,
      title:      p.title,
      categories: Array.isArray(p.categories) ? p.categories : [],
      source:     p.source || "",
      youtube:    p.youtube || "",
      pdf:        p.has_pdf ? `/api/pieces/${p.id}/pdf` : "",
    }));
  } catch (err) {
    console.error("Noten konnten nicht geladen werden:", err);
    PIECES = [];
  }
  render();
}

/* ===================================================================
 *  Kategorie-Filter (linke Leiste)
 * =================================================================== */
const catItems = new Map();

function setItemState(el, on) {
  if (!el) return;
  el.classList.toggle("active", on);
  el.setAttribute("aria-pressed", on ? "true" : "false");
}

function toggleCat(cat) {
  activeFilters.has(cat) ? activeFilters.delete(cat) : activeFilters.add(cat);
  setItemState(catItems.get(cat), activeFilters.has(cat));
  filterReset.hidden = activeFilters.size === 0;
  render();
}

function buildFilters() {
  filtersEl.innerHTML = "";
  catItems.clear();
  CATEGORIES.forEach((cat) => {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cat-item";
    btn.style.setProperty("--c", catColor(cat));
    btn.setAttribute("aria-pressed", "false");
    btn.innerHTML = `<span class="cat-dot"></span><span class="cat-name"></span>`;
    btn.querySelector(".cat-name").textContent = cat;
    btn.addEventListener("click", () => toggleCat(cat));
    setItemState(btn, activeFilters.has(cat));
    catItems.set(cat, btn);
    li.appendChild(btn);
    filtersEl.appendChild(li);
  });
}

function resetFilters() {
  activeFilters.forEach((c) => setItemState(catItems.get(c), false));
  activeFilters.clear();
  filterReset.hidden = true;
  render();
}
filterReset.addEventListener("click", resetFilters);

/* Ansicht wechseln: Alle / Wünsche / Archiv */
function setView(mode) {
  if ((mode === "archive" || mode === "wishes") && !isAuthed()) mode = "all";
  view = mode;
  viewAllBtn.classList.toggle("active", view === "all");
  viewWishesBtn.classList.toggle("active", view === "wishes");
  viewArchiveBtn.classList.toggle("active", view === "archive");
  loadPieces();
}
viewAllBtn.addEventListener("click", () => setView("all"));
viewWishesBtn.addEventListener("click", () => setView("wishes"));
viewArchiveBtn.addEventListener("click", () => setView("archive"));

/* ===================================================================
 *  Suche + Filtern + Sortieren
 * =================================================================== */
function matchScore(title, q) {
  if (!q) return 0;
  const t = title.toLowerCase();
  q = q.toLowerCase().trim();
  if (t === q) return 1000;
  if (t.startsWith(q)) return 500 - t.length;
  const idx = t.indexOf(q);
  if (idx !== -1) return 300 - idx;
  const initials = t.split(/\s+/).map((w) => w[0]).join("");
  if (initials.startsWith(q)) return 200;
  let pos = 0;
  for (const ch of q) {
    pos = t.indexOf(ch, pos);
    if (pos === -1) return -1;
    pos++;
  }
  return 50;
}

function getVisiblePieces() {
  const filtered = PIECES.filter((p) => {
    if (activeFilters.size > 0 && !p.categories.some((c) => activeFilters.has(c))) return false;
    if (query) {
      p._score = matchScore(p.title, query);
      if (p._score < 0) return false;
    }
    return true;
  });
  if (query) {
    filtered.sort((a, b) => b._score - a._score || a.title.localeCompare(b.title));
  } else {
    filtered.sort((a, b) => a.title.localeCompare(b.title, "de"));
  }
  return filtered;
}

/* ===================================================================
 *  Icon-Buttons
 * =================================================================== */
function iconBtn(cls, html, title, onClick) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = cls;
  b.innerHTML = html;
  b.title = title;
  b.setAttribute("aria-label", title);
  b.addEventListener("click", (e) => { e.stopPropagation(); onClick(); });
  return b;
}

const YT_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M8 5v14l11-7z"/></svg>';
const PLAY_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M8 5v14l11-7z"/></svg>';

function openYoutube(piece) { window.open(piece.youtube, "_blank", "noopener"); }
function openPiano(piece) { if (window.PianoMode) window.PianoMode.open(piece); }

/* ===================================================================
 *  Kachel (kleine Übersicht)
 * =================================================================== */
function makeCard(piece) {
  const owned = hasPdf(piece);

  const card = document.createElement("div");
  card.className = "card" + (owned ? "" : " dim");
  card.tabIndex = 0;
  card.setAttribute("role", "button");

  const body = document.createElement("div");
  body.className = "card-body";

  const title = document.createElement("div");
  title.className = "card-title";
  title.textContent = piece.title;

  const tags = document.createElement("div");
  tags.className = "card-tags";
  piece.categories.forEach((c) => {
    const tag = document.createElement("span");
    tag.className = "tag";
    tag.textContent = c;
    tag.style.setProperty("--c", catColor(c));
    tags.appendChild(tag);
  });

  body.append(title, tags);

  const actions = document.createElement("div");
  actions.className = "card-actions";

  // Kleine Karte: nur die wichtigste Aktion (Rest erst in der geöffneten Karte)
  if (view === "wishes" && isAuthed()) {
    actions.appendChild(iconBtn("act-btn approve-btn", "✓", "Bestätigen", () => approveWishClient(piece)));
    actions.appendChild(iconBtn("act-btn reject-btn", "✕", "Ablehnen", () => rejectWishClient(piece)));
  } else if (view === "archive" && isAuthed()) {
    actions.appendChild(iconBtn("act-btn restore-btn", "↩", "Wiederherstellen", () => restorePieceClient(piece)));
  } else if (owned && isAuthed()) {
    actions.appendChild(iconBtn("act-btn play-btn", PLAY_ICON, "Piano Mode", () => openPiano(piece)));
  } else if (owned && !isAuthed()) {
    actions.appendChild(iconBtn("act-btn lock-btn", "🔒", "Zum Ansehen anmelden", () => window.openAuth && window.openAuth()));
  }

  card.append(body);
  if (actions.children.length) card.append(actions);

  const activate = () => openDetail(piece);
  card.addEventListener("click", activate);
  card.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); activate(); }
  });
  return card;
}

function render() {
  const pieces = getVisiblePieces();
  grid.innerHTML = "";
  pieces.forEach((p) => grid.appendChild(makeCard(p)));
  emptyEl.hidden = pieces.length > 0;
  emptyEl.textContent =
    view === "archive" ? "Archiv ist leer." :
    view === "wishes" ? "Keine offenen Wünsche." : "Keine Noten gefunden.";
  const label = view === "archive" ? "im Archiv" : view === "wishes" ? "Wünsche" : "Stücke";
  countEl.textContent =
    pieces.length === PIECES.length
      ? `${pieces.length} ${label}`
      : `${pieces.length} von ${PIECES.length} ${label}`;
}

/* ===================================================================
 *  Detail-Ansicht (große Karte)
 * =================================================================== */
let detailPiece = null;

function pill(cls, html, onClick) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "pill " + cls;
  b.innerHTML = html;
  b.addEventListener("click", onClick);
  return b;
}
function pillLink(cls, html, href, download) {
  const a = document.createElement("a");
  a.className = "pill " + cls;
  a.href = href;
  a.innerHTML = html;
  if (download) { a.setAttribute("download", ""); }
  else { a.target = "_blank"; a.rel = "noopener"; }
  return a;
}

function openDetail(piece) {
  detailPiece = piece;
  const owned = hasPdf(piece);
  detailTitle.textContent = piece.title;

  // Kategorien
  detailCats.innerHTML = "";
  piece.categories.forEach((c) => {
    const tag = document.createElement("span");
    tag.className = "tag";
    tag.textContent = c;
    tag.style.setProperty("--c", catColor(c));
    detailCats.appendChild(tag);
  });

  // Aktionen
  detailActions.innerHTML = "";
  if (owned && isAuthed()) {
    detailActions.appendChild(pill("play-pill", `${PLAY_ICON}<span>Piano Mode</span>`,
      () => { closeDetail(); openPiano(piece); }));
    detailActions.appendChild(pill("ghost-pill", "👁 <span>Vorschau</span>",
      () => { closeDetail(); openViewer(piece); }));
    detailActions.appendChild(pillLink("ghost-pill", "⬇ <span>Download</span>", piece.pdf + "?dl=1", true));
  } else if (owned && !isAuthed()) {
    const note = document.createElement("p");
    note.className = "detail-lock";
    note.textContent = "🔒 Zum Ansehen & Herunterladen der Noten bitte anmelden.";
    detailActions.appendChild(note);
    detailActions.appendChild(pill("play-pill", "Anmelden", () => { closeDetail(); window.openAuth && window.openAuth(); }));
  }
  if (piece.youtube) {
    detailActions.appendChild(pillLink("yt-pill", `${YT_ICON}<span>YouTube</span>`, piece.youtube));
  }
  if (piece.source) {
    detailActions.appendChild(pillLink("ghost-pill", "↗ <span>Originalnoten</span>", piece.source));
  }

  // Werkzeuge (nur angemeldet)
  detailTools.innerHTML = "";
  if (isAuthed()) {
    if (view === "wishes") {
      detailTools.appendChild(iconBtn("pill approve-pill", "✓ Bestätigen", "Bestätigen",
        () => approveWishClient(piece).then((ok) => { if (ok) closeDetail(); })));
      detailTools.appendChild(iconBtn("pill reject-pill", "✕ Ablehnen", "Ablehnen",
        () => rejectWishClient(piece).then((ok) => { if (ok) closeDetail(); })));
    } else if (view === "archive") {
      detailTools.appendChild(iconBtn("card-tool", "↩", "Wiederherstellen",
        () => restorePieceClient(piece).then((ok) => { if (ok) closeDetail(); })));
    } else {
      detailTools.appendChild(iconBtn("card-tool", "✎", "Bearbeiten",
        () => { closeDetail(); openModal(piece); }));
      detailTools.appendChild(iconBtn("card-tool card-tool-del", "🗑", "Ins Archiv",
        () => archivePieceClient(piece).then((ok) => { if (ok) closeDetail(); })));
    }
  }

  detailModal.hidden = false;
  document.body.style.overflow = "hidden";
}

function closeDetail() {
  detailModal.hidden = true;
  document.body.style.overflow = "";
  detailPiece = null;
}
detailClose.addEventListener("click", closeDetail);
detailModal.addEventListener("click", (e) => { if (e.target === detailModal) closeDetail(); });
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !detailModal.hidden) closeDetail();
});

/* ===================================================================
 *  Hinzufügen / Bearbeiten / Archivieren / Wiederherstellen
 * =================================================================== */
let editingId = null;
let selectedCats = new Set();

function buildModalCats() {
  addCatsEl.innerHTML = "";
  CATEGORIES.forEach((cat) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip";
    chip.textContent = cat;
    chip.style.setProperty("--c", catColor(cat));
    const on = selectedCats.has(cat);
    chip.classList.toggle("active", on);
    chip.addEventListener("click", () => {
      selectedCats.has(cat) ? selectedCats.delete(cat) : selectedCats.add(cat);
      chip.classList.toggle("active", selectedCats.has(cat));
    });
    addCatsEl.appendChild(chip);
  });
}

function openModal(piece) {
  editingId = piece ? piece.id : null;
  const wishMode = !isAuthed();
  modalTitleEl.textContent = piece ? "Noten bearbeiten" : (wishMode ? "Wunsch äußern" : "Noten hinzufügen");
  addSubmit.textContent = piece ? "Aktualisieren" : (wishMode ? "Wunsch senden" : "Speichern");
  newcatRow.hidden = wishMode; // neue Kategorien nur für Angemeldete
  addTitleEl.value = piece ? piece.title : "";
  addSourceEl.value = piece ? piece.source : "";
  addYoutubeEl.value = piece ? piece.youtube : "";
  addFileEl.value = "";
  selectedCats = new Set(piece ? piece.categories : []);
  buildModalCats();
  const owned = !!(piece && piece.pdf);
  addPdfCurrent.hidden = !owned;
  removePdfChk.checked = false;
  addError.hidden = true;
  addModal.hidden = false;
  document.body.style.overflow = "hidden";
  addTitleEl.focus();
}
function closeModal() {
  addModal.hidden = true;
  document.body.style.overflow = "";
  editingId = null;
}
function showModalError(msg) { addError.textContent = msg; addError.hidden = false; }

async function addNewCategory() {
  const name = newcatName.value.trim();
  if (!name) return;
  try {
    const res = await fetch("/api/categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, color: newcatColor.value }),
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    await loadCategories();
    buildFilters();
    selectedCats.add(name);
    buildModalCats();
    newcatName.value = "";
  } catch (err) {
    showModalError("Kategorie konnte nicht angelegt werden.");
  }
}

async function submitModal(e) {
  e.preventDefault();
  const title = addTitleEl.value.trim();
  if (!title) { showModalError("Bitte einen Titel angeben."); return; }
  const fd = new FormData();
  fd.append("title", title);
  fd.append("source", addSourceEl.value.trim());
  fd.append("youtube", addYoutubeEl.value.trim());
  selectedCats.forEach((c) => fd.append("categories", c));
  if (addFileEl.files[0]) fd.append("pdf", addFileEl.files[0]);
  if (editingId && removePdfChk.checked) fd.append("remove_pdf", "1");
  addSubmit.disabled = true;
  try {
    if (!isAuthed()) {
      // Nicht angemeldet -> als Wunsch einreichen
      const res = await fetch("/api/wishes", { method: "POST", body: fd });
      if (!res.ok) throw new Error("HTTP " + res.status);
      closeModal();
      showToast("Danke! Dein Wunsch wurde eingereicht und muss noch bestätigt werden.");
      return;
    }
    const url = editingId ? `/api/pieces/${editingId}` : "/api/pieces";
    const res = await fetch(url, { method: editingId ? "PUT" : "POST", body: fd });
    if (!res.ok) throw new Error("HTTP " + res.status);
    closeModal();
    await loadPieces();
  } catch (err) {
    showModalError("Speichern fehlgeschlagen. Bitte erneut versuchen.");
  } finally {
    addSubmit.disabled = false;
  }
}

async function archivePieceClient(piece) {
  if (!window.confirm(`„${piece.title}" ins Archiv verschieben?`)) return false;
  try {
    const res = await fetch(`/api/pieces/${piece.id}`, { method: "DELETE" });
    if (!res.ok && res.status !== 204) throw new Error("HTTP " + res.status);
    await loadPieces();
    return true;
  } catch (err) { console.error(err); return false; }
}

async function restorePieceClient(piece) {
  try {
    const res = await fetch(`/api/pieces/${piece.id}/restore`, { method: "POST" });
    if (!res.ok && res.status !== 204) throw new Error("HTTP " + res.status);
    await loadPieces();
    return true;
  } catch (err) { console.error(err); return false; }
}

async function approveWishClient(piece) {
  try {
    const res = await fetch(`/api/wishes/${piece.id}/approve`, { method: "POST" });
    if (!res.ok && res.status !== 204) throw new Error("HTTP " + res.status);
    await loadPieces();
    updateWishBadge();
    showToast(`„${piece.title}" wurde übernommen.`);
    return true;
  } catch (err) { console.error(err); return false; }
}

async function rejectWishClient(piece) {
  if (!window.confirm(`Wunsch „${piece.title}" ablehnen?`)) return false;
  try {
    const res = await fetch(`/api/wishes/${piece.id}/reject`, { method: "POST" });
    if (!res.ok && res.status !== 204) throw new Error("HTTP " + res.status);
    await loadPieces();
    updateWishBadge();
    return true;
  } catch (err) { console.error(err); return false; }
}

async function updateWishBadge() {
  if (!isAuthed()) { wishBadge.hidden = true; return; }
  try {
    const res = await fetch("/api/wishes");
    if (!res.ok) return;
    const wishes = await res.json();
    wishBadge.textContent = wishes.length;
    wishBadge.hidden = wishes.length === 0;
  } catch (_) {}
}

function setupModal() {
  addBtn.addEventListener("click", () => openModal(null));
  addClose.addEventListener("click", closeModal);
  addCancel.addEventListener("click", closeModal);
  addForm.addEventListener("submit", submitModal);
  newcatAdd.addEventListener("click", addNewCategory);
  newcatName.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); addNewCategory(); }
  });
  addModal.addEventListener("click", (e) => { if (e.target === addModal) closeModal(); });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !addModal.hidden) closeModal();
  });
}

/* ===================================================================
 *  Viewer / Vorschau
 * =================================================================== */
let viewerOpen = false;
let currentPiece = null;

function openViewer(piece) {
  currentPiece = piece;
  vTitle.textContent = piece.title;
  vFrame.src = piece.pdf + "#view=FitH";
  vDownload.href = piece.pdf + "?dl=1";
  if (piece.source) {
    vSource.href = piece.source;
    vSource.target = "_blank";
    vSource.rel = "noopener";
    vSource.hidden = false;
  } else {
    vSource.hidden = true;
  }
  viewer.hidden = false;
  document.body.style.overflow = "hidden";
  viewerOpen = true;
  history.pushState({ viewer: true }, "");
}
function closeViewer(fromPop) {
  if (!viewerOpen) return;
  viewer.hidden = true;
  vFrame.src = "about:blank";
  document.body.style.overflow = "";
  viewerOpen = false;
  if (!fromPop && history.state && history.state.viewer) history.back();
}
vClose.addEventListener("click", () => closeViewer(false));
vPiano.addEventListener("click", () => { if (currentPiece) openPiano(currentPiece); });
window.addEventListener("popstate", () => { if (viewerOpen) closeViewer(true); });
window.addEventListener("keydown", (e) => { if (e.key === "Escape" && viewerOpen) closeViewer(false); });

/* ---------- Suche ---------- */
searchEl.addEventListener("input", () => { query = searchEl.value; render(); });

/* ===================================================================
 *  Auth-Zustand (wird von auth.js aufgerufen)
 * =================================================================== */
function applyAuth(user) {
  currentUser = user || null;
  // Add-Button: angemeldet = "Hinzufügen", sonst = "Wunsch äußern"
  addBtn.hidden = false;
  addBtn.innerHTML = currentUser
    ? '<span aria-hidden="true">＋</span> Hinzufügen'
    : '<span aria-hidden="true">＋</span> Wunsch äußern';
  viewArchiveBtn.hidden = !currentUser;
  viewWishesBtn.hidden = !currentUser;
  updateWishBadge();
  if (!currentUser && view !== "all") { setView("all"); return; }
  render();
}
window.applyAuth = applyAuth;

/* ===================================================================
 *  Start – öffentliche Daten laden (auch ohne Login sichtbar)
 * =================================================================== */
async function boot() {
  setupModal();
  await loadCategories();
  buildFilters();
  await loadPieces();
}
boot();
