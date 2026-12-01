/* ==========================================================================
   JARVIS — Food search (pure functions: no page, storage or network, so they can be tested outside the browser).

   "Automatic" search while you type a food or an ingredient name. It looks ONLY at what JARVIS already has, and says where each
   result came from, so you always know whose numbers they are:

     saved     foods you saved (a label you scanned, or numbers you typed)       your numbers
     recent    what you logged lately                                             your numbers
     recipe    your recipes (one serving)                                         your numbers
     typical   the small built-in list of ordinary foods (mealprep-foods.js)      ESTIMATES: typical values, a label always wins

   There is no food database and no lookup on the internet: a food that isn't in one of these four places is simply not found, and
   the screen says so and lets you type it. Nothing is guessed to fill a gap.

   Matching: every word you typed has to match the start of a word in the name (or sit inside it, from three letters), in any
   order, so "chick br" finds "Chicken breast". A near miss of one letter ("chiken") is found too, but ranks below a real match.
   ========================================================================== */

(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.JarvisFoodSearch = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const KIND_ORDER = { saved: 0, recent: 1, recipe: 2, typical: 3 };
  const LIMITS = { saved: 6, recent: 4, recipe: 4, typical: 6 };
  const TOTAL = 14;

  function norm(s) { return String(s === undefined || s === null ? "" : s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim(); }
  function words(s) { const n = norm(s); return n ? n.split(" ") : []; }

  // 1 when a single typo apart (one letter changed, added, dropped or two swapped)
  function nearby(a, b) {
    if (a === b) return true;
    const la = a.length, lb = b.length;
    if (Math.abs(la - lb) > 1 || Math.min(la, lb) < 5) return false;
    if (la === lb) {
      let diff = 0, first = -1;
      for (let i = 0; i < la; i++) if (a[i] !== b[i]) { diff++; if (first === -1) first = i; if (diff > 2) return false; }
      if (diff === 1) return true;
      return diff === 2 && a[first] === b[first + 1] && a[first + 1] === b[first];     // two letters swapped
    }
    const s = la < lb ? a : b, l = la < lb ? b : a;
    for (let i = 0; i < l.length; i++) if (l.slice(0, i) + l.slice(i + 1) === s) return true;
    return false;
  }

  // How well one name answers the query: 0 = no match, higher is better.
  function scoreName(qWords, name) {
    const n = norm(name);
    if (!n || !qWords.length) return 0;
    const q = qWords.join(" "), nw = n.split(" ");
    if (n === q) return 100;
    if (n.indexOf(q) === 0) return 85;
    // every typed word starts a word of the name
    const starts = qWords.every(function (t) { return nw.some(function (w) { return w.indexOf(t) === 0; }); });
    if (starts) return 70 - Math.min(10, Math.max(0, nw.length - qWords.length));
    // every typed word is somewhere in the name (three letters or more)
    const inside = qWords.every(function (t) { return n.indexOf(t) !== -1 && (t.length >= 3 || nw.some(function (w) { return w.indexOf(t) === 0; })); });
    if (inside) return 45;
    // a one-letter slip in each word that does not match
    const slip = qWords.every(function (t) { return nw.some(function (w) { return w.indexOf(t) === 0 || nearby(t, w) || (t.length >= 5 && nearby(t, w.slice(0, t.length))); }); });
    if (slip) return 25;
    return 0;
  }

  function kcal(v) { const n = Number(v); return isFinite(n) && n >= 0 ? Math.round(n) : null; }

  // sources: { saved: [{ id, name, serving?, calories?, noNutrition? }], recent: [{ id, name, serving?, calories? }],
  //            recipes: [{ id, name, servings?, calories? (per serving) }], typical: [{ id, names: [..], def, raw?, cooked?, packaged? }] }
  // -> [{ kind, id, name, meta, score, calories, estimated }] best first
  function search(query, sources, opts) {
    const o = opts || {}, qWords = words(query), src = sources || {}, out = [];
    if (!qWords.length) return out;
    const add = function (kind, id, name, meta, score, extra) { if (score > 0) out.push(Object.assign({ kind: kind, id: id, name: name, meta: meta, score: score, estimated: false, calories: null }, extra || {})); };
    (src.saved || []).forEach(function (f) {
      if (!f || !f.name) return;
      const cal = f.noNutrition ? null : kcal(f.calories);
      add("saved", f.id, f.name, "Saved" + (cal !== null ? " · " + cal + " cal" : " · no nutrition entered") + (f.serving ? " per " + f.serving : ""), scoreName(qWords, f.name) ? scoreName(qWords, f.name) + (f.favorite ? 3 : 0) : 0, { calories: cal });
    });
    (src.recent || []).forEach(function (f) {
      if (!f || !f.name) return;
      const cal = kcal(f.calories);
      add("recent", f.id, f.name, "Recent" + (cal !== null ? " · " + cal + " cal" : "") + (f.serving ? " · " + f.serving : ""), scoreName(qWords, f.name), { calories: cal });
    });
    (src.recipes || []).forEach(function (r) {
      if (!r || !r.name) return;
      const cal = kcal(r.calories);
      add("recipe", r.id, r.name, "Recipe" + (cal !== null && cal > 0 ? " · " + cal + " cal per serving" : "") + (r.servings ? " · " + r.servings + " serving" + (r.servings === 1 ? "" : "s") : ""), scoreName(qWords, r.name));
    });
    (src.typical || []).forEach(function (t) {
      if (!t || !t.names || !t.names.length) return;
      let best = 0, bestName = t.names[0];
      t.names.forEach(function (n) { const sc = scoreName(qWords, n); if (sc > best) { best = sc; bestName = n; } });
      const per = t[t.def] || t.raw || t.cooked || t.packaged;
      add("typical", t.id, t.names[0], "Typical value · estimated" + (per ? " · " + Math.round(per[0]) + " cal per 100 g" + (t.def === "raw" || t.def === "cooked" ? " " + t.def : "") : ""), best - 2, { estimated: true, calories: per ? Math.round(per[0]) : null, matched: bestName });
    });
    // your own food beats a typical one with the same name
    const mine = {};
    out.forEach(function (r) { if (r.kind !== "typical") mine[norm(r.name)] = true; });
    let list = out.filter(function (r) { return r.kind !== "typical" || !mine[norm(r.name)]; });
    // the same name saved twice and recent: one row (saved first)
    const seen = {};
    list.sort(function (a, b) { return b.score - a.score || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0); });
    list = list.filter(function (r) { const key = r.kind === "typical" ? "t:" + r.id : norm(r.name) + "|" + (r.kind === "recipe" ? "r" : "f"); if (seen[key]) return false; seen[key] = true; return true; });
    // a limit for each kind, then overall
    const count = {};
    const lim = Object.assign({}, LIMITS, o.limits || {});
    list = list.filter(function (r) { count[r.kind] = (count[r.kind] || 0) + 1; return count[r.kind] <= lim[r.kind]; });
    return list.slice(0, o.total || TOTAL);
  }

  return { search: search, scoreName: scoreName, norm: norm, nearby: nearby, KIND_ORDER: KIND_ORDER };
});
