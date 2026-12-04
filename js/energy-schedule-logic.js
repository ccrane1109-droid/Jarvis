/* ==========================================================================
   JARVIS — Energy-based scheduling (pure functions: no page, storage or network, so they can be tested outside the browser).

   Every task can say how much concentration it needs:

     deep       Deep work       high concentration (writing, designing, hard problems, anything creative)
     moderate   Moderate work   medium concentration (meetings prep, routine making, replies that need thought)
     light      Light work      low concentration (admin, errands, tidying, forms)

   A task that says nothing is treated as moderate, and the answer says so. Nothing is guessed from its words.

   schedule() gives the tasks that have no time yet a time, on one day:

     1  They are taken hardest first (deep, then moderate, then light; within a kind, high priority first), and each takes the earliest free stretch
        that is long enough. Moderate work starts only after the first deep session of the day, and light work after the first moderate one (or the
        first deep one): the hard work lands early in your free time and the easy work after it.
     2  Light work is kept for the later part of the day (from the middle of your planner hours) when there is room, because that is when the
        easy work belongs; if there is no room later it takes the earliest stretch that fits and says so.
     3  Nothing is put on top of what you already have (events, time blocks, tasks with a time, planned habits), inside your protected times
        (sleep, meals, family...) or outside your planner hours. Every commitment gets a break around it, and every task placed gets a break after it.
     4  A task is never moved to another day, and a locked task is never given a time (the caller leaves it out).

   It only proposes: the caller shows the result and applies it (and can undo it). Nothing here changes what it is given.
   ========================================================================== */

