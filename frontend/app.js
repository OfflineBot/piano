/* ===================================================================
 *  App logic: one card design for every view, search, category filter,
 *  multi-select and re-sorting between the two storage tiers.
 *
 *  Tiers (interchangeable, a sheet can be moved either way):
 *   - "Selected"     (storage=selected) - the curated library
 *   - "Bulk storage" (storage=mass)     - unsorted collections
 *
 *  Views: all | selected | mass | archive. They all render the same cards
 *  and share the same bulk actions, so moving things around works the same
 *  way everywhere.
 *
 *  Auth model:
 *   - Without a login you may BROWSE (titles, metadata, links).
 *   - The sheets themselves (view PDF, download, piano mode) need a login.
 *   - Adding/editing/moving/archiving needs a login too.
 * =================================================================== */

const grid        = document.getElementById("grid");
const filtersEl   = document.getElementById("filters");
const searchEl    = document.getElementById("search");
const countEl     = document.getElementById("count");
const emptyEl     = document.getElementById("empty");
const filterReset = document.getElementById("filter-reset");
const toastEl     = document.getElementById("toast");

const selectAllWrap = document.getElementById("select-all-wrap");
const selectAllBox  = document.getElementById("select-all");

const VIEW_BTNS = {
  all:      document.getElementById("view-all"),
  selected: document.getElementById("view-selected"),
  mass:     document.getElementById("view-mass"),
  archive:  document.getElementById("view-archive"),
};
const BADGES = {
  all:      document.getElementById("all-badge"),
  selected: document.getElementById("selected-badge"),
  mass:     document.getElementById("mass-badge"),
  archive:  document.getElementById("archive-badge"),
};

const bulkbar      = document.getElementById("bulkbar");
const bulkCount    = document.getElementById("bulk-count");
const bulkToSel    = document.getElementById("bulk-to-selected");
const bulkToMass   = document.getElementById("bulk-to-mass");
const bulkCat      = document.getElementById("bulk-cat");
const bulkCatRem   = document.getElementById("bulk-cat-remove");
const bulkRestore  = document.getElementById("bulk-restore");
const bulkArchive  = document.getElementById("bulk-archive");
const bulkClear    = document.getElementById("bulk-clear");

const viewer     = document.getElementById("viewer");
const vFrame     = document.getElementById("viewer-frame");
const vTitle     = document.getElementById("viewer-title");
const vDownload  = document.getElementById("viewer-download");
const vSource    = document.getElementById("viewer-source");
const vClose     = document.getElementById("viewer-close");
const vPiano     = document.getElementById("viewer-piano");

/* Add/edit modal */
const addBtn        = document.getElementById("add-btn");
const addModal      = document.getElementById("add-modal");
const addForm       = document.getElementById("add-form");
const addTitleEl    = document.getElementById("add-title");
const addSourceEl   = document.getElementById("add-source");
const addYoutubeEl  = document.getElementById("add-youtube");
const addComposerEl = document.getElementById("add-composer");
const addArrangerEl = document.getElementById("add-arranger");
const addDifficultyEl = document.getElementById("add-difficulty");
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
const storageBtns   = Array.from(document.querySelectorAll("#add-form .seg-btn[data-storage]"));

/* Bulk upload modal */
const massBtn      = document.getElementById("mass-btn");
const massModal    = document.getElementById("mass-modal");
const massForm     = document.getElementById("mass-form");
const massFiles    = document.getElementById("mass-files");
const massFilesInfo = document.getElementById("mass-files-info");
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
const massSegBtns  = Array.from(document.querySelectorAll(".mass-seg-btn"));

/* Detail */
const detailModal   = document.getElementById("detail-modal");
const detailTitle   = document.getElementById("detail-title");
const detailCats    = document.getElementById("detail-cats");
const detailMeta    = document.getElementById("detail-meta");
const detailActions = document.getElementById("detail-actions");
const detailTools   = document.getElementById("detail-tools");
const detailClose   = document.getElementById("detail-close");

const TIER_LABEL = { selected: "Selected", mass: "Bulk storage" };

