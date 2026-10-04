/* ===================================================================
 *  App-Logik: zwei Speicher-Ebenen, Suche, Filter, Umsortieren.
 *
 *  Ebenen:
 *   - "Ausgewählt" (storage=selected): handverlesene Bibliothek, Kachel-Ansicht.
 *   - "Massenspeicher" (storage=mass): unsortierte Sammlungen, kompakte Liste
 *     mit Mehrfachauswahl und Sammel-Aktionen zum Umsortieren.
 *
 *  Auth-Modell:
 *   - Ohne Login darf man BROWSEN (Titel, Metadaten, Links).
 *   - Die Noten selbst (PDF ansehen, Download, Piano Mode) gibt es NUR angemeldet.
 *   - Hinzufügen/Bearbeiten/Umsortieren/Archiv ebenfalls nur angemeldet.
 * =================================================================== */

const grid        = document.getElementById("grid");
const massList    = document.getElementById("masslist");
const massRows    = document.getElementById("mass-rows");
const massAll     = document.getElementById("mass-select-all");
const filtersEl   = document.getElementById("filters");
const collectionsEl = document.getElementById("collections");
const collectionsSection = document.getElementById("collections-section");
const collectionReset = document.getElementById("collection-reset");
const searchEl    = document.getElementById("search");
const countEl     = document.getElementById("count");
const emptyEl     = document.getElementById("empty");
const filterReset = document.getElementById("filter-reset");
const viewSelectedBtn = document.getElementById("view-selected");
const viewMassBtn = document.getElementById("view-mass");
const viewArchiveBtn = document.getElementById("view-archive");
const viewWishesBtn = document.getElementById("view-wishes");
const wishBadge   = document.getElementById("wish-badge");
const massBadge   = document.getElementById("mass-badge");
const selectedBadge = document.getElementById("selected-badge");
const toastEl     = document.getElementById("toast");

const bulkbar     = document.getElementById("bulkbar");
const bulkCount   = document.getElementById("bulk-count");
const bulkPromote = document.getElementById("bulk-promote");
const bulkDemote  = document.getElementById("bulk-demote");
const bulkCat     = document.getElementById("bulk-cat");
const bulkCollection = document.getElementById("bulk-collection");
const bulkArchive = document.getElementById("bulk-archive");
const bulkClear   = document.getElementById("bulk-clear");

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
const addComposerEl = document.getElementById("add-composer");
const addArrangerEl = document.getElementById("add-arranger");
const addDifficultyEl = document.getElementById("add-difficulty");
const addCollectionEl = document.getElementById("add-collection");
const addTagsEl     = document.getElementById("add-tags");
const addNotesEl    = document.getElementById("add-notes");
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
const storageField  = document.getElementById("add-storage-field");
const storageBtns   = Array.from(document.querySelectorAll(".seg-btn[data-storage]"));
const collectionOptions = document.getElementById("collection-options");

/* Massen-Upload-Modal */
const massBtn      = document.getElementById("mass-btn");
const massModal    = document.getElementById("mass-modal");
const massForm     = document.getElementById("mass-form");
const massFiles    = document.getElementById("mass-files");
const massFilesInfo = document.getElementById("mass-files-info");
const massCollection = document.getElementById("mass-collection");
const massCategories = document.getElementById("mass-categories");
const massSkip     = document.getElementById("mass-skip");
const massProgress = document.getElementById("mass-progress");
const massBarFill  = document.getElementById("mass-bar-fill");
const massProgressText = document.getElementById("mass-progress-text");
const massReport   = document.getElementById("mass-report");
const massError    = document.getElementById("mass-error");
const massSubmit   = document.getElementById("mass-submit");
const massClose    = document.getElementById("mass-close");
const massCancel   = document.getElementById("mass-cancel");

/* Detail */
const detailModal   = document.getElementById("detail-modal");
const detailTitle   = document.getElementById("detail-title");
const detailCats    = document.getElementById("detail-cats");
const detailMeta    = document.getElementById("detail-meta");
const detailActions = document.getElementById("detail-actions");
const detailTools   = document.getElementById("detail-tools");
const detailClose   = document.getElementById("detail-close");

