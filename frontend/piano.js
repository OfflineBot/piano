/* ===================================================================
 *  Piano Mode – Vollbild-Noten fürs Tablet.
 *    • rendert die PDF-Seiten scharf per PDF.js auf ein Canvas
 *    • Tippen/Klick auf die RECHTE Hälfte  -> nächste Seite
 *    • Tippen/Klick auf die LINKE  Hälfte  -> vorherige Seite
 *    • Pfeiltasten / Leertaste funktionieren ebenfalls
 *    • echtes Vollbild (Fullscreen-API), HUD blendet sich aus
 * =================================================================== */

import * as pdfjsLib from "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.7.76/build/pdf.min.mjs";
pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.7.76/build/pdf.worker.min.mjs";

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

let pdfDoc   = null;   // aktuelles PDF-Dokument
let pageNum  = 1;      // aktuelle Seite
let rendering = false; // gerade am Rendern?
let pending  = null;   // gewünschte Seite, falls während Rendern angefragt
let curUrl   = null;   // Quelle des aktuell geladenen PDFs
let open     = false;  // Piano Mode sichtbar?
let hudTimer = null;

/* ---------- Öffnen ---------- */
async function openPiano(piece) {
  if (!piece || !piece.pdf) return;

  overlay.hidden = false;
  open = true;
  document.body.style.overflow = "hidden";
  titleEl.textContent = piece.title;
  requestFullscreen();
  showHud();

  // Nur neu laden, wenn ein anderes PDF gewünscht ist
  if (curUrl !== piece.pdf) {
    loading.hidden = false;
    pdfDoc = null;
    curUrl = piece.pdf;
    try {
      pdfDoc = await pdfjsLib.getDocument(piece.pdf).promise;
    } catch (err) {
      loading.textContent = "PDF konnte nicht geladen werden.";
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

  // Ganze Seite einpassen (Breite UND Höhe sichtbar)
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

/* ---------- Blättern ---------- */
function go(delta) {
  if (!pdfDoc) return;
  const n = pageNum + delta;
  if (n < 1 || n > pdfDoc.numPages) return;
  pageNum = n;
  queueRender(pageNum);
  showHud();
}

/* Tap-Zonen ausgrauen, wenn am Anfang/Ende */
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

/* ---------- Schließen ---------- */
function closePiano() {
  if (!open) return;
  open = false;
  overlay.hidden = true;
  document.body.style.overflow = "hidden"; // Viewer dahinter bleibt offen
  exitFullscreen();
}

/* ---------- Events ---------- */
nextZone.addEventListener("click", () => go(1));
prevZone.addEventListener("click", () => go(-1));
closeBtn.addEventListener("click", (e) => { e.stopPropagation(); closePiano(); });

// Neu rendern bei Größen-/Ausrichtungsänderung (entprellt)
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

// HUD bei Mausbewegung kurz zeigen
overlay.addEventListener("mousemove", () => { if (open) showHud(); });

// Verlässt der Nutzer das System-Vollbild, Piano Mode schließen
document.addEventListener("fullscreenchange", () => {
  if (open && !document.fullscreenElement) closePiano();
});

/* Nach außen verfügbar machen (app.js ruft es auf) */
window.PianoMode = { open: openPiano };