(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.JarvisEnergySchedule = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const ENERGY = [
    { id: "deep", label: "Deep work", hint: "High concentration", short: "Deep", minutes: 60 },
    { id: "moderate", label: "Moderate work", hint: "Medium concentration", short: "Moderate", minutes: 45 },
    { id: "light", label: "Light work", hint: "Low concentration", short: "Light", minutes: 30 }
  ];
  const STEP = 15, MIN_TASK = 15, MAX_TASK = 240, DEFAULT_BREAK = 10, MAX_BREAK = 60, LIGHT_FROM = 0.5;

  function isEnergy(v) { return v === "deep" || v === "moderate" || v === "light"; }
  function info(v) { return ENERGY.filter(function (e) { return e.id === v; })[0] || null; }
  function label(v) { const e = info(v); return e ? e.label : ""; }
  function hint(v) { const e = info(v); return e ? e.hint : ""; }
  // Deep first, then moderate, then light. A task with no energy sorts as moderate.
  function rank(v) { return v === "deep" ? 0 : v === "light" ? 2 : 1; }
  function energyOf(task) { return task && isEnergy(task.energy) ? task.energy : ""; }
  function defaultMinutes(v) { const e = info(v) || info("moderate"); return e.minutes; }
  function ceilStep(m) { return Math.ceil(m / STEP) * STEP; }
  function clampBreak(v) { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 0 ? Math.min(MAX_BREAK, n) : DEFAULT_BREAK; }
  function isTime(t) { return typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t); }
  function mins(t) { return Number(t.slice(0, 2)) * 60 + Number(t.slice(3)); }
  function timeOf(m) { const x = Math.max(0, Math.min(1439, m)); return String(Math.floor(x / 60)).padStart(2, "0") + ":" + String(x % 60).padStart(2, "0"); }
  function clock(m) { const h = Math.floor(m / 60) % 24, mm = m % 60, ap = h < 12 ? "AM" : "PM", h12 = h % 12 === 0 ? 12 : h % 12; return h12 + ":" + String(mm).padStart(2, "0") + " " + ap; }
  function prioRank(p) { p = String(p || "").toLowerCase(); return p === "high" ? 3 : p === "low" ? 1 : 2; }

  function mergeIntervals(list) {
    const s = list.filter(function (iv) { return iv && iv[1] > iv[0]; }).sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }), out = [];
    s.forEach(function (iv) { const last = out[out.length - 1]; if (last && iv[0] <= last[1]) last[1] = Math.max(last[1], iv[1]); else out.push([iv[0], iv[1]]); });
    return out;
  }

  /* ---------------- what is already taken ---------------- */

  // The stretches of one day taken by the schedule's items: events with a length, time blocks, tasks with a time and planned habits (drawn as at least 30
  // minutes), in minutes from midnight. Done and skipped things no longer take time. items are the schedule items the Calendar and the planner share.
  function busyFromItems(items, date) {
    const out = [];
    (Array.isArray(items) ? items : []).forEach(function (it) {
      if (!it || it.allDay || it.completed || it.skipped || typeof it.startMin !== "number") return;
      if (!(it.date <= date && (it.endDate || it.date) >= date)) return;
      let s, e;
      if (it.source === "task" || it.source === "habit") { s = it.startMin; e = it.endMin > s ? it.endMin : s + 30; }
      else if (it.source === "event" && !it.point) { s = it.date < date ? 0 : it.startMin; e = (it.endDate || it.date) > date ? 1440 : it.endMin; }
      else if (it.source === "plan") { s = it.startMin; e = it.endMin; }
      else return;
      if (e > s) out.push([s, e]);
    });
    return out;
  }
  // The protected times (sleep, meals, family...) that fall on a date. One that runs past midnight counts on both days. weekday: 0 = Sunday.
  function protectedOn(list, weekday) {
    const out = [];
    (Array.isArray(list) ? list : []).forEach(function (p) {
      if (!p || !isTime(p.start) || !isTime(p.end)) return;
      const days = Array.isArray(p.days) && p.days.length ? p.days : [0, 1, 2, 3, 4, 5, 6], s = mins(p.start), e = mins(p.end), prev = (weekday + 6) % 7;
      if (e > s) { if (days.indexOf(weekday) !== -1) out.push([s, e]); }
      else if (e < s) {                                   // runs past midnight: the evening part is on its own day, the morning part is on the next
        if (days.indexOf(weekday) !== -1) out.push([s, 1440]);
        if (days.indexOf(prev) !== -1) out.push([0, e]);
      }
    });
    return out;
  }

  /* ---------------- free time ---------------- */

  // The free stretches of a day in whole quarter hours: the planner hours, less everything taken (each commitment with a break on both sides). o:
  //   { window: { start, end }, busy: [[s, e]], protected: [[s, e]], breakMin, from (earliest start, e.g. now) }
  function freeSlots(o) {
    const win = o.window || { start: 360, end: 1320 }, br = clampBreak(o.breakMin);
    const taken = (o.busy || []).map(function (iv) { return [Math.max(0, iv[0] - br), Math.min(1440, iv[1] + br)]; }).concat((o.protected || []).map(function (iv) { return [iv[0], iv[1]]; }));
    const merged = mergeIntervals(taken), out = [];
    let cursor = Math.max(win.start, typeof o.from === "number" ? o.from : win.start);
    merged.concat([[win.end, win.end]]).forEach(function (iv) {
      const gapStart = ceilStep(cursor), gapEnd = Math.min(iv[0], win.end);
      if (gapEnd - gapStart >= STEP) out.push({ start: gapStart, end: gapEnd });
      cursor = Math.max(cursor, iv[1]);
    });
    return out;
  }

  /* ---------------- placing the tasks ---------------- */

  function describe(energy, assumedEnergy, early, why) {
    const first = energy === "deep" ? "Deep work goes first, in the earliest free stretch that is long enough." : energy === "light" ? "Light work goes later in the day, after the harder tasks." : "Moderate work follows the deep work.";
    return (assumedEnergy ? "No energy set, so it is treated as moderate work. " : "") + first + (early ? " " + early : "") + (why ? " " + why : "");
  }

  // o: { date, tasks: [{ id, text, energy, priority, minutes, order }], window, busy, protected, breakMin, now (minutes from midnight; today only) }
  // -> { placements: [{ id, start, end, time, energy, assumedEnergy, minutes, assumedMinutes, why }], unplaced: [{ id, reason }] }
  function schedule(o) {
    const win = o.window && o.window.end > o.window.start ? o.window : { start: 360, end: 1320 }, br = clampBreak(o.breakMin);
    const list = (Array.isArray(o.tasks) ? o.tasks : []).filter(function (t) { return t && typeof t.id === "string" && t.id && !t.locked && !(t.time && isTime(t.time)); });
    list.sort(function (a, b) {
      return rank(energyOf(a)) - rank(energyOf(b)) || prioRank(b.priority) - prioRank(a.priority) || (a.order || 0) - (b.order || 0) || (String(a.text || "") < String(b.text || "") ? -1 : 1);
    });
    const slots = freeSlots({ window: win, busy: o.busy, protected: o.protected, breakMin: br, from: typeof o.now === "number" ? o.now : undefined });
    const placements = [], unplaced = [];
    const lightFloor = ceilStep(win.start + Math.round((win.end - win.start) * LIGHT_FROM));
    const firstEnd = { deep: -1, moderate: -1, light: -1 };      // where the earliest session of each kind ends (with its break): what the next kind waits for
    function take(start, end) {            // the placed task and the break after it are no longer free
      const until = Math.min(win.end, end + br), next = [];
      slots.forEach(function (s) {
        if (until <= s.start || start >= s.end) { next.push(s); return; }
        if (start - s.start >= STEP) next.push({ start: s.start, end: start });
        const rest = ceilStep(until);
        if (s.end - rest >= STEP) next.push({ start: rest, end: s.end });
      });
      slots.length = 0; next.forEach(function (s) { slots.push(s); });
    }
    function fit(from, need) {
      for (let i = 0; i < slots.length; i++) { const s = slots[i], start = Math.max(s.start, ceilStep(from)); if (s.end - start >= need) return start; }
      return -1;
    }
    list.forEach(function (t) {
      const energy = energyOf(t), assumedEnergy = !energy, kind = energy || "moderate";
      const est = Math.round(Number(t.minutes));
      const assumedMinutes = !(est > 0), need = Math.min(MAX_TASK, Math.max(MIN_TASK, ceilStep(assumedMinutes ? defaultMinutes(kind) : est)));
      const behind = kind === "deep" ? -1 : kind === "moderate" ? firstEnd.deep : (firstEnd.moderate !== -1 ? firstEnd.moderate : firstEnd.deep);
      const floor = Math.max(win.start, behind === -1 ? win.start : behind, kind === "light" ? lightFloor : win.start);
      let start = fit(floor, need), early = "";
      if (start === -1 && floor > win.start) { start = fit(win.start, need); if (start !== -1) early = kind === "light" ? "Nothing later in the day was free, so it takes the earliest stretch that fits." : "No later stretch was free, so it takes the earliest one that fits."; }
      if (start === -1) { unplaced.push({ id: t.id, reason: "No free stretch of " + (need >= 60 ? (need / 60) + " h" : need + " min") + " is left in your planner hours that day." }); return; }
      take(start, start + need);
      if (!early && (firstEnd[kind] === -1 || start + need + br < firstEnd[kind])) firstEnd[kind] = start + need + br;
      placements.push({ id: t.id, start: start, end: start + need, time: timeOf(start), energy: kind, assumedEnergy: assumedEnergy, minutes: need, assumedMinutes: assumedMinutes,
        why: describe(kind, assumedEnergy, early, clock(start) + " to " + clock(start + need) + (assumedMinutes ? " (no estimate, so " + need + " minutes is assumed)" : "") + ".") });
    });
    return { placements: placements, unplaced: unplaced };
  }

  return {
    ENERGY: ENERGY, STEP: STEP, DEFAULT_BREAK: DEFAULT_BREAK, MAX_BREAK: MAX_BREAK,
    isEnergy: isEnergy, info: info, label: label, hint: hint, rank: rank, energyOf: energyOf, defaultMinutes: defaultMinutes, clampBreak: clampBreak,
    busyFromItems: busyFromItems, protectedOn: protectedOn, freeSlots: freeSlots, schedule: schedule, clock: clock, timeOf: timeOf
  };
});