let activeFilters = new Set();
let query = "";
let PIECES = [];
let PIECE_BY_ID = new Map();   // for the delegated grid handlers
let selection = new Set();
let VISIBLE = [];          // result of the last getVisiblePieces()
let view = "selected";     // all | selected | mass | archive
let currentUser = null;    // set by auth.js

function isAuthed() { return !!currentUser; }

/* Small hint toast at the bottom */
let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("show"), 4000);
}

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

/* "1 sheet" vs "3 sheets" - used in every toast that reports a count. */
function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

const DIFFICULTY_LABEL = ["", "very easy", "easy", "medium", "hard", "very hard"];
function difficultyText(d) {
  return d ? `${d} of 5 - ${DIFFICULTY_LABEL[d]}` : "";
}

/* ===================================================================
 *  Loading data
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
    console.error("could not load categories:", err);
  }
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
    pdfSize:    p.pdf_size || 0,
    pdfName:    p.pdf_filename || "",
    pdf:        p.has_pdf ? `/api/pieces/${p.id}/pdf` : "",
  };
}

function piecesUrl() {
  if (view === "archive") return "/api/archive?storage=all";
  if (view === "all") return "/api/pieces?storage=all";
  return "/api/pieces?storage=" + view;
}

async function loadPieces(skipRender) {
  try {
    const res = await fetch(piecesUrl());
    if (!res.ok) throw new Error("HTTP " + res.status);
    PIECES = (await res.json()).map(mapPiece);
  } catch (err) {
    console.error("could not load sheets:", err);
    PIECES = [];
  }
  PIECE_BY_ID = new Map(PIECES.map((p) => [p.id, p]));
  // Drop selections that are no longer on screen
  const visible = new Set(PIECES.map((p) => p.id));
  selection.forEach((id) => { if (!visible.has(id)) selection.delete(id); });
  if (!skipRender) render();
}

async function loadStats() {
  try {
    const res = await fetch("/api/stats");
    if (!res.ok) return;
    const s = await res.json();
    setBadge(BADGES.all, s.total);
    setBadge(BADGES.selected, s.selected);
    setBadge(BADGES.mass, s.mass);
    setBadge(BADGES.archive, s.archived);
  } catch (_) {}
}

function setBadge(el, n) {
  if (!el) return;
  el.textContent = n;
  el.hidden = !n;
}

/* ===================================================================
 *  Sidebar: category filter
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
  scheduleRender();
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
    const dot = document.createElement("span");
    dot.className = "cat-dot";
    const name = document.createElement("span");
    name.className = "cat-name";
    name.textContent = cat;
    btn.append(dot, name);
    btn.addEventListener("click", () => toggleCat(cat));
    setItemState(btn, activeFilters.has(cat));
    catItems.set(cat, btn);
    li.appendChild(btn);
    filtersEl.appendChild(li);
  });
  fillBulkCategories();
}

function fillBulkCategories() {
  const fill = (sel, placeholder) => {
    sel.innerHTML = "";
    const first = document.createElement("option");
    first.value = "";
    first.textContent = placeholder;
    sel.appendChild(first);
    CATEGORIES.forEach((c) => {
      const o = document.createElement("option");
      o.value = c;
      o.textContent = c;
      sel.appendChild(o);
    });
  };
  fill(bulkCat, "Add category…");
  fill(bulkCatRem, "Remove category…");
}

function resetFilters() {
  activeFilters.forEach((c) => setItemState(catItems.get(c), false));
  activeFilters.clear();
  filterReset.hidden = true;
  render();
}
filterReset.addEventListener("click", resetFilters);

/* Switching views */
function setView(mode) {
  if (mode === "archive" && !isAuthed()) mode = "selected";
  view = mode;
  selection.clear();
  Object.entries(VIEW_BTNS).forEach(([k, btn]) => {
    btn.classList.toggle("active", k === view);
  });
  loadPieces();
}
Object.entries(VIEW_BTNS).forEach(([mode, btn]) => {
  btn.addEventListener("click", () => setView(mode));
});

/* ===================================================================
 *  Search + filter + sort
 * =================================================================== */
