/* ===================================================================
 *  App-Logik: Suche, Filter, Sortierung, Vorschau-Viewer,
 *  Hinzufügen/Bearbeiten/Löschen, dynamische Kategorien.
 *  Daten kommen komplett aus dem Backend (/api) statt aus einer Datei.
 * =================================================================== */

const grid       = document.getElementById("grid");
const filtersEl  = document.getElementById("filters");
const ownFiltersEl = document.getElementById("own-filters");
const searchEl   = document.getElementById("search");
const countEl    = document.getElementById("count");
const emptyEl    = document.getElementById("empty");

const filterBtn   = document.getElementById("filter-btn");
const filterPanel = document.getElementById("filter-panel");
const filterBadge = document.getElementById("filter-badge");
const filterReset = document.getElementById("filter-reset");
const fpCount     = document.getElementById("fp-count");
const activeBar   = document.getElementById("active-bar");

const viewer     = document.getElementById("viewer");
const vFrame     = document.getElementById("viewer-frame");
const vTitle     = document.getElementById("viewer-title");
const vDownload  = document.getElementById("viewer-download");
const vSource    = document.getElementById("viewer-source");
const vClose     = document.getElementById("viewer-close");
const vPiano     = document.getElementById("viewer-piano");

/* Modal-Elemente (Hinzufügen/Bearbeiten) */
const addBtn        = document.getElementById("add-btn");
const addModal      = document.getElementById("add-modal");
const addForm       = document.getElementById("add-form");
const addTitleEl    = document.getElementById("add-title");
const addSourceEl   = document.getElementById("add-source");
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
const addYoutubeEl  = document.getElementById("add-youtube");
const addPdfCurrent = document.getElementById("add-pdf-current");
const removePdfChk  = document.getElementById("add-remove-pdf");

/* Detail-Ansicht */
const detailModal   = document.getElementById("detail-modal");
const detailTitle   = document.getElementById("detail-title");
const detailStatus  = document.getElementById("detail-status");
const detailCats    = document.getElementById("detail-cats");
const detailMeta    = document.getElementById("detail-meta");
const detailActions = document.getElementById("detail-actions");
const detailClose   = document.getElementById("detail-close");

let activeFilters = new Set();   // leere Menge = alle Kategorien
let ownFilter = new Set();       // "have" / "missing"; leer = beides
let query = "";

/* Stücke & Kategorien kommen aus dem Backend (Datenbank) */
let PIECES = [];

const OWN_OPTIONS = [
  { key: "have",    label: "Have it",       color: "#3fb950" },
  { key: "missing", label: "Don't have it", color: "#e5534b" },
];

/* Besitzt der User das Stück? -> pdf vorhanden = ja (automatisch) */
function isOwned(piece) {
  return !!(piece.pdf && piece.pdf.trim());
}

/* ---------- Farbe je Kategorie ---------- */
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
    console.error("Konnte Kategorien nicht laden:", err);
  }
}

async function loadPieces() {
  try {
    const res = await fetch("/api/pieces");
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    // has_pdf -> pdf-URL. "Have it/Don't have it" ergibt sich daraus automatisch.
    PIECES = data.map((p) => ({
      id:         p.id,
      title:      p.title,
      categories: Array.isArray(p.categories) ? p.categories : [],
      source:     p.source || "",
      youtube:    p.youtube || "",
      pdf:        p.has_pdf ? `/api/pieces/${p.id}/pdf` : "",
    }));
  } catch (err) {
    console.error("Konnte Noten nicht laden:", err);
    PIECES = [];
  }
  render();
}

/* ---------- Chips: zentrale Erzeugung & Toggle ---------- */
const catChips = new Map();  // Kategorie -> chip-Element
const ownChips = new Map();  // "have"/"missing" -> chip-Element

function mkChip(label, color, onClick) {
  const chip = document.createElement("button");
  chip.type = "button";
  chip.className = "chip";
  chip.textContent = label;
  chip.style.setProperty("--c", color);
  chip.setAttribute("aria-pressed", "false");
  chip.addEventListener("click", onClick);
  return chip;
}

function setChipState(chip, on) {
  if (!chip) return;
  chip.classList.toggle("active", on);
  chip.setAttribute("aria-pressed", on ? "true" : "false");
}

function toggleCat(cat) {
  activeFilters.has(cat) ? activeFilters.delete(cat) : activeFilters.add(cat);
  setChipState(catChips.get(cat), activeFilters.has(cat));
  render();
}

function toggleOwn(key) {
  ownFilter.has(key) ? ownFilter.delete(key) : ownFilter.add(key);
  setChipState(ownChips.get(key), ownFilter.has(key));
  render();
}

