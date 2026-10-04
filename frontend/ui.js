/* ===================================================================
 *  Shared UI helpers. Loaded before app.js, auth.js and piano.js.
 *
 *  Scroll lock
 *  -----------
 *  Several overlays can be open at once (detail -> preview -> piano mode),
 *  so no single one of them may decide whether the page scrolls again.
 *  Each overlay registers its own lock by name and releases it on close;
 *  the page only scrolls again once the last lock is gone.
 *
 *  Before this, piano mode re-locked the body on close (assuming the
 *  preview was still open behind it), which left the page unscrollable
 *  whenever piano mode had been opened straight from a card.
 * =================================================================== */

(function () {
  const locks = new Set();

  function apply() {
    document.body.classList.toggle("no-scroll", locks.size > 0);
  }

  window.ScrollLock = {
    lock(name) { locks.add(name); apply(); },
    unlock(name) { locks.delete(name); apply(); },
    // Escape hatch: release everything (used when the page state is reset)
    reset() { locks.clear(); apply(); },
    get active() { return Array.from(locks); },
  };
})();

/* Run fn at most once per animation frame - used for anything that would
   otherwise rebuild the grid several times within a single frame. */
function rafThrottle(fn) {
  let queued = false;
  let lastArgs = null;
  return function throttled(...args) {
    lastArgs = args;
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      fn.apply(this, lastArgs);
    });
  };
}

/* Delay fn until the user has stopped calling it for `ms`. */
function debounce(fn, ms) {
  let t = null;
  return function debounced(...args) {
    clearTimeout(t);
    t = setTimeout(() => fn.apply(this, args), ms);
  };
}