function matchScore(piece, q) {
  if (!q) return 0;
  const haystack = (piece.title + " " + piece.arranger + " " + piece.composer).toLowerCase();
  q = q.toLowerCase().trim();
  const title = piece.title.toLowerCase();
  if (title === q) return 1000;
  if (title.startsWith(q)) return 500 - title.length;
  const idx = haystack.indexOf(q);
  if (idx !== -1) return 300 - idx;
  const initials = title.split(/\s+/).map((w) => w[0]).join("");
  if (initials.startsWith(q)) return 200;
  let pos = 0;
  for (const ch of q) {
    pos = haystack.indexOf(ch, pos);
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
    filtered.sort((a, b) => a.title.localeCompare(b.title, "en"));
  }
  return filtered;
}

/* ===================================================================
 *  Buttons
 * =================================================================== */
function textBtn(cls, label, title, onClick) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = cls;
  b.textContent = label;
  b.title = title || label;
  b.addEventListener("click", (e) => { e.stopPropagation(); onClick(); });
  return b;
}

function openPiano(piece) { if (window.PianoMode) window.PianoMode.open(piece); }

/* ===================================================================
 *  The card - identical in every view
 * =================================================================== */
function makeCard(piece) {
  const owned = hasPdf(piece);

  const card = document.createElement("article");
  card.className = "card" + (owned ? "" : " dim") +
    (selection.has(piece.id) ? " picked" : "");
  card.dataset.id = piece.id;
  card.tabIndex = 0;
  card.setAttribute("role", "button");

  // Multi-select: available in every view once signed in.
  // The handlers live on the grid (see wireGrid) - with up to a few hundred
  // cards, per-card listeners were the single biggest cost of a re-render.
  if (isAuthed()) {
    const pick = document.createElement("label");
    pick.className = "card-pick";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = selection.has(piece.id);
    box.setAttribute("aria-label", `Select "${piece.title}"`);
    pick.appendChild(box);
    card.appendChild(pick);
  }

  const body = document.createElement("div");
  body.className = "card-body";

  const title = document.createElement("h3");
  title.className = "card-title";
  title.textContent = piece.title;
  body.appendChild(title);

  if (piece.composer || piece.arranger) {
    const by = document.createElement("p");
    by.className = "card-by";
    by.textContent = [piece.composer, piece.arranger].filter(Boolean).join(" \u00b7 ");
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
  // Show the tier wherever both are mixed together
  if (view === "all" || view === "archive") {
    const tier = document.createElement("span");
    tier.className = "tag tag-tier";
    tier.textContent = TIER_LABEL[piece.storage] || piece.storage;
    tags.appendChild(tier);
  }
  body.appendChild(tags);
  card.appendChild(body);

  const actions = document.createElement("div");
  actions.className = "card-actions";
  const act = (label, title, action, cls) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "act-btn" + (cls ? " " + cls : "");
    b.textContent = label;
    b.title = title;
    b.dataset.act = action;
    return b;
  };
  if (view === "archive" && isAuthed()) {
    actions.appendChild(act("Restore", "Restore from the archive", "restore"));
  } else if (owned && isAuthed()) {
    actions.appendChild(act("Play", "Piano mode", "play", "act-play"));
  } else if (owned && !isAuthed()) {
    actions.appendChild(act("Sign in", "Sign in to view the sheet", "signin"));
  } else {
    const note = document.createElement("span");
    note.className = "card-note";
    note.textContent = "no PDF";
    actions.appendChild(note);
  }
  card.appendChild(actions);

  return card;
}

/* One set of handlers for the whole grid instead of a handful per card. */
function wireGrid() {
  const pieceOf = (el) => {
    const card = el.closest(".card");
    return card ? PIECE_BY_ID.get(Number(card.dataset.id)) : null;
  };

  grid.addEventListener("click", (e) => {
    const piece = pieceOf(e.target);
    if (!piece) return;
    if (e.target.closest(".card-pick")) return;   // handled by "change"
    const btn = e.target.closest("[data-act]");
    if (btn) {
      e.stopPropagation();
      if (btn.dataset.act === "play") openPiano(piece);
      else if (btn.dataset.act === "restore") restorePieceClient(piece);
      else if (btn.dataset.act === "signin") window.openAuth && window.openAuth();
      return;
    }
    openDetail(piece);
  });

  grid.addEventListener("change", (e) => {
    const box = e.target;
    if (!box.matches(".card-pick input")) return;
    const piece = pieceOf(box);
    if (!piece) return;
    box.checked ? selection.add(piece.id) : selection.delete(piece.id);
    box.closest(".card").classList.toggle("picked", box.checked);
    updateBulkbar();
    syncSelectAll();
  });

  grid.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    if (!e.target.classList.contains("card")) return;
    const piece = pieceOf(e.target);
    if (!piece) return;
    e.preventDefault();
    openDetail(piece);
  });
}

