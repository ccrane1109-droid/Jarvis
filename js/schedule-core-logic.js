/* ==========================================================================
   JARVIS — Schedule core: the rules every schedule view shares (pure functions, no page access, so they can be tested outside the browser).

   The Calendar, the Day planner (Habits > Plan) and the Home Upcoming Schedule used to work out "what is on a day" on their own, and
   they disagreed. They now all read one list of items from schedule-service.js, and these are the rules that list is built with:

     markConflicts(items)            which things overlap which, for every kind of item (events, time blocks, tasks, habits)
     findPairs(items)                the overlapping pairs themselves
     counts(items, date, untimed)    how many things are on a day and how many are done, habits included
     untimedHabits(detail, ...)      the habits that are due on a day but have no time yet (the "Habits without a time" list)
     occurrenceKey(...)              the one identifier a habit/task/block/event occurrence has on a day

   Nothing is invented. A task or a habit with no length is never given one: only its start is tested for overlaps. A habit with a
   length (its "Length in minutes") is a real range and overlaps by interval, like an event or a time block.
   ========================================================================== */

(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./calendar-logic.js"));
  else root.JarvisScheduleCore = factory(root.JarvisCalendarLogic);
})(typeof self !== "undefined" ? self : this, function (C) {
  "use strict";

  const SOURCES = ["event", "task", "habit", "plan", "goal"];

  function isNum(n) { return typeof n === "number" && isFinite(n); }
  function inDay(it, date) { return !!it && it.date <= date && (it.endDate || it.date) >= date; }
  function isTimed(it) { return !!it && !it.allDay && isNum(it.startMin); }
  // A real range on one day: an event with a length, a time block, a habit with a length.
  function hasLength(it) { return isTimed(it) && !it.point && isNum(it.endMin) && it.endMin > it.startMin && it.date === (it.endDate || it.date); }
  // Does it take part in overlap checks? Done and skipped things no longer occupy the day.
  function occupies(it) { return !!it && !it.completed && !it.skipped; }

  // The one identifier an occurrence has: habit:<id>@<date>, task:<id>, block:<id>@<date>, <eventId>@<date>.
  function occurrenceKey(source, id, date) {
    if (source === "habit") return "habit:" + id + "@" + date;
    if (source === "task") return "task:" + id;
    if (source === "plan") return "block:" + id + "@" + date;
    if (source === "goal") return "goal:" + id;
    return id + "@" + date;
  }

  /* ---------------- overlaps ---------------- */

  // [[a, b], ...] for every pair of things that overlap.
  //  * two things with a length (events, time blocks, habits with a length) overlap when their times cross;
  //  * a task or a habit with no length overlaps what it starts inside of, and a task or habit starting at the same minute.
  function findPairs(items) {
    const list = Array.isArray(items) ? items : [], out = [], seen = {};
    const add = function (x, y) {
      const k = x.key < y.key ? x.key + "|" + y.key : y.key + "|" + x.key;
      if (x === y || x.key === y.key || seen[k]) return;
      seen[k] = true; out.push([x, y]);
    };
    // events with a length, over any number of days (the Calendar's own rule)
    if (C && C.findConflicts) C.findConflicts(list).forEach(function (c) { add(c.a, c.b); });
    const live = list.filter(function (it) { return occupies(it) && isTimed(it); });
    const ranged = live.filter(function (it) { return (it.source === "plan" || it.source === "habit" || it.source === "event") && hasLength(it); });
    for (let i = 0; i < ranged.length; i++) for (let j = i + 1; j < ranged.length; j++) {
      const a = ranged[i], b = ranged[j];
      if (a.source === "event" && b.source === "event") continue;       // already handled above
      if (a.date === b.date && a.startMin < b.endMin && b.startMin < a.endMin) add(a, b);
    }
    const points = live.filter(function (it) { return (it.source === "task" || it.source === "habit") && !hasLength(it); });
    points.forEach(function (p, i) {
      ranged.forEach(function (r) { if (r.date === p.date && p.startMin >= r.startMin && p.startMin < r.endMin) add(p, r); });
      for (let j = i + 1; j < points.length; j++) { const q = points[j]; if (q.date === p.date && q.startMin === p.startMin) add(p, q); }
    });
    return out;
  }

  // Sets conflict (true/false) and conflictWith (up to three titles) on every item. Returns the same list.
  function markConflicts(items) {
    const list = Array.isArray(items) ? items : [], mark = {};
    const flag = function (x, y) { (mark[x.key] = mark[x.key] || []); if (mark[x.key].indexOf(y.title) === -1) mark[x.key].push(y.title); };
    findPairs(list).forEach(function (p) { flag(p[0], p[1]); flag(p[1], p[0]); });
    list.forEach(function (it) { it.conflict = !!mark[it.key]; it.conflictWith = mark[it.key] ? mark[it.key].slice(0, 3) : []; });
    return list;
  }

  /* ---------------- habits that are due but have no time ---------------- */

  // detail: JarvisHabits.getTodayDetail(date). timedIds: { habitId: true } for the habits that already have a timed item that day.
  // -> rows shaped like schedule items (key, id, occDate, source: "habit", title, completed, skipped, ...) with untimed: true.
  // A flexible habit (some days a week, any days) is listed too, with flexible: true and its week; it is not "due" on one particular day.
  function untimedHabits(detail, timedIds, date) {
    if (!detail || !detail.groups) return [];
    const day = date || detail.date, out = [], seen = {}, has = timedIds || {};
    const add = function (r, flexible) {
      if (!r || typeof r.id !== "string" || seen[r.id] || has[r.id]) return;
      if (!flexible && r.time) return;                 // it has a time that day: it is in the hour list
      seen[r.id] = true;
      out.push({
        key: occurrenceKey("habit", r.id, day), id: r.id, occDate: day, date: day, endDate: day, source: "habit", title: String(r.name || ""), kind: "habit",
        completed: !!r.done, skipped: !!r.skipped, count: r.count || 0, target: r.target || 1, duration: r.duration || 0, flexible: !!flexible, week: r.week || null,
        editable: !!r.editable, state: r.state || "", time: "", allDay: false, point: true, scheduled: true, untimed: true, startMin: null, endMin: null, conflict: false, conflictWith: []
      });
    };
    (detail.groups.anytime || []).forEach(function (r) { add(r, false); });
    (detail.flexible || []).forEach(function (r) { add(r, true); });
    return out.sort(function (a, b) { return (a.completed ? 1 : 0) - (b.completed ? 1 : 0) || (a.flexible ? 1 : 0) - (b.flexible ? 1 : 0) || (a.title < b.title ? -1 : a.title > b.title ? 1 : 0); });
  }

  /* ---------------- counts for a day ---------------- */

  // items: what the schedule has (any dates). untimed: untimedHabits() for that day (habits due that day without a time).
  // Habits count once: a habit with a time is in items, one without is in untimed. Skipped ones and flexible ones are not "due", so they are not counted.
  function counts(items, date, untimed) {
    const day = (Array.isArray(items) ? items : []).filter(function (it) { return inDay(it, date); });
    const un = Array.isArray(untimed) ? untimed : [];
    const hTimed = day.filter(function (it) { return it.source === "habit" && !it.skipped; });
    const hUntimed = un.filter(function (r) { return !r.skipped && !r.flexible; });
    const tasks = day.filter(function (it) { return it.source === "task"; });
    const blocks = day.filter(function (it) { return it.source === "plan"; });
    const events = day.filter(function (it) { return it.source === "event" && !it.point; });
    const done = function (l) { return l.filter(function (it) { return it.completed; }).length; };
    const habitsTotal = hTimed.length + hUntimed.length, habitsDone = done(hTimed) + done(hUntimed);
    const pairs = findPairs(day).length;
    return {
      date: date,
      habits: { total: habitsTotal, done: habitsDone, timed: hTimed.length, untimed: hUntimed.length, flexible: un.filter(function (r) { return r.flexible && !r.skipped; }).length },
      tasks: { total: tasks.length, done: done(tasks) },
      blocks: blocks.length, events: events.length,
      // everything on the day that is a thing to do or attend: events, time blocks, tasks and habits (a habit is counted once)
      total: day.filter(function (it) { return it.source !== "habit" || !it.skipped; }).length + hUntimed.length,
      done: done(day.filter(function (it) { return it.source !== "habit" || !it.skipped; })) + done(hUntimed),
      overlaps: pairs
    };
  }

  // "2 of 5 habits done", "no habits today"
  function habitsLine(c) {
    const h = c && c.habits;
    if (!h || !h.total) return "";
    return h.done + " of " + h.total + " habit" + (h.total === 1 ? "" : "s") + " done";
  }

  return {
    SOURCES: SOURCES, isTimed: isTimed, hasLength: hasLength, occupies: occupies, inDay: inDay, occurrenceKey: occurrenceKey,
    findPairs: findPairs, markConflicts: markConflicts, untimedHabits: untimedHabits, counts: counts, habitsLine: habitsLine
  };
});
