/* ===================================================================
 *  Piano mode - full-screen sheets for the tablet.
 *    - renders the PDF pages crisply onto a canvas via PDF.js
 *    - tap/click on the RIGHT half -> next page
 *    - tap/click on the LEFT  half -> previous page
 *    - arrow keys / space bar work as well
 *    - real full screen (Fullscreen API), the HUD fades out
 * =================================================================== */

/* PDF.js is ~340 KB and used to be a static import, so every single page
   load fetched it from the CDN - even for visitors who never open a sheet.
   It is now pulled in the first time piano mode actually opens. */
const PDFJS_BASE = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.7.76/build/";
let pdfjsLib = null;
let pdfjsLoading = null;

function loadPdfjs() {
  if (pdfjsLib) return Promise.resolve(pdfjsLib);
  if (!pdfjsLoading) {
    pdfjsLoading = import(PDFJS_BASE + "pdf.min.mjs").then((mod) => {
      mod.GlobalWorkerOptions.workerSrc = PDFJS_BASE + "pdf.worker.min.mjs";
      pdfjsLib = mod;
      return mod;
    }).catch((err) => {
      pdfjsLoading = null; // allow a retry on the next open
      throw err;
    });
  }
  return pdfjsLoading;
}

const overlay  = document.getElementById("piano");
const canvas   = document.getElementById("piano-canvas");
const ctx      = canvas.getContext("2d");
const titleEl  = document.getElementById("piano-title");
const pageEl   = document.getElementById("piano-page");
const closeBtn = document.getElementById("piano-close");
const prevZone = document.getElementById("piano-prev");
const nextZone = document.getElementById("piano-next");
const hud      = document.getElementById("piano-hud");
const loading  = document.getElementById("piano-loading");

let pdfDoc   = null;   // the current PDF document
let pageNum  = 1;      // the current page
let rendering = false; // currently rendering?
let pending  = null;   // page requested while a render was running
let curUrl   = null;   // source of the PDF currently loaded
let open     = false;  // is piano mode visible?
let hudTimer = null;

/* ---------- Opening ---------- */
async function openPiano(piece) {
  if (!piece || !piece.pdf) return;

  overlay.hidden = false;
  open = true;
  ScrollLock.lock("piano");
  titleEl.textContent = piece.title;
  requestFullscreen();
  showHud();

  // Only reload when a different PDF is requested
  if (curUrl !== piece.pdf) {
    loading.hidden = false;
    pdfDoc = null;
    curUrl = piece.pdf;
    try {
      const lib = await loadPdfjs();
      if (!open) return;            // closed again while the library loaded
      pdfDoc = await lib.getDocument(piece.pdf).promise;
    } catch (err) {
      loading.textContent = "Could not load the PDF.";
      console.error("Piano Mode:", err);
      return;
    }
    loading.hidden = true;
  }
  pageNum = 1;
  queueRender(pageNum);
}

/* ---------- Rendern (mit einfacher Warteschlange) ---------- */
function queueRender(n) {
  if (rendering) { pending = n; return; }
  renderPage(n);
}

async function renderPage(n) {
  if (!pdfDoc) return;
  rendering = true;

  const page = await pdfDoc.getPage(n);
  const dpr  = window.devicePixelRatio || 1;
  const vw   = window.innerWidth;
  const vh   = window.innerHeight;

  // Fit the whole page (both width AND height visible)
  const base  = page.getViewport({ scale: 1 });
  const scale = Math.min(vw / base.width, vh / base.height);
  const vp    = page.getViewport({ scale: scale * dpr });

  canvas.width  = Math.floor(vp.width);
  canvas.height = Math.floor(vp.height);
  canvas.style.width  = Math.floor(vp.width  / dpr) + "px";
  canvas.style.height = Math.floor(vp.height / dpr) + "px";

  await page.render({ canvasContext: ctx, viewport: vp }).promise;

  pageEl.textContent = `${n} / ${pdfDoc.numPages}`;
  updateZones();

  rendering = false;
  if (pending !== null && pending !== n) {
    const next = pending; pending = null; renderPage(next);
  } else {
    pending = null;
  }
}

/* ---------- Paging ---------- */
function go(delta) {
  if (!pdfDoc) return;
  const n = pageNum + delta;
  if (n < 1 || n > pdfDoc.numPages) return;
  pageNum = n;
  queueRender(pageNum);
  showHud();
}

/* Grey out the tap zones at the first/last page */
function updateZones() {
  if (!pdfDoc) return;
  prevZone.classList.toggle("disabled", pageNum <= 1);
  nextZone.classList.toggle("disabled", pageNum >= pdfDoc.numPages);
}

/* ---------- HUD ein-/ausblenden ---------- */
function showHud() {
  hud.classList.add("show");
  clearTimeout(hudTimer);
  hudTimer = setTimeout(() => hud.classList.remove("show"), 2500);
}

/* ---------- Vollbild ---------- */
function requestFullscreen() {
  const el = overlay;
  const fn = el.requestFullscreen || el.webkitRequestFullscreen;
  if (fn) { try { fn.call(el); } catch (_) {} }
}
function exitFullscreen() {
  const fn = document.exitFullscreen || document.webkitExitFullscreen;
  if (document.fullscreenElement && fn) { try { fn.call(document); } catch (_) {} }
}

/* ---------- Closing ---------- */
function closePiano() {
  if (!open) return;
  open = false;
  overlay.hidden = true;
  // Only release OUR lock. If the preview is still open behind us it keeps
  // its own lock, so the page stays locked; if piano mode was opened
  // straight from a card, the page becomes scrollable again right here.
  ScrollLock.unlock("piano");
  exitFullscreen();
}

/* ---------- Events ---------- */
nextZone.addEventListener("click", () => go(1));
prevZone.addEventListener("click", () => go(-1));
closeBtn.addEventListener("click", (e) => { e.stopPropagation(); closePiano(); });

// Re-render on resize / orientation change (debounced)
let resizeTimer = null;
window.addEventListener("resize", () => {
  if (!open || !pdfDoc) return;
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => queueRender(pageNum), 120);
});

window.addEventListener("keydown", (e) => {
  if (!open) return;
  if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") { e.preventDefault(); go(1); }
  else if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); go(-1); }
  else if (e.key === "Escape") { e.preventDefault(); closePiano(); }
});

// Briefly show the HUD on mouse movement
overlay.addEventListener("mousemove", () => { if (open) showHud(); });

// When the user leaves system full screen, close piano mode
document.addEventListener("fullscreenchange", () => {
  if (open && !document.fullscreenElement) closePiano();
});

/* Expose it (app.js calls this) */
window.PianoMode = { open: openPiano };
