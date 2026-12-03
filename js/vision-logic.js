/* ==========================================================================
   JARVIS — Vision Board: the rules (pure functions; no page, storage or network, so they can be tested outside the browser).

   What is stored (each its own key, all backed up so the board is the same on every device you sign in on, except the screen
   preference):
     jarvisVisionBoard      one record  { statement, targetDate, seeded, primaryId, updatedAt }   (newest copy wins)
     jarvisVisionImages     a list      { id, name, caption, builtin?, w, h, order, addedAt, updatedAt, deletedAt? }
                                        (matched by id; a removed image stays as a marker for 30 days so the removal reaches the other device)
     jarvisVisionImageData  a map       { [imageId]: { data: "data:image/jpeg;base64,...", updatedAt } }   (kept apart from the list so
                                        changing a caption never uploads the pictures again; a removed image's data is emptied)
     jarvisVisionUi         this device only: whether the board is folded

   The first time the board is opened, your attached five-year vision board is added to the list as the built-in first image
   (a file shipped with the app, so it costs no storage). It can be replaced or removed like any other; once seeded it is never
   added back. Nothing here writes a vision statement or a target date for you: they stay empty until you write them.
   ========================================================================== */

(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./goals-logic.js"));
  else root.JarvisVisionLogic = factory(root.JarvisGoalsLogic || null);
})(typeof self !== "undefined" ? self : this, function (GL) {
  "use strict";

  const KEYS = { board: "jarvisVisionBoard", images: "jarvisVisionImages", data: "jarvisVisionImageData", ui: "jarvisVisionUi" };
  const BUILTIN = { id: "vb_builtin", builtin: "vision/gratiel-vision-board.jpg", thumb: "vision/gratiel-vision-board-thumb.jpg", name: "Gratiel five-year vision", w: 1122, h: 1402 };
  const STATEMENT_MAX = 800, CAPTION_MAX = 120, NAME_MAX = 80;
  const MAX_IMAGES = 10;                 // pictures on the board, the built-in one included
  const MAX_UPLOADED = 9;
  const MAX_EDGE = 1600;                 // longest side kept when a picture is added
  const MAX_DATA_CHARS = 480000;         // one stored picture (about 350 KB of image): a phone's storage is shared with everything else
  const TOMBSTONE_DAYS = 30;

  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function oneLine(v, max) { return String(v === undefined || v === null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max); }
  function text(v, max) { return String(v === undefined || v === null ? "" : v).replace(/\r/g, "").trim().slice(0, max); }
  function isDate(d) {
    if (typeof d !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
    const p = d.split("-").map(Number), t = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    return t.getUTCFullYear() === p[0] && t.getUTCMonth() === p[1] - 1 && t.getUTCDate() === p[2];     // 2031-02-31 is not a date
  }
  function dayNo(d) { return Math.round(Date.parse(d + "T12:00:00Z") / 86400000); }
  function num(v) { return typeof v === "number" && isFinite(v) ? v : 0; }

  /* ---------------- the board record ---------------- */

  function readBoard(raw) {
    const b = isObj(raw) ? raw : {};
    return {
      statement: text(b.statement, STATEMENT_MAX), targetDate: isDate(b.targetDate) ? b.targetDate : "", seeded: !!b.seeded,
      primaryId: typeof b.primaryId === "string" ? b.primaryId : "", updatedAt: num(b.updatedAt)
    };
  }
  function setStatement(board, statement, targetDate, now) {
    const s = text(statement, STATEMENT_MAX + 1);
    if (s.length > STATEMENT_MAX) return { ok: false, error: "Keep the vision to " + STATEMENT_MAX + " characters or fewer." };
    const t = targetDate === undefined || targetDate === null || targetDate === "" ? "" : targetDate;
    if (t && !isDate(t)) return { ok: false, error: "Pick a valid target date." };
    return { ok: true, board: Object.assign({}, readBoard(board), { statement: s, targetDate: t, updatedAt: now }) };
  }
  function setPrimary(board, id, now) { return Object.assign({}, readBoard(board), { primaryId: id || "", updatedAt: now }); }

  /* ---------------- the pictures ---------------- */

  function live(list) { return (Array.isArray(list) ? list : []).filter(function (r) { return isObj(r) && typeof r.id === "string" && r.id && !r.deletedAt; }); }
  function readImages(raw) {
    return live(raw).map(function (r) {
      return { id: r.id, name: oneLine(r.name, NAME_MAX), caption: oneLine(r.caption, CAPTION_MAX), builtin: typeof r.builtin === "string" ? r.builtin : "", w: num(r.w), h: num(r.h),
        order: num(r.order), addedAt: num(r.addedAt), updatedAt: num(r.updatedAt) };
    }).sort(function (a, b) { return a.order - b.order || a.addedAt - b.addedAt; });
  }
  function nextOrder(list) { return (Array.isArray(list) ? list : []).reduce(function (m, r) { return Math.max(m, num(r && r.order)); }, 0) + 1; }

  // First open: the attached vision board becomes the first picture. -> { board, images, seeded }
  function seed(board, images) {
    const b = readBoard(board), list = Array.isArray(images) ? images : [];
    if (b.seeded) return { board: b, images: list, seeded: false };
    const has = list.some(function (r) { return isObj(r) && r.id === BUILTIN.id; });
    // Time stamp 0 on purpose: when another device already has a real board (a statement, a removed or replaced picture), that copy has a
    // stamp above 0 and wins the merge. A first-run default must never outrank something you did.
    const next = has ? list : [{ id: BUILTIN.id, name: BUILTIN.name, builtin: BUILTIN.builtin, w: BUILTIN.w, h: BUILTIN.h, order: 0, caption: "", addedAt: 0, updatedAt: 0 }].concat(list);
    return { board: Object.assign({}, b, { seeded: true, primaryId: b.primaryId || BUILTIN.id }), images: next, seeded: true };
  }
  function canAdd(images) {
    const l = live(images), up = l.filter(function (r) { return !r.builtin; }).length;
    if (l.length >= MAX_IMAGES || up >= MAX_UPLOADED) return { ok: false, error: "The board holds " + MAX_IMAGES + " pictures. Remove one to add another." };
    return { ok: true };
  }
  // rec: { id, name, w, h }. The picture's data is stored separately (see addData).
  function addImage(images, rec, now) {
    const list = Array.isArray(images) ? images : [], c = canAdd(list);
    if (!c.ok) return { ok: false, images: list, error: c.error };
    const r = { id: rec.id, name: oneLine(rec.name, NAME_MAX) || "Picture", caption: "", builtin: "", w: num(rec.w), h: num(rec.h), order: nextOrder(list), addedAt: now, updatedAt: now };
    return { ok: true, images: list.concat([r]), image: r };
  }
  function setCaption(images, id, caption, now) {
    return (Array.isArray(images) ? images : []).map(function (r) { return isObj(r) && r.id === id ? Object.assign({}, r, { caption: oneLine(caption, CAPTION_MAX), updatedAt: now }) : r; });
  }
  function removeImage(images, id, now) {
    return (Array.isArray(images) ? images : []).map(function (r) { return isObj(r) && r.id === id ? Object.assign({}, r, { deletedAt: now, updatedAt: now }) : r; });
  }
  function restoreImage(images, id, now) {
    return (Array.isArray(images) ? images : []).map(function (r) {
      if (!isObj(r) || r.id !== id) return r;
      const c = Object.assign({}, r, { updatedAt: now }); delete c.deletedAt; return c;
    });
  }
  // Replacing keeps the place, the caption and the id: only the picture (and its size) changes.
  function replaceImage(images, id, rec, now) {
    return (Array.isArray(images) ? images : []).map(function (r) {
      return isObj(r) && r.id === id ? Object.assign({}, r, { name: oneLine(rec.name, NAME_MAX) || r.name, builtin: "", w: num(rec.w), h: num(rec.h), updatedAt: now }) : r;
    });
  }
  function move(images, id, delta, now) {
    const l = readImages(images), i = l.findIndex(function (r) { return r.id === id; }), j = i + delta;
    if (i === -1 || j < 0 || j >= l.length) return images;
    const a = l[i], b = l[j], oa = a.order, ob = b.order === oa ? oa + (delta > 0 ? 1 : -1) : b.order;
    return (Array.isArray(images) ? images : []).map(function (r) {
      if (!isObj(r)) return r;
      if (r.id === a.id) return Object.assign({}, r, { order: ob, updatedAt: now });
      if (r.id === b.id) return Object.assign({}, r, { order: oa, updatedAt: now });
      return r;
    });
  }
  // The picture shown first and on Home: the chosen one if it still exists, else the first.
  function primary(board, images) {
    const l = readImages(images), p = readBoard(board).primaryId;
    return l.filter(function (r) { return r.id === p; })[0] || l[0] || null;
  }

  /* ---------------- picture data ---------------- */

  function addData(data, id, dataUrl, now) {
    const d = isObj(data) ? data : {};
    const out = Object.assign({}, d); out[id] = { data: dataUrl, updatedAt: now };
    return out;
  }
  // A removed picture's data is emptied (not deleted), so the emptiness itself reaches the other device and frees its space too.
  function clearData(data, id, now) {
    const d = isObj(data) ? data : {};
    if (!(id in d)) return d;
    const out = Object.assign({}, d); out[id] = { data: "", updatedAt: now };
    return out;
  }
  function dataFor(data, id) { const r = isObj(data) ? data[id] : null; return isObj(r) && typeof r.data === "string" && r.data.indexOf("data:image/") === 0 ? r.data : ""; }
  // Markers older than 30 days go; so does the empty data entry of a picture that no longer has a record.
  function purge(images, data, now) {
    const cutoff = now - TOMBSTONE_DAYS * 86400000;
    const list = (Array.isArray(images) ? images : []).filter(function (r) { return !(isObj(r) && r.deletedAt && r.deletedAt < cutoff); });
    const ids = {}; list.forEach(function (r) { if (isObj(r)) ids[r.id] = true; });
    const d = isObj(data) ? data : {}, out = {};
    Object.keys(d).forEach(function (k) { if (ids[k] || (isObj(d[k]) && d[k].data)) out[k] = d[k]; });
    return { images: list, data: out };
  }
  // The size a picture is shrunk to (never enlarged): the longest side at most MAX_EDGE.
  function fitSize(w, h, maxEdge) {
    const m = maxEdge || MAX_EDGE, big = Math.max(w, h);
    if (!(w > 0 && h > 0)) return { w: 0, h: 0 };
    if (big <= m) return { w: Math.round(w), h: Math.round(h) };
    const k = m / big;
    return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
  }
  // The qualities and edges tried, best first, until the picture fits MAX_DATA_CHARS.
  const ATTEMPTS = [[1, 0.84], [1, 0.74], [0.85, 0.72], [0.7, 0.68], [0.55, 0.62], [0.42, 0.58]];

  /* ---------------- the countdown and the long-term goals ---------------- */

  // -> { label, tone: "ok"|"past"|"none", days }.  "5 years, 2 months left", "Target date reached", ""
  function countdown(targetDate, today) {
    if (!isDate(targetDate) || !isDate(today)) return { label: "", tone: "none", days: null };
    const days = dayNo(targetDate) - dayNo(today);
    if (days < 0) return { label: "Target date has passed", tone: "past", days: days };
    if (days === 0) return { label: "Target date is today", tone: "ok", days: 0 };
    const a = today.split("-").map(Number), b = targetDate.split("-").map(Number);
    let months = (b[0] - a[0]) * 12 + (b[1] - a[1]) - (b[2] < a[2] ? 1 : 0);
    const years = Math.floor(months / 12); months = months % 12;
    const parts = [];
    if (years) parts.push(years + (years === 1 ? " year" : " years"));
    if (months) parts.push(months + (months === 1 ? " month" : " months"));
    if (!parts.length) parts.push(days + (days === 1 ? " day" : " days"));
    return { label: parts.join(", ") + " left", tone: "ok", days: days };
  }
  // Goals that are still open and long-term: marked long-term when they were made with the SMART flow, or due a year or more away.
  function longTermGoals(goals, today, limit) {
    const out = (Array.isArray(goals) ? goals : []).filter(function (g) {
      if (!isObj(g) || typeof g.id !== "string" || g.completed) return false;
      if (g.longTerm || (isObj(g.smart) && g.horizon !== "short")) return true;
      return isDate(g.targetDate) && isDate(today) && dayNo(g.targetDate) - dayNo(today) >= 365;
    }).map(function (g) {
      const p = GL && GL.progress ? GL.progress(g, []) : null;
      return { id: g.id, name: oneLine(g.name, 80), due: isDate(g.targetDate) ? g.targetDate : "", pct: p && typeof p.pct === "number" && isFinite(p.pct) ? Math.max(0, Math.min(100, Math.round(p.pct))) : null, ai: !!(g.ai) };
    });
    out.sort(function (a, b) { return (a.due || "9999") < (b.due || "9999") ? -1 : (a.due || "9999") > (b.due || "9999") ? 1 : 0; });
    return typeof limit === "number" ? out.slice(0, limit) : out;
  }

  return {
    KEYS: KEYS, BUILTIN: BUILTIN, STATEMENT_MAX: STATEMENT_MAX, CAPTION_MAX: CAPTION_MAX, MAX_IMAGES: MAX_IMAGES, MAX_UPLOADED: MAX_UPLOADED, MAX_EDGE: MAX_EDGE, MAX_DATA_CHARS: MAX_DATA_CHARS,
    TOMBSTONE_DAYS: TOMBSTONE_DAYS, ATTEMPTS: ATTEMPTS, isDate: isDate,
    readBoard: readBoard, setStatement: setStatement, setPrimary: setPrimary,
    readImages: readImages, seed: seed, canAdd: canAdd, addImage: addImage, setCaption: setCaption, removeImage: removeImage, restoreImage: restoreImage, replaceImage: replaceImage, move: move, primary: primary,
    addData: addData, clearData: clearData, dataFor: dataFor, purge: purge, fitSize: fitSize, countdown: countdown, longTermGoals: longTermGoals
  };
});