let activeFilters = new Set();
let activeCollection = null;   // id der gefilterten Sammlung
let query = "";
let PIECES = [];
let COLLECTIONS = [];
let selection = new Set();     // markierte ids im Massenspeicher
let view = "selected";         // "selected" | "mass" | "wishes" | "archive"
let currentUser = null;        // wird von auth.js gesetzt

function isAuthed() { return !!currentUser; }
function isListView() { return view === "mass"; }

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

function formatBytes(n) {
  if (!n) return "";
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(0) + " KB";
  return (n / 1024 / 1024).toFixed(1) + " MB";
}

const DIFFICULTY_LABEL = ["", "sehr leicht", "leicht", "mittel", "schwer", "sehr schwer"];
function difficultyText(d) {
  if (!d) return "";
  return "★".repeat(d) + "☆".repeat(5 - d) + " · " + DIFFICULTY_LABEL[d];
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

async function loadCollections() {
  try {
    const res = await fetch("/api/collections");
    if (!res.ok) throw new Error("HTTP " + res.status);
    COLLECTIONS = await res.json();
  } catch (err) {
    console.error("Sammlungen konnten nicht geladen werden:", err);
    COLLECTIONS = [];
  }
  buildCollections();
  fillCollectionOptions();
}

function mapPiece(p) {
  return {
    id:         p.id,
    title:      p.title,
    categories: Array.isArray(p.categories) ? p.categories : [],
    tags:       Array.isArray(p.tags) ? p.tags : [],
    source:     p.source || "",
    youtube:    p.youtube || "",
    composer:   p.composer || "",
    arranger:   p.arranger || "",
    difficulty: p.difficulty || 0,
    notes:      p.notes || "",
    storage:    p.storage || "selected",
    collection: p.collection || "",
    collectionId: p.collection_id || null,
    pdfSize:    p.pdf_size || 0,
    pdfName:    p.pdf_filename || "",
    pdf:        p.has_pdf ? `/api/pieces/${p.id}/pdf` : "",
  };
}

function piecesUrl() {
  const params = new URLSearchParams();
  if (view === "mass") {
    params.set("storage", "mass");
    if (activeCollection) params.set("collection", String(activeCollection));
    return "/api/pieces?" + params;
  }
  if (view === "selected") {
    params.set("storage", "selected");
    return "/api/pieces?" + params;
  }
  // Wünsche & Archiv zeigen beide Ebenen
  params.set("storage", "all");
  return (view === "archive" ? "/api/archive?" : "/api/wishes?") + params;
}

async function loadPieces() {
  try {
    const res = await fetch(piecesUrl());
    if (!res.ok) throw new Error("HTTP " + res.status);
    PIECES = (await res.json()).map(mapPiece);
  } catch (err) {
    console.error("Noten konnten nicht geladen werden:", err);
    PIECES = [];
  }
  // Markierungen, die nicht mehr sichtbar sind, fallen weg
  const visible = new Set(PIECES.map((p) => p.id));
  selection.forEach((id) => { if (!visible.has(id)) selection.delete(id); });
  render();
}

async function loadStats() {
  try {
    const res = await fetch("/api/stats");
    if (!res.ok) return;
    const s = await res.json();
    setBadge(selectedBadge, s.selected);
    setBadge(massBadge, s.mass);
  } catch (_) {}
}

function setBadge(el, n) {
  el.textContent = n;
  el.hidden = !n;
}

/* ===================================================================
 *  Seitenleiste: Kategorien & Sammlungen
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
    btn.className = "side-item cat-item";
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
  fillBulkCategories();
}

function buildCollections() {
  collectionsEl.innerHTML = "";
  const withPieces = COLLECTIONS.filter((c) => c.pieces > 0);
  collectionsSection.hidden = withPieces.length === 0;
  withPieces.forEach((col) => {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "side-item";
    btn.setAttribute("aria-pressed", activeCollection === col.id ? "true" : "false");
    btn.classList.toggle("active", activeCollection === col.id);
    const name = document.createElement("span");
    name.className = "cat-name";
    name.textContent = col.name;
    const badge = document.createElement("span");
    badge.className = "side-badge";
    badge.textContent = col.pieces;
    btn.append(name, badge);
    btn.addEventListener("click", () => {
      activeCollection = activeCollection === col.id ? null : col.id;
      collectionReset.hidden = !activeCollection;
      if (activeCollection && view !== "mass") { setView("mass"); return; }
      buildCollections();
      loadPieces();
    });
    li.appendChild(btn);
    collectionsEl.appendChild(li);
  });
  collectionReset.hidden = !activeCollection;
}

collectionReset.addEventListener("click", () => {
  activeCollection = null;
  buildCollections();
  loadPieces();
});

function fillCollectionOptions() {
  collectionOptions.innerHTML = "";
  COLLECTIONS.forEach((c) => {
    const o = document.createElement("option");
    o.value = c.name;
    collectionOptions.appendChild(o);
  });
  bulkCollection.innerHTML = '<option value="">Sammlung zuweisen…</option>';
  COLLECTIONS.forEach((c) => {
    const o = document.createElement("option");
    o.value = c.name;
    o.textContent = c.name;
    bulkCollection.appendChild(o);
  });
  const none = document.createElement("option");
  none.value = "__none__";
  none.textContent = "– keine Sammlung –";
  bulkCollection.appendChild(none);
}

function fillBulkCategories() {
  bulkCat.innerHTML = '<option value="">Kategorie zuweisen…</option>';
  CATEGORIES.forEach((c) => {
    const o = document.createElement("option");
    o.value = c;
    o.textContent = c;
    bulkCat.appendChild(o);
  });
}

function resetFilters() {
  activeFilters.forEach((c) => setItemState(catItems.get(c), false));
  activeFilters.clear();
  filterReset.hidden = true;
  render();
}
filterReset.addEventListener("click", resetFilters);

/* Ansicht wechseln */
function setView(mode) {
  if ((mode === "archive" || mode === "wishes") && !isAuthed()) mode = "selected";
  view = mode;
  selection.clear();
  if (mode !== "mass") activeCollection = null;
  viewSelectedBtn.classList.toggle("active", view === "selected");
  viewMassBtn.classList.toggle("active", view === "mass");
  viewWishesBtn.classList.toggle("active", view === "wishes");
  viewArchiveBtn.classList.toggle("active", view === "archive");
  buildCollections();
  loadPieces();
}
viewSelectedBtn.addEventListener("click", () => setView("selected"));
viewMassBtn.addEventListener("click", () => setView("mass"));
viewWishesBtn.addEventListener("click", () => setView("wishes"));
viewArchiveBtn.addEventListener("click", () => setView("archive"));

/* ===================================================================
 *  Suche + Filtern + Sortieren
 * =================================================================== */
function matchScore(piece, q) {
  if (!q) return 0;
  const t = (piece.title + " " + piece.arranger + " " + piece.composer).toLowerCase();
  q = q.toLowerCase().trim();
  const title = piece.title.toLowerCase();
  if (title === q) return 1000;
  if (title.startsWith(q)) return 500 - title.length;
  const idx = t.indexOf(q);
  if (idx !== -1) return 300 - idx;
  const initials = title.split(/\s+/).map((w) => w[0]).join("");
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
      p._score = matchScore(p, query);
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

function openPiano(piece) { if (window.PianoMode) window.PianoMode.open(piece); }

/* ===================================================================
 *  Kachel (Ausgewählt / Wünsche / Archiv)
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
  body.appendChild(title);

  if (piece.arranger || piece.composer) {
    const by = document.createElement("div");
    by.className = "card-by";
    by.textContent = [piece.composer, piece.arranger].filter(Boolean).join(" · ");
    body.appendChild(by);
  }

  const tags = document.createElement("div");
  tags.className = "card-tags";
  piece.categories.forEach((c) => {
    const tag = document.createElement("span");
    tag.className = "tag";
    tag.textContent = c;
    tag.style.setProperty("--c", catColor(c));
    tags.appendChild(tag);
  });
  if (piece.storage === "mass") {
    const tag = document.createElement("span");
    tag.className = "tag tag-mass";
    tag.textContent = "📦 Massenspeicher";
    tags.appendChild(tag);
  }
  body.appendChild(tags);

  const actions = document.createElement("div");
  actions.className = "card-actions";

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

/* ===================================================================
 *  Massenspeicher-Zeile (kompakt, mehrfach markierbar)
 * =================================================================== */
function makeMassRow(piece) {
  const row = document.createElement("div");
  row.className = "mass-row" + (hasPdf(piece) ? "" : " dim");

  const check = document.createElement("label");
  check.className = "mass-check";
  const box = document.createElement("input");
  box.type = "checkbox";
  box.checked = selection.has(piece.id);
  box.setAttribute("aria-label", "„" + piece.title + "“ markieren");
  box.disabled = !isAuthed();
  box.addEventListener("change", () => {
    box.checked ? selection.add(piece.id) : selection.delete(piece.id);
    row.classList.toggle("picked", box.checked);
    updateBulkbar();
  });
  check.appendChild(box);
  row.classList.toggle("picked", box.checked);

  const title = document.createElement("button");
  title.type = "button";
  title.className = "mass-title";
  title.textContent = piece.title;
  title.addEventListener("click", () => openDetail(piece));

  const arranger = document.createElement("span");
  arranger.className = "mass-col-meta";
  arranger.textContent = piece.arranger || piece.composer || "–";

  const col = document.createElement("span");
  col.className = "mass-col-meta";
  col.textContent = piece.collection || "–";

  const size = document.createElement("span");
  size.className = "mass-col-size";
  size.textContent = hasPdf(piece) ? formatBytes(piece.pdfSize) : "kein PDF";

  const acts = document.createElement("span");
  acts.className = "mass-col-acts";
  if (isAuthed()) {
    acts.appendChild(iconBtn("card-tool", "★", "Nach Ausgewählt verschieben",
      () => movePieces([piece.id], "selected")));
    if (hasPdf(piece)) {
      acts.appendChild(iconBtn("card-tool", "▶", "Piano Mode", () => openPiano(piece)));
    }
    acts.appendChild(iconBtn("card-tool", "✎", "Bearbeiten", () => openModal(piece)));
  } else if (hasPdf(piece)) {
    acts.appendChild(iconBtn("card-tool", "🔒", "Zum Ansehen anmelden",
      () => window.openAuth && window.openAuth()));
  }

  row.append(check, title, arranger, col, size, acts);
  return row;
}

function render() {
  const pieces = getVisiblePieces();
  const list = isListView();

  grid.hidden = list;
  massList.hidden = !list;

  if (list) {
    massRows.innerHTML = "";
    pieces.forEach((p) => massRows.appendChild(makeMassRow(p)));
    massAll.checked = pieces.length > 0 && pieces.every((p) => selection.has(p.id));
    massAll.disabled = !isAuthed() || pieces.length === 0;
  } else {
    grid.innerHTML = "";
    pieces.forEach((p) => grid.appendChild(makeCard(p)));
  }

  emptyEl.hidden = pieces.length > 0;
  emptyEl.textContent =
    view === "archive" ? "Archiv ist leer." :
    view === "wishes"  ? "Keine offenen Wünsche." :
    view === "mass"    ? "Massenspeicher ist leer – lade mit „Massen-Upload“ eine Sammlung hoch." :
                         "Keine Noten gefunden.";

  const label =
    view === "archive" ? "im Archiv" :
    view === "wishes"  ? "Wünsche" :
    view === "mass"    ? "im Massenspeicher" : "ausgewählt";
  countEl.textContent =
    pieces.length === PIECES.length
      ? `${pieces.length} ${label}`
      : `${pieces.length} von ${PIECES.length} ${label}`;

  updateBulkbar();
}

massAll.addEventListener("change", () => {
  const pieces = getVisiblePieces();
  if (massAll.checked) pieces.forEach((p) => selection.add(p.id));
  else pieces.forEach((p) => selection.delete(p.id));
  render();
});

/* ===================================================================
 *  Umsortieren: Sammel-Aktionen
 * =================================================================== */
function updateBulkbar() {
  const on = isListView() && isAuthed() && selection.size > 0;
  bulkbar.hidden = !on;
  if (on) bulkCount.textContent = selection.size + " markiert";
}

bulkClear.addEventListener("click", () => { selection.clear(); render(); });

async function bulkUpdate(body, successMsg) {
  const ids = Array.from(selection);
  if (!ids.length) return;
  try {
    const res = await fetch("/api/pieces/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids, ...body }),
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    selection.clear();
    await loadCollections();
    await loadPieces();
    loadStats();
    showToast(successMsg.replace("{n}", data.updated));
  } catch (err) {
    console.error(err);
    showToast("Umsortieren fehlgeschlagen.");
  }
}

bulkPromote.addEventListener("click", () =>
  bulkUpdate({ storage: "selected" }, "{n} Stücke nach „Ausgewählt“ verschoben."));
bulkDemote.addEventListener("click", () =>
  bulkUpdate({ storage: "mass" }, "{n} Stücke in den Massenspeicher verschoben."));
bulkArchive.addEventListener("click", () => {
  if (!window.confirm(selection.size + " Stücke ins Archiv verschieben?")) return;
  bulkUpdate({ archived: true }, "{n} Stücke ins Archiv verschoben.");
});
bulkCat.addEventListener("change", () => {
  const cat = bulkCat.value;
  bulkCat.value = "";
  if (cat) bulkUpdate({ add_categories: [cat] }, "{n} Stücke: Kategorie „" + cat + "“ ergänzt.");
});
bulkCollection.addEventListener("change", () => {
  const name = bulkCollection.value;
  bulkCollection.value = "";
  if (!name) return;
  const target = name === "__none__" ? "" : name;
  bulkUpdate({ collection: target },
    target ? "{n} Stücke der Sammlung „" + target + "“ zugeordnet."
           : "{n} Stücke aus der Sammlung entfernt.");
});

/* Einzelnes Stück zwischen den Ebenen verschieben */
async function movePieces(ids, storage) {
  try {
    const res = await fetch(`/api/pieces/${ids[0]}/move`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ storage }),
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    await loadPieces();
    loadStats();
    showToast(storage === "selected"
      ? "Nach „Ausgewählt“ verschoben."
      : "In den Massenspeicher verschoben.");
    return true;
  } catch (err) {
    console.error(err);
    showToast("Verschieben fehlgeschlagen.");
    return false;
  }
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

function metaRow(label, value) {
  if (!value) return;
  const dt = document.createElement("dt");
  dt.textContent = label;
  const dd = document.createElement("dd");
  dd.textContent = value;
  detailMeta.append(dt, dd);
}

function openDetail(piece) {
  detailPiece = piece;
  const owned = hasPdf(piece);
  detailTitle.textContent = piece.title;

  detailCats.innerHTML = "";
  piece.categories.forEach((c) => {
    const tag = document.createElement("span");
    tag.className = "tag";
    tag.textContent = c;
    tag.style.setProperty("--c", catColor(c));
    detailCats.appendChild(tag);
  });
  piece.tags.forEach((t) => {
    const tag = document.createElement("span");
    tag.className = "tag tag-plain";
    tag.textContent = "#" + t;
    detailCats.appendChild(tag);
  });

  detailMeta.innerHTML = "";
  metaRow("Speicher", piece.storage === "mass" ? "📦 Massenspeicher" : "★ Ausgewählt");
  metaRow("Sammlung", piece.collection);
  metaRow("Komponist", piece.composer);
  metaRow("Arrangeur", piece.arranger);
  metaRow("Schwierigkeit", difficultyText(piece.difficulty));
  metaRow("Datei", owned ? (piece.pdfName || "PDF") + " · " + formatBytes(piece.pdfSize) : "");
  metaRow("Notizen", piece.notes);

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
      // Umsortieren zwischen den Ebenen – in beide Richtungen
      const toMass = piece.storage === "selected";
      detailTools.appendChild(iconBtn("pill ghost-pill",
        toMass ? "📦 In den Massenspeicher" : "★ Nach Ausgewählt",
        "Speicher wechseln",
        () => movePieces([piece.id], toMass ? "mass" : "selected")
          .then((ok) => { if (ok) closeDetail(); })));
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
let formStorage = "selected";

function setFormStorage(s) {
  formStorage = s === "mass" ? "mass" : "selected";
  storageBtns.forEach((b) => b.classList.toggle("active", b.dataset.storage === formStorage));
}
storageBtns.forEach((b) => b.addEventListener("click", () => setFormStorage(b.dataset.storage)));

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
  newcatRow.hidden = wishMode;             // neue Kategorien nur für Angemeldete
  storageField.hidden = wishMode;          // Wünsche landen immer in der Bibliothek
  addTitleEl.value = piece ? piece.title : "";
  addSourceEl.value = piece ? piece.source : "";
  addYoutubeEl.value = piece ? piece.youtube : "";
  addComposerEl.value = piece ? piece.composer : "";
  addArrangerEl.value = piece ? piece.arranger : "";
  addDifficultyEl.value = String(piece ? piece.difficulty : 0);
  addCollectionEl.value = piece ? piece.collection : "";
  addTagsEl.value = piece ? piece.tags.join(", ") : "";
  addNotesEl.value = piece ? piece.notes : "";
  addFileEl.value = "";
  setFormStorage(piece ? piece.storage : (view === "mass" ? "mass" : "selected"));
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
  fd.append("composer", addComposerEl.value.trim());
  fd.append("arranger", addArrangerEl.value.trim());
  fd.append("difficulty", addDifficultyEl.value);
  fd.append("notes", addNotesEl.value.trim());
  fd.append("collection", addCollectionEl.value.trim());
  fd.append("storage", formStorage);
  fd.append("tags", addTagsEl.value.trim());
  // Immer mitschicken – auch leer, damit "alle Kategorien entfernt" ankommt.
  fd.append("categories", Array.from(selectedCats).join(","));
  if (addFileEl.files[0]) fd.append("pdf", addFileEl.files[0]);
  if (editingId && removePdfChk.checked) fd.append("remove_pdf", "1");
  addSubmit.disabled = true;
  try {
    if (!isAuthed()) {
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
    await loadCategories();
    buildFilters();
    await loadCollections();
    await loadPieces();
    loadStats();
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
    loadStats();
    return true;
  } catch (err) { console.error(err); return false; }
}

async function restorePieceClient(piece) {
  try {
    const res = await fetch(`/api/pieces/${piece.id}/restore`, { method: "POST" });
    if (!res.ok && res.status !== 204) throw new Error("HTTP " + res.status);
    await loadPieces();
    loadStats();
    return true;
  } catch (err) { console.error(err); return false; }
}

async function approveWishClient(piece) {
  try {
    const res = await fetch(`/api/wishes/${piece.id}/approve`, { method: "POST" });
    if (!res.ok && res.status !== 204) throw new Error("HTTP " + res.status);
    await loadPieces();
    updateWishBadge();
    loadStats();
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
    loadStats();
    return true;
  } catch (err) { console.error(err); return false; }
}

async function updateWishBadge() {
  if (!isAuthed()) { wishBadge.hidden = true; return; }
  try {
    const res = await fetch("/api/wishes?storage=all");
    if (!res.ok) return;
    const wishes = await res.json();
    setBadge(wishBadge, wishes.length);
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
 *  Massen-Upload: viele PDFs, in Häppchen, mit Fortschritt
 * =================================================================== */
const MASS_CHUNK = 10;

function openMassModal() {
  massForm.reset();
  massSkip.checked = true;
  massFilesInfo.textContent = "";
  massProgress.hidden = true;
  massReport.hidden = true;
  massReport.innerHTML = "";
  massError.hidden = true;
  massSubmit.disabled = false;
  massModal.hidden = false;
  document.body.style.overflow = "hidden";
}
function closeMassModal() {
  massModal.hidden = true;
  document.body.style.overflow = "";
}

massFiles.addEventListener("change", () => {
  const n = massFiles.files.length;
  const bytes = Array.from(massFiles.files).reduce((a, f) => a + f.size, 0);
  massFilesInfo.textContent = n ? `${n} Dateien · ${formatBytes(bytes)}` : "";
});

massForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const files = Array.from(massFiles.files);
  if (!files.length) { massError.textContent = "Bitte PDFs auswählen."; massError.hidden = false; return; }

  massError.hidden = true;
  massReport.hidden = true;
  massReport.innerHTML = "";
  massProgress.hidden = false;
  massSubmit.disabled = true;

  const collection = massCollection.value.trim();
  const cats = massCategories.value.trim();
  const totals = { created: 0, skipped: 0, failed: 0 };
  const details = [];

  for (let i = 0; i < files.length; i += MASS_CHUNK) {
    const chunk = files.slice(i, i + MASS_CHUNK);
    const fd = new FormData();
    chunk.forEach((f) => fd.append("files", f));
    if (collection) fd.append("collection", collection);
    if (cats) fd.append("categories", cats);
    fd.append("skip_existing", massSkip.checked ? "1" : "0");

    const done = Math.min(i + chunk.length, files.length);
    massProgressText.textContent = `${done} von ${files.length} Dateien…`;
    massBarFill.style.width = Math.round((done / files.length) * 100) + "%";

    try {
      const res = await fetch("/api/mass/upload", { method: "POST", body: fd });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      totals.created += data.created || 0;
      totals.skipped += data.skipped || 0;
      totals.failed  += data.failed || 0;
      (data.results || []).forEach((r) => details.push(r));
    } catch (err) {
      console.error(err);
      totals.failed += chunk.length;
      chunk.forEach((f) => details.push({
        filename: f.name, status: "error", reason: "Upload fehlgeschlagen",
      }));
    }
  }

  massProgressText.textContent = `Fertig: ${totals.created} neu, ${totals.skipped} übersprungen, ${totals.failed} Fehler.`;
  renderMassReport(details);
  massSubmit.disabled = false;

  await loadCollections();
  await loadPieces();
  loadStats();
  if (totals.created > 0 && view !== "mass") setView("mass");
  showToast(`Massen-Upload: ${totals.created} neu, ${totals.skipped} übersprungen.`);
});

function renderMassReport(details) {
  massReport.innerHTML = "";
  const notCreated = details.filter((r) => r.status !== "created");
  if (!notCreated.length) {
    massReport.hidden = true;
    return;
  }
  const head = document.createElement("p");
  head.className = "field-hint";
  head.textContent = `${notCreated.length} Dateien wurden nicht übernommen:`;
  massReport.appendChild(head);
  notCreated.forEach((r) => {
    const line = document.createElement("div");
    line.className = "mass-report-line " + (r.status === "error" ? "err" : "");
    line.textContent = (r.filename || r.title || "?") + " – " + (r.reason || r.status);
    massReport.appendChild(line);
  });
  massReport.hidden = false;
}

massBtn.addEventListener("click", openMassModal);
massClose.addEventListener("click", closeMassModal);
massCancel.addEventListener("click", closeMassModal);
massModal.addEventListener("click", (e) => { if (e.target === massModal) closeMassModal(); });
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !massModal.hidden) closeMassModal();
});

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
  addBtn.hidden = false;
  addBtn.innerHTML = currentUser
    ? '<span aria-hidden="true">＋</span> Hinzufügen'
    : '<span aria-hidden="true">＋</span> Wunsch äußern';
  massBtn.hidden = !currentUser;
  viewArchiveBtn.hidden = !currentUser;
  viewWishesBtn.hidden = !currentUser;
  updateWishBadge();
  if (!currentUser && (view === "archive" || view === "wishes")) { setView("selected"); return; }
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
  await loadCollections();
  await loadPieces();
  loadStats();
}
boot();
