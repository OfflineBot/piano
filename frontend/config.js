/* =====================================================================
 *  Frontend-Konfiguration.
 *  Kategorien & Farben kommen jetzt aus der Datenbank (/api/categories)
 *  und werden zur Laufzeit befüllt – hier stehen nur die Fallbacks.
 * ===================================================================== */

const DEFAULT_COLOR = "#6ea8fe"; // Fallback-Farbe für Kategorien ohne eigene Farbe

/* Werden in app.js aus /api/categories befüllt (deshalb "let"): */
let CATEGORIES = [];
let CATEGORY_COLORS = {};