/* Kategorien-Filter neu aufbauen (nach dem Laden / neuer Kategorie) */
function buildFilters() {
  filtersEl.innerHTML = "";
  catChips.clear();
  CATEGORIES.forEach((cat) => {
    const chip = mkChip(cat, catColor(cat), () => toggleCat(cat));
    setChipState(chip, activeFilters.has(cat));
    catChips.set(cat, chip);
    filtersEl.appendChild(chip);
  });
}

function buildOwnFilters() {
  ownFiltersEl.innerHTML = "";
  ownChips.clear();
  OWN_OPTIONS.forEach((opt) => {
    const chip = mkChip(opt.label, opt.color, () => toggleOwn(opt.key));
    ownChips.set(opt.key, chip);
    ownFiltersEl.appendChild(chip);
  });
}

function resetFilters() {
  activeFilters.forEach((c) => setChipState(catChips.get(c), false));
  ownFilter.forEach((k) => setChipState(ownChips.get(k), false));
  activeFilters.clear();
  ownFilter.clear();
  render();
}

/* ---------- Popover öffnen/schließen ---------- */
function openPanel() {
  filterPanel.hidden = false;
  filterBtn.setAttribute("aria-expanded", "true");
  document.addEventListener("click", onDocClick, true);
}
function closePanel() {
  filterPanel.hidden = true;
  filterBtn.setAttribute("aria-expanded", "false");
  document.removeEventListener("click", onDocClick, true);
}
function onDocClick(e) {
  if (!filterPanel.contains(e.target) && !filterBtn.contains(e.target)) closePanel();
}
filterBtn.addEventListener("click", () => {
  filterPanel.hidden ? openPanel() : closePanel();
});
filterReset.addEventListener("click", resetFilters);
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !filterPanel.hidden) closePanel();
});

/* ---------- Aktive-Filter-Leiste + Badge ---------- */
function updateFilterChrome(visibleCount) {
  const active = [];
  ownFilter.forEach((k) => {
    const o = OWN_OPTIONS.find((x) => x.key === k);
    active.push({ label: o.label, color: o.color, remove: () => toggleOwn(k) });
  });
  activeFilters.forEach((c) =>
    active.push({ label: c, color: catColor(c), remove: () => toggleCat(c) })
  );

  filterBadge.hidden = active.length === 0;
  filterBadge.textContent = active.length;
  filterBtn.classList.toggle("has-active", active.length > 0);
  fpCount.textContent =
    visibleCount === PIECES.length ? "Alle" : `${visibleCount} Treffer`;

  activeBar.innerHTML = "";
  activeBar.hidden = active.length === 0;
  active.forEach((a) => {
    const chip = document.createElement("button");
    chip.className = "active-chip";
    chip.style.setProperty("--c", a.color);
    chip.innerHTML = `${a.label} <span aria-hidden="true">✕</span>`;
    chip.title = "Filter entfernen";
    chip.addEventListener("click", a.remove);
    activeBar.appendChild(chip);
  });
  if (active.length > 1) {
    const clear = document.createElement("button");
    clear.className = "active-clear";
    clear.textContent = "Alle löschen";
    clear.addEventListener("click", resetFilters);
    activeBar.appendChild(clear);
  }
}

/* ---------- Best-Match-Score (einfaches Fuzzy-Matching) ---------- */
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