function render() {
  const pieces = getVisiblePieces();
  VISIBLE = pieces;

  // Build off-document, then swap in once: a single layout pass instead of
  // one per card.
  const frag = document.createDocumentFragment();
  pieces.forEach((p) => frag.appendChild(makeCard(p)));
  grid.replaceChildren(frag);

  emptyEl.hidden = pieces.length > 0;
  emptyEl.textContent =
    view === "archive" ? "The archive is empty." :
    view === "mass"    ? "Bulk storage is empty - use \u201cBulk upload\u201d to add a collection." :
                         "No sheets found.";

  const noun = plural(pieces.length, "sheet", "sheets");
  const where =
    view === "archive"  ? " in the archive" :
    view === "mass"     ? " in bulk storage" :
    view === "selected" ? " in Selected" : "";
  countEl.textContent = pieces.length === PIECES.length
    ? noun + where
    : `${pieces.length} of ${PIECES.length} sheets${where}`;

  selectAllWrap.hidden = !isAuthed() || pieces.length === 0;
  syncSelectAll();
  updateBulkbar();
}

/* Never rebuild the grid more than once per frame. */
const scheduleRender = rafThrottle(render);

function syncSelectAll() {
  selectAllBox.checked = VISIBLE.length > 0 && VISIBLE.every((p) => selection.has(p.id));
}

selectAllBox.addEventListener("change", () => {
  if (selectAllBox.checked) VISIBLE.forEach((p) => selection.add(p.id));
  else VISIBLE.forEach((p) => selection.delete(p.id));
  render();
});

/* ===================================================================
 *  Re-sorting: bulk actions, both directions, in every view
 * =================================================================== */
function updateBulkbar() {
  const on = isAuthed() && selection.size > 0;
  bulkbar.hidden = !on;
  if (!on) return;
  bulkCount.textContent = plural(selection.size, "sheet", "sheets") + " selected";
  // In the archive, restoring is what you want; elsewhere, archiving.
  bulkRestore.hidden = view !== "archive";
  bulkArchive.hidden = view === "archive";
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
    // Categories only change when the action touched them.
    const touchedCats = !!(body.add_categories || body.remove_categories || body.set_categories);
    await Promise.all([
      loadPieces(true),
      loadStats(),
      touchedCats ? loadCategories() : Promise.resolve(),
    ]);
    if (touchedCats) buildFilters();
    render();
    showToast(successMsg.replace("{n}", plural(data.updated, "sheet", "sheets")));
  } catch (err) {
    console.error(err);
    showToast("Re-sorting failed.");
  }
}

bulkToSel.addEventListener("click", () =>
  bulkUpdate({ storage: "selected" }, "Moved {n} to Selected."));
bulkToMass.addEventListener("click", () =>
  bulkUpdate({ storage: "mass" }, "Moved {n} to Bulk storage."));
bulkRestore.addEventListener("click", () =>
  bulkUpdate({ archived: false }, "Restored {n}."));
bulkArchive.addEventListener("click", () => {
  if (!window.confirm(`Move ${plural(selection.size, "sheet", "sheets")} to the archive?`)) return;
  bulkUpdate({ archived: true }, "Moved {n} to the archive.");
});
bulkCat.addEventListener("change", () => {
  const cat = bulkCat.value;
  bulkCat.value = "";
  if (cat) bulkUpdate({ add_categories: [cat] }, `Added category “${cat}” to {n}.`);
});
bulkCatRem.addEventListener("change", () => {
  const cat = bulkCatRem.value;
  bulkCatRem.value = "";
  if (cat) bulkUpdate({ remove_categories: [cat] }, `Removed category “${cat}” from {n}.`);
});

