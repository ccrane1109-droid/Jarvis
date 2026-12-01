/* ==========================================================================
   JARVIS — Food drafts: what you were in the middle of typing, kept so a refresh, a closed sheet or a phone that reloaded the page
   doesn't lose it.

   JarvisFoodDrafts.save(kind, data) · .load(kind) · .clear(kind) · .has(kind)
   kind: "create"        the Add Food > Create form (name, how much, nutrition)
         "recipeImport"  the Recipe tab: the pasted text and the editable recipe built from it (ingredient amounts included)
         "recipeForm"    the Foods > Recipe form (name, servings, ingredients with their quantities, steps)
         "scan"          a scanned label that was read and not yet saved (Review step)

   A draft is kept in one localStorage key, jarvisFoodDrafts, on THIS device only (not synced: it is unfinished work, and two phones
   would only fight over it). It is dropped when it is saved or cleared, and after 30 days. Nothing here changes saved foods or recipes.
   ========================================================================== */

(function () {
  "use strict";

  const KEY = "jarvisFoodDrafts", MAX_AGE_MS = 30 * 24 * 3600 * 1000, KINDS = ["create", "recipeImport", "recipeForm", "scan"], MAX_CHARS = 200000;

  function read() {
    try {
      const raw = window.localStorage.getItem(KEY);
      const v = raw ? JSON.parse(raw) : null;
      return v && typeof v === "object" && !Array.isArray(v) ? v : {};
    } catch (e) { return {}; }
  }
  function write(all) {
    try {
      const text = JSON.stringify(all);
      if (text.length > MAX_CHARS) return false;
      window.localStorage.setItem(KEY, text);
      return true;
    } catch (e) { return false; }
  }

  function load(kind) {
    if (KINDS.indexOf(kind) === -1) return null;
    const all = read(), d = all[kind];
    if (!d || typeof d !== "object" || typeof d.at !== "number" || !d.data) return null;
    if (Date.now() - d.at > MAX_AGE_MS) { delete all[kind]; write(all); return null; }
    return d.data;
  }
  function save(kind, data) {
    if (KINDS.indexOf(kind) === -1 || !data) return false;
    const all = read();
    all[kind] = { at: Date.now(), data: data };
    return write(all);
  }
  function clear(kind) {
    const all = read();
    if (!(kind in all)) return;
    delete all[kind];
    try { if (Object.keys(all).length) write(all); else window.localStorage.removeItem(KEY); } catch (e) { /* storage is blocked: nothing to clear */ }
  }

  window.JarvisFoodDrafts = { save: save, load: load, clear: clear, has: function (k) { return load(k) !== null; } };
})();