/* ---------- Filtern + Sortieren ---------- */
function getVisiblePieces() {
  const list = PIECES.map((p, i) => ({ ...p, _i: i }));

  const filtered = list.filter((p) => {
    if (ownFilter.size > 0) {
      const state = isOwned(p) ? "have" : "missing";
      if (!ownFilter.has(state)) return false;
    }
    if (activeFilters.size > 0) {
      if (!p.categories.some((c) => activeFilters.has(c))) return false;
    }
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

/* ---------- Kachel erstellen ---------- */
function makeCard(piece) {
  const owned = isOwned(piece);

  const card = document.createElement("div");
  card.className = "card" + (owned ? "" : " missing");
  card.tabIndex = 0;
  card.setAttribute("role", "button");

  // Werkzeuge oben rechts: Bearbeiten & Löschen
  const tools = document.createElement("div");
  tools.className = "card-tools";
  const editBtn = document.createElement("button");
  editBtn.type = "button";
  editBtn.className = "card-tool";
  editBtn.title = "Bearbeiten";
  editBtn.setAttribute("aria-label", "Bearbeiten");
  editBtn.textContent = "✎";
  editBtn.addEventListener("click", (e) => { e.stopPropagation(); openModal(piece); });
  const delBtn = document.createElement("button");
  delBtn.type = "button";
  delBtn.className = "card-tool card-tool-del";
  delBtn.title = "Löschen";
  delBtn.setAttribute("aria-label", "Löschen");
  delBtn.textContent = "🗑";
  delBtn.addEventListener("click", (e) => { e.stopPropagation(); deletePiece(piece); });
  tools.append(editBtn, delBtn);

  const body = document.createElement("div");
  body.className = "card-body";

  const badge = document.createElement("span");
  badge.className = "status " + (owned ? "status-have" : "status-missing");
  badge.textContent = owned ? "Have it" : "Don't have it";

  const title = document.createElement("div");
  title.className = "card-title";
  title.textContent = piece.title;

  const footer = document.createElement("div");
  footer.className = "card-footer";

  const tags = document.createElement("div");
  tags.className = "card-tags";
  piece.categories.forEach((c) => {
    const tag = document.createElement("span");
    tag.className = "tag";
    tag.textContent = c;
    tag.style.setProperty("--c", catColor(c));
    tags.appendChild(tag);
  });
  footer.appendChild(tags);

  if (piece.source) {
    const src = document.createElement("a");
    src.className = "src-btn";
    src.href = piece.source;
    src.target = "_self";
    src.rel = "noopener";
    src.title = "Zur Originalseite";
    src.innerHTML = "Original <span aria-hidden='true'>↗</span>";
    src.addEventListener("click", (e) => e.stopPropagation());
    footer.appendChild(src);
  }

  body.append(badge, title, footer);
  card.append(tools, body);

  const activate = () => openDetail(piece);
  card.addEventListener("click", activate);
  card.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); activate(); }
  });

  return card;
}

/* ---------- Rendern ---------- */
function render() {
  const pieces = getVisiblePieces();
  grid.innerHTML = "";

  pieces.forEach((p) => grid.appendChild(makeCard(p)));

  emptyEl.hidden = pieces.length > 0;
  countEl.textContent =
    pieces.length === PIECES.length
      ? `${pieces.length} Stücke`
      : `${pieces.length} von ${PIECES.length} Stücken`;

  updateFilterChrome(pieces.length);
}

/* ===================================================================
 *  Hinzufügen / Bearbeiten / Löschen
 * =================================================================== */
let editingId = null;
let selectedCats = new Set();

function buildModalCats() {
  addCatsEl.innerHTML = "";
  CATEGORIES.forEach((cat) => {
    const chip = mkChip(cat, catColor(cat), () => {
      selectedCats.has(cat) ? selectedCats.delete(cat) : selectedCats.add(cat);
      setChipState(chip, selectedCats.has(cat));
    });
    setChipState(chip, selectedCats.has(cat));
    addCatsEl.appendChild(chip);
  });
}

function openModal(piece) {
  editingId = piece ? piece.id : null;
  modalTitleEl.textContent = piece ? "Noten bearbeiten" : "Noten hinzufügen";
  addSubmit.textContent = piece ? "Aktualisieren" : "Speichern";
  addTitleEl.value = piece ? piece.title : "";
  addSourceEl.value = piece ? piece.source : "";
  addYoutubeEl.value = piece ? piece.youtube : "";
  addFileEl.value = "";
  selectedCats = new Set(piece ? piece.categories : []);
  buildModalCats();

  // "PDF entfernen" nur beim Bearbeiten mit vorhandenem PDF anbieten
  const hasPdf = !!(piece && piece.pdf);
  addPdfCurrent.hidden = !hasPdf;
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

function showModalError(msg) {
  addError.textContent = msg;
  addError.hidden = false;
}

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
    buildFilters();          // Filterleiste aktualisieren
    selectedCats.add(name);  // neue Kategorie gleich auswählen
    buildModalCats();
    newcatName.value = "";
  } catch (err) {
    console.error("Kategorie anlegen fehlgeschlagen:", err);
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
    const url = editingId ? `/api/pieces/${editingId}` : "/api/pieces";
    const res = await fetch(url, { method: editingId ? "PUT" : "POST", body: fd });
    if (!res.ok) throw new Error("HTTP " + res.status);
    closeModal();
    await loadPieces();
  } catch (err) {
    console.error("Speichern fehlgeschlagen:", err);
    showModalError("Speichern fehlgeschlagen. Bitte erneut versuchen.");
  } finally {
    addSubmit.disabled = false;
  }
}

