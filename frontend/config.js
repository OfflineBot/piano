/* =====================================================================
 *  Frontend configuration.
 *  Categories and their colours come from the database (/api/categories)
 *  and are filled in at runtime - only the fallbacks live here.
 * ===================================================================== */

const DEFAULT_COLOR = "#6ea8fe"; // fallback colour for categories without one

/* Filled from /api/categories in app.js (hence "let"): */
let CATEGORIES = [];
let CATEGORY_COLORS = {};