/* Move a single sheet to the other tier */
async function movePiece(piece, storage) {
  try {
    const res = await fetch(`/api/pieces/${piece.id}/move`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ storage }),
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    await loadPieces();
    loadStats();
    showToast("Moved to " + TIER_LABEL[storage] + ".");
    return true;
  } catch (err) {
    console.error(err);
    showToast("Moving failed.");
    return false;
  }
}

/* ===================================================================
 *  Detail view
 * =================================================================== */
function pill(cls, label, onClick) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "pill " + cls;
  b.textContent = label;
  b.addEventListener("click", onClick);
  return b;
}
function pillLink(cls, label, href, download) {
  const a = document.createElement("a");
  a.className = "pill " + cls;
  a.href = href;
  a.textContent = label;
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
  metaRow("Storage", TIER_LABEL[piece.storage] || piece.storage);
  metaRow("Composer", piece.composer);
  metaRow("Arranger", piece.arranger);
  metaRow("Difficulty", difficultyText(piece.difficulty));
  metaRow("File", owned ? (piece.pdfName || "PDF") + " · " + formatBytes(piece.pdfSize) : "");
  metaRow("Notes", piece.notes);

  detailActions.innerHTML = "";
  if (owned && isAuthed()) {
    detailActions.appendChild(pill("play-pill", "Piano mode",
      () => { closeDetail(); openPiano(piece); }));
    detailActions.appendChild(pill("ghost-pill", "Preview",
      () => { closeDetail(); openViewer(piece); }));
    detailActions.appendChild(pillLink("ghost-pill", "Download", piece.pdf + "?dl=1", true));
  } else if (owned && !isAuthed()) {
    const note = document.createElement("p");
    note.className = "detail-lock";
    note.textContent = "Please sign in to view and download the sheet.";
    detailActions.appendChild(note);
    detailActions.appendChild(pill("play-pill", "Sign in",
      () => { closeDetail(); window.openAuth && window.openAuth(); }));
  }
  if (piece.youtube) {
    detailActions.appendChild(pillLink("yt-pill", "YouTube", piece.youtube));
  }
  if (piece.source) {
    detailActions.appendChild(pillLink("ghost-pill", "Original sheet", piece.source));
  }

  detailTools.innerHTML = "";
  if (isAuthed()) {
    if (view === "archive") {
      detailTools.appendChild(pill("ghost-pill", "Restore",
        () => restorePieceClient(piece).then((ok) => { if (ok) closeDetail(); })));
    } else {
      // Moving works in both directions, from any view
      const target = piece.storage === "selected" ? "mass" : "selected";
      detailTools.appendChild(pill("ghost-pill", "Move to " + TIER_LABEL[target],
        () => movePiece(piece, target).then((ok) => { if (ok) closeDetail(); })));
      detailTools.appendChild(pill("ghost-pill", "Edit",
        () => { closeDetail(); openModal(piece); }));
      detailTools.appendChild(pill("danger-pill", "Archive",
        () => archivePieceClient(piece).then((ok) => { if (ok) closeDetail(); })));
    }
  }

  detailModal.hidden = false;
  ScrollLock.lock("detail");
}

function closeDetail() {
  detailModal.hidden = true;
  ScrollLock.unlock("detail");
}
detailClose.addEventListener("click", closeDetail);
detailModal.addEventListener("click", (e) => { if (e.target === detailModal) closeDetail(); });
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !detailModal.hidden) closeDetail();
});