async function deletePiece(piece) {
  if (!window.confirm(`„${piece.title}" wirklich löschen?`)) return false;
  try {
    const res = await fetch(`/api/pieces/${piece.id}`, { method: "DELETE" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    await loadPieces();
    return true;
  } catch (err) {
    console.error("Löschen fehlgeschlagen:", err);
    return false;
  }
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
 *  Detail-Ansicht (vergrößerte Karte mit allen Infos & Aktionen)
 * =================================================================== */
let detailPiece = null;

function detailBtn(label, cls, onClick) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "btn " + cls;
  b.innerHTML = label;
  b.addEventListener("click", onClick);
  return b;
}
function detailLink(label, href, cls, download) {
  const a = document.createElement("a");
  a.className = "btn " + cls;
  a.href = href;
  a.innerHTML = label;
  if (download) {
    a.setAttribute("download", "");
  } else {
    a.target = "_blank";
    a.rel = "noopener";
  }
  return a;
}
function addMetaRow(label, value) {
  if (!value) return;
  const dt = document.createElement("dt");
  dt.textContent = label;
  const dd = document.createElement("dd");
  const a = document.createElement("a");
  a.className = "detail-link";
  a.href = value;
  a.target = "_blank";
  a.rel = "noopener";
  a.textContent = value;
  dd.appendChild(a);
  detailMeta.append(dt, dd);
}

function openDetail(piece) {
  detailPiece = piece;
  const owned = isOwned(piece);
  detailTitle.textContent = piece.title;

  // Status
  detailStatus.innerHTML = "";
  const badge = document.createElement("span");
  badge.className = "status " + (owned ? "status-have" : "status-missing");
  badge.textContent = owned ? "Have it" : "Don't have it";
  detailStatus.appendChild(badge);

  // Kategorien
  detailCats.innerHTML = "";
  if (piece.categories.length) {
    piece.categories.forEach((c) => {
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = c;
      tag.style.setProperty("--c", catColor(c));
      detailCats.appendChild(tag);
    });
  } else {
    const none = document.createElement("span");
    none.className = "detail-none";
    none.textContent = "Keine Kategorie";
    detailCats.appendChild(none);
  }

  // Meta-Links (als Text)
  detailMeta.innerHTML = "";
  addMetaRow("YouTube", piece.youtube);
  addMetaRow("Originalnoten", piece.source);

  // Aktionen
  detailActions.innerHTML = "";
  if (owned) {
    detailActions.appendChild(detailBtn("👁 Vorschau", "btn-primary",
      () => { closeDetail(); openViewer(piece); }));
    detailActions.appendChild(detailBtn("🎹 Piano Mode", "btn-primary",
      () => { closeDetail(); if (window.PianoMode) window.PianoMode.open(piece); }));
    detailActions.appendChild(detailLink("⬇ Download", piece.pdf + "?dl=1", "btn-ghost", true));
  }
  if (piece.youtube) detailActions.appendChild(detailLink("▶ YouTube", piece.youtube, "btn-ghost"));
  if (piece.source)  detailActions.appendChild(detailLink("↗ Originalnoten", piece.source, "btn-ghost"));
  detailActions.appendChild(detailBtn("✎ Bearbeiten", "btn-ghost",
    () => { closeDetail(); openModal(piece); }));
  detailActions.appendChild(detailBtn("🗑 Löschen", "btn-ghost btn-danger",
    async () => { if (await deletePiece(piece)) closeDetail(); }));

  detailModal.hidden = false;
  document.body.style.overflow = "hidden";
}

function closeDetail() {
  detailModal.hidden = true;
  document.body.style.overflow = "";
  detailPiece = null;
}

function setupDetail() {
  detailClose.addEventListener("click", closeDetail);
  detailModal.addEventListener("click", (e) => { if (e.target === detailModal) closeDetail(); });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !detailModal.hidden) closeDetail();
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
    vSource.target = "_self";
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
vPiano.addEventListener("click", () => {
  if (currentPiece && window.PianoMode) window.PianoMode.open(currentPiece);
});
window.addEventListener("popstate", () => {
  if (viewerOpen) closeViewer(true);
});
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && viewerOpen) closeViewer(false);
});

/* ---------- Sucheingabe ---------- */
searchEl.addEventListener("input", () => {
  query = searchEl.value;
  render();
});

/* ---------- Start ----------
 * Wird von auth.js erst NACH erfolgreicher Anmeldung aufgerufen.
 * Ohne Login werden keine Daten geladen (und die App ist ausgeblendet). */
let appStarted = false;
async function startApp() {
  if (!appStarted) {
    buildOwnFilters();
    setupModal();
    setupDetail();
    appStarted = true;
  }
  await loadCategories();
  buildFilters();
  await loadPieces();
}
window.startApp = startApp;