/* ===================================================================
 *  Add / edit / archive / restore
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
    chip.classList.toggle("active", selectedCats.has(cat));
    chip.addEventListener("click", () => {
      selectedCats.has(cat) ? selectedCats.delete(cat) : selectedCats.add(cat);
      chip.classList.toggle("active", selectedCats.has(cat));
    });
    addCatsEl.appendChild(chip);
  });
}

function openModal(piece) {
  editingId = piece ? piece.id : null;
  modalTitleEl.textContent = piece ? "Edit sheet" : "Add sheet";
  addSubmit.textContent = piece ? "Update" : "Save";
  addTitleEl.value = piece ? piece.title : "";
  addSourceEl.value = piece ? piece.source : "";
  addYoutubeEl.value = piece ? piece.youtube : "";
  addComposerEl.value = piece ? piece.composer : "";
  addArrangerEl.value = piece ? piece.arranger : "";
  addDifficultyEl.value = String(piece ? piece.difficulty : 0);
  addTagsEl.value = piece ? piece.tags.join(", ") : "";
  addNotesEl.value = piece ? piece.notes : "";
  addFileEl.value = "";
  setFormStorage(piece ? piece.storage : (view === "mass" ? "mass" : "selected"));
  selectedCats = new Set(piece ? piece.categories : []);
  buildModalCats();
  addPdfCurrent.hidden = !(piece && piece.pdf);
  removePdfChk.checked = false;
  addError.hidden = true;
  addModal.hidden = false;
  ScrollLock.lock("form");
  addTitleEl.focus();
}
function closeModal() {
  addModal.hidden = true;
  ScrollLock.unlock("form");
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
    showModalError("Could not create the category.");
  }
}

async function submitModal(e) {
  e.preventDefault();
  const title = addTitleEl.value.trim();
  if (!title) { showModalError("Please enter a title."); return; }
  const fd = new FormData();
  fd.append("title", title);
  fd.append("source", addSourceEl.value.trim());
  fd.append("youtube", addYoutubeEl.value.trim());
  fd.append("composer", addComposerEl.value.trim());
  fd.append("arranger", addArrangerEl.value.trim());
  fd.append("difficulty", addDifficultyEl.value);
  fd.append("notes", addNotesEl.value.trim());
  fd.append("storage", formStorage);
  fd.append("tags", addTagsEl.value.trim());
  // Always sent, even empty, so "all categories removed" comes through.
  fd.append("categories", Array.from(selectedCats).join(","));
  if (addFileEl.files[0]) fd.append("pdf", addFileEl.files[0]);
  if (editingId && removePdfChk.checked) fd.append("remove_pdf", "1");
  addSubmit.disabled = true;
  try {
    const url = editingId ? `/api/pieces/${editingId}` : "/api/pieces";
    const res = await fetch(url, { method: editingId ? "PUT" : "POST", body: fd });
    if (!res.ok) throw new Error("HTTP " + res.status);
    closeModal();
    await Promise.all([loadCategories(), loadPieces(true), loadStats()]);
    buildFilters();
    render();
  } catch (err) {
    showModalError("Saving failed. Please try again.");
  } finally {
    addSubmit.disabled = false;
  }
}

async function archivePieceClient(piece) {
  if (!window.confirm(`Move “${piece.title}” to the archive?`)) return false;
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

function setupModal() {
  addBtn.addEventListener("click", () => {
    if (!isAuthed()) { window.openAuth && window.openAuth(); return; }
    openModal(null);
  });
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
 *  Bulk upload: many PDFs, in batches, with progress
 * =================================================================== */
const MASS_CHUNK = 10;
let massStorage = "mass";

function setMassStorage(s) {
  massStorage = s === "selected" ? "selected" : "mass";
  massSegBtns.forEach((b) => b.classList.toggle("active", b.dataset.storage === massStorage));
}
massSegBtns.forEach((b) => b.addEventListener("click", () => setMassStorage(b.dataset.storage)));

function openMassModal() {
  massForm.reset();
  massSkip.checked = true;
  setMassStorage("mass");
  massFilesInfo.textContent = "";
  massProgress.hidden = true;
  massReport.hidden = true;
  massReport.innerHTML = "";
  massError.hidden = true;
  massSubmit.disabled = false;
  massModal.hidden = false;
  ScrollLock.lock("bulk-upload");
}
function closeMassModal() {
  massModal.hidden = true;
  ScrollLock.unlock("bulk-upload");
}

massFiles.addEventListener("change", () => {
  const n = massFiles.files.length;
  const bytes = Array.from(massFiles.files).reduce((a, f) => a + f.size, 0);
  massFilesInfo.textContent = n ? `${n} files · ${formatBytes(bytes)}` : "";
});

massForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const files = Array.from(massFiles.files);
  if (!files.length) { massError.textContent = "Please choose some PDFs."; massError.hidden = false; return; }

  massError.hidden = true;
  massReport.hidden = true;
  massReport.innerHTML = "";
  massProgress.hidden = false;
  massSubmit.disabled = true;

  const cats = massCategories.value.trim();
  const totals = { created: 0, skipped: 0, failed: 0 };
  const details = [];

  for (let i = 0; i < files.length; i += MASS_CHUNK) {
    const chunk = files.slice(i, i + MASS_CHUNK);
    const fd = new FormData();
    chunk.forEach((f) => fd.append("files", f));
    if (cats) fd.append("categories", cats);
    fd.append("storage", massStorage);
    fd.append("skip_existing", massSkip.checked ? "1" : "0");

    const done = Math.min(i + chunk.length, files.length);
    massProgressText.textContent = `${done} of ${files.length} files…`;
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
        filename: f.name, status: "error", reason: "upload failed",
      }));
    }
  }

  massProgressText.textContent =
    `Done: ${totals.created} new, ${totals.skipped} skipped, ${totals.failed} failed.`;
  renderMassReport(details);
  massSubmit.disabled = false;

  await Promise.all([loadPieces(true), loadStats()]);
  render();
  if (totals.created > 0 && view !== massStorage) setView(massStorage);
  showToast(`Bulk upload: ${totals.created} new, ${totals.skipped} skipped.`);
});

function renderMassReport(details) {
  massReport.innerHTML = "";
  const notCreated = details.filter((r) => r.status !== "created");
  if (!notCreated.length) { massReport.hidden = true; return; }
  const head = document.createElement("p");
  head.className = "field-hint";
  head.textContent = plural(notCreated.length, "file was", "files were") + " not taken over:";
  massReport.appendChild(head);
  notCreated.forEach((r) => {
    const line = document.createElement("div");
    line.className = "mass-report-line " + (r.status === "error" ? "err" : "");
    line.textContent = (r.filename || r.title || "?") + " - " + (r.reason || r.status);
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
 *  Viewer / preview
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
  ScrollLock.lock("viewer");
  viewerOpen = true;
  history.pushState({ viewer: true }, "");
}
function closeViewer(fromPop) {
  if (!viewerOpen) return;
  viewer.hidden = true;
  vFrame.src = "about:blank";
  ScrollLock.unlock("viewer");
  viewerOpen = false;
  if (!fromPop && history.state && history.state.viewer) history.back();
}
vClose.addEventListener("click", () => closeViewer(false));
vPiano.addEventListener("click", () => { if (currentPiece) openPiano(currentPiece); });
window.addEventListener("popstate", () => { if (viewerOpen) closeViewer(true); });
window.addEventListener("keydown", (e) => { if (e.key === "Escape" && viewerOpen) closeViewer(false); });

/* ---------- Search ----------
   Debounced: typing a word used to rebuild every card once per keystroke. */
const applySearch = debounce(() => { query = searchEl.value.trim(); render(); }, 120);
searchEl.addEventListener("input", applySearch);
searchEl.addEventListener("search", () => { query = searchEl.value.trim(); render(); });

/* ===================================================================
 *  Auth state (called by auth.js)
 * =================================================================== */
function applyAuth(user) {
  currentUser = user || null;
  addBtn.hidden = !currentUser;
  massBtn.hidden = !currentUser;
  VIEW_BTNS.archive.hidden = !currentUser;
  if (!currentUser && view === "archive") { setView("selected"); return; }
  if (!currentUser) selection.clear();
  render();
}
window.applyAuth = applyAuth;

/* ===================================================================
 *  Start - load the public data (visible without a login too)
 * =================================================================== */
async function boot() {
  wireGrid();
  setupModal();
  // One round trip instead of three in a row - over the tunnel that is the
  // difference between "instant" and a noticeable wait.
  await Promise.all([loadCategories(), loadPieces(true), loadStats()]);
  buildFilters();
  render();
}
boot();
