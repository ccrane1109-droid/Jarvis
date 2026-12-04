/* ==========================================================================
   JARVIS — Habits in the Day planner and Calendar (pure rules: no page, storage or network, so they can be tested outside
   the browser).

   A habit is still one record in jarvisHabits ({ id, name, targetDays, dailyTarget, completions: { "YYYY-MM-DD": count }, createdAt }).
   Nothing about a habit is copied into the task list, the calendar or the plan. To put a habit on the planner it gets four
   optional fields, all on the same record:

     planTime   "HH:MM"  its usual time. A habit with no planTime is not on the planner (this is how every older habit reads)
     planTimes  ["HH:MM"] more than one time a day (up to six, in order): each is its own row on the planner, Calendar and Home, ticked one at a time.
                          planTime is then the first of them, so anything that only reads planTime still sees a habit with a time
     planDays   [0..6]   the weekdays it is planned on (0 = Sunday). Left out on a habit that is done 7 days a week: every day
     planFrom   date     the first day it is on the planner, so days before you added it do not suddenly show it as missed
     planMoves  { "YYYY-MM-DD": "HH:MM" }   a different time on one day only. The usual time and days are not touched. On a habit with
                no usual time it puts that one day at that time (an assignment: the habit is not on the planner on other days).
                On a habit with several times a day the key is "YYYY-MM-DD@HH:MM" (the usual time that day's row moves from)
     planDuration  minutes   how long it takes (5 to 480). Optional. Without it a habit has no length and is only a point in time

   What is on a day is worked out when it is asked for, from those fields. No occurrence is ever stored, so a habit can not
   appear twice on a day, switching between days can not make copies, and a habit that was not done is never "overdue": it is
   simply not ticked on the day it belonged to. Ticking it is the habit's own completion for that date (completions[date]),
   the same number the Habits screen shows, so the two can not disagree or be counted twice.

   A habit with several times a day keeps that number: completions[date] is how many of the day's times were done (plus any extra counted
   by hand), and slots[date] says WHICH times, so ticking 8 PM without 8 AM shows exactly that. Where slots[date] is missing or older than
   the count, the earliest times fill first (the count is the truth; the list only says which).

   The Habits screen only keeps "how many days a week" (targetDays), not which days, so a habit done fewer than 7 days a week
   needs its days chosen once when it is put on the planner. Nothing here guesses them.

   Nothing in this file changes what it is given: every edit returns a new list.
   ========================================================================== */

(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./habit-logic.js"));
  else root.JarvisHabitPlan = factory(root.JarvisHabitLogic);
})(typeof self !== "undefined" ? self : this, function (HL) {
  "use strict";

  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/, TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
  const SHOWN_MIN = 30;            // a habit has no length; on a time grid it is drawn as this many minutes (only how it looks)
  const MAX_RANGE_DAYS = 400, MAX_MOVES = 400, MAX_TIMES = 6;
  const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

  function isDate(s) {
    if (typeof s !== "string" || !DATE_RE.test(s)) return false;
    const d = new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8)));     // 2026-02-30 is not a day: it would roll over to March
    return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }
  function isTime(s) { return typeof s === "string" && TIME_RE.test(s); }
  function minutesOf(t) { return Number(t.slice(0, 2)) * 60 + Number(t.slice(3)); }
  function timeOf(m) { const x = Math.max(0, Math.min(1439, m)); return String(Math.floor(x / 60)).padStart(2, "0") + ":" + String(x % 60).padStart(2, "0"); }
  function weekday(date) { return new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8))).getUTCDay(); }
  function addDays(date, n) { return new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8) + n)).toISOString().slice(0, 10); }

  /* ---------------- reading the saved fields ---------------- */

  function cleanDays(v) {
    const seen = {};
    (Array.isArray(v) ? v : []).forEach(function (d) { const n = Number(d); if (typeof d !== "boolean" && d !== null && d !== "" && Number.isInteger(n) && n >= 0 && n <= 6) seen[n] = true; });
    return ALL_DAYS.filter(function (d) { return seen[d]; });
  }
  // The times of a habit done more than once a day: valid, no repeats, earliest first, at most six.
  function cleanTimes(v) {
    const seen = {};
    (Array.isArray(v) ? v : []).forEach(function (t) { if (isTime(t)) seen[t] = true; });
    return Object.keys(seen).sort().slice(0, MAX_TIMES);
  }
  // A one-day move is keyed by the day ("2026-12-03") or, for a habit with several times, by the day and the usual time it moves from ("2026-12-03@08:00").
  function moveKey(date, from) { return from && isTime(from) ? date + "@" + from : date; }
  function isMoveKey(k) { return typeof k === "string" && (isDate(k) || (k.length === 16 && k.charAt(10) === "@" && isDate(k.slice(0, 10)) && isTime(k.slice(11)))); }
  function cleanMoves(v) {
    const out = {};
    if (v && typeof v === "object" && !Array.isArray(v)) Object.keys(v).forEach(function (d) { if (isMoveKey(d) && isTime(v[d])) out[d] = v[d]; });
    return out;
  }
  // Which times of the day were ticked: { "2026-12-03": ["08:00"] }. Only the shape is checked here; what it means is worked out in slotsDone.
  function cleanSlots(v) {
    const out = {};
    if (v && typeof v === "object" && !Array.isArray(v)) Object.keys(v).forEach(function (d) { if (isDate(d) && Array.isArray(v[d])) { const t = v[d].filter(isTime).filter(function (x, i, a) { return a.indexOf(x) === i; }).slice(0, MAX_TIMES); if (t.length) out[d] = t; } });
    return out;
  }

  // A length in minutes from 5 to 480, else 0 (none).
  function cleanDuration(v) { if (v === "" || v === null || v === undefined || typeof v === "boolean") return 0; const n = Math.round(Number(v)); return isFinite(n) && n >= 5 && n <= 480 ? n : 0; }
  function durationOf(h) { return h ? cleanDuration(h.planDuration) : 0; }

  // The plan fields of a saved habit that are valid, and only those: what a habit keeps when it is loaded. A damaged field is dropped, a good one is kept.
  function fields(raw) {
    const out = {};
    if (!raw || typeof raw !== "object") return out;
    const times = cleanTimes(raw.planTimes);
    if (times.length > 1) { out.planTimes = times; out.planTime = times[0]; }
    else if (isTime(raw.planTime)) out.planTime = raw.planTime;
    else if (times.length === 1) out.planTime = times[0];
    const days = cleanDays(raw.planDays);
    if (days.length) out.planDays = days;
    if (isDate(raw.planFrom)) out.planFrom = raw.planFrom;
    const moves = cleanMoves(raw.planMoves);
    if (Object.keys(moves).length) out.planMoves = moves;
    const dur = cleanDuration(raw.planDuration);
    if (dur) out.planDuration = dur;
    return out;
  }

  // The usual times of a habit, earliest first: planTimes when it has more than one, else its planTime, else none.
  function timesOf(h) {
    if (!h || typeof h !== "object") return [];
    const many = cleanTimes(h.planTimes);
    if (many.length > 1) return many;
    return isTime(h.planTime) ? [h.planTime] : many;
  }
  // -> null (not on the planner) or { time (the first), times, days, from }. A habit with a time and no saved days is on every day if it is done 7 days a week, and on none otherwise.
  function plan(h) {
    const times = timesOf(h);
    if (!times.length) return null;
    let days = cleanDays(h.planDays);
    if (!days.length) days = Number(h.targetDays) >= 7 || h.targetDays === undefined ? ALL_DAYS.slice() : [];
    return { time: times[0], times: times, days: days, from: isDate(h.planFrom) ? h.planFrom : "" };
  }
  function onPlanner(h) { return !!plan(h); }

  // Is the habit planned on this day? Either by its usual days, or because that one day was given a time (an assignment, for a habit with no usual time).
  function usualDay(h, date) { const p = plan(h); return !!p && isDate(date) && p.days.indexOf(weekday(date)) !== -1 && (!p.from || date >= p.from); }
  function occursOn(h, date) {
    if (!isDate(date)) return false;
    return usualDay(h, date) || !!(h && typeof h === "object" && cleanMoves(h.planMoves)[date]);
  }
  // The time of the FIRST row on that day: the one-day move or assignment if there is one, otherwise its usual time. "" when it has no time that day.
  function timeOn(h, date) { const t = timesOn(h, date); return t.length ? t[0].time : ""; }
  // Every row of the habit on that day, in the order of its usual times: [{ slot (the usual time that names the row, "" for an assigned day), index, time (where it is that day), moved }].
  function timesOn(h, date) {
    if (!isDate(date)) return [];
    const moves = cleanMoves(h && h.planMoves), p = plan(h), out = [];
    if (p && usualDay(h, date)) {
      p.times.forEach(function (t, i) {
        const own = moves[moveKey(date, t)], whole = i === 0 && p.times.length === 1 ? moves[date] : "";
        const at = own || whole || t;
        out.push({ slot: t, index: i, time: at, moved: at !== t });
      });
    } else if (moves[date]) out.push({ slot: "", index: 0, time: moves[date], moved: false });
    return out;
  }
  function isMoved(h, date) { return timesOn(h, date).some(function (x) { return x.moved; }); }
  // A day that is not one of the habit's usual days (it has none) but was given a time, one day at a time.
  function isAssigned(h, date) { return !usualDay(h, date) && !!cleanMoves(h && h.planMoves)[date]; }

  /* ---------------- which times of the day were done ---------------- */

  // The usual times of a habit that count as done on a date. The count (completions[date]) is the truth; slots[date] says which times it was.
  function slotsDone(h, date) {
    const times = timesOf(h), count = HL.countOn(h, date);
    if (!times.length || count <= 0) return [];
    const saved = cleanSlots(h && h.slots)[date] || [];
    const explicit = saved.filter(function (t) { return times.indexOf(t) !== -1; }).slice(0, count);
    const fill = times.filter(function (t) { return explicit.indexOf(t) === -1; }).slice(0, Math.max(0, Math.min(count, times.length) - explicit.length));
    return explicit.concat(fill);
  }
  function isSlotDone(h, date, slot) { return slotsDone(h, date).indexOf(slot) !== -1; }
  // Tick or untick one time of the day. The day's count follows: the times done, plus anything counted beyond them by hand. Never a future day.
  function setSlot(habits, id, date, slot, done, today) {
    const h = find(habits, id);
    if (!h) return { ok: false, habits: habits, error: "That habit isn't there any more." };
    if (!HL.canEdit(date, today)) return { ok: false, habits: habits, error: !isDate(date) ? "That isn't a day." : "That day hasn't happened yet." };
    const times = timesOf(h);
    if (times.indexOf(slot) === -1) return { ok: false, habits: habits, error: "That isn't one of its times." };
    const before = slotsDone(h, date), count0 = HL.countOn(h, date), extra = Math.max(0, count0 - times.length);
    const after = done ? (before.indexOf(slot) === -1 ? before.concat([slot]) : before) : before.filter(function (t) { return t !== slot; });
    return { ok: true, habits: swap(habits, id, function (x) {
      const comp = Object.assign({}, x.completions), slots = cleanSlots(x.slots);
      comp[date] = after.length + extra;
      if (after.length) slots[date] = after; else delete slots[date];
      const n = Object.assign({}, x, { completions: comp });
      if (Object.keys(slots).length) n.slots = slots; else delete n.slots;
      return n;
    }) };
  }

  // "Every day", "Weekdays", "Weekends" or "Mon, Wed, Fri".
  function daysLabel(days) {
    const d = cleanDays(days), key = d.join("");
    if (d.length === 7) return "Every day";
    if (key === "12345") return "Weekdays";
    if (key === "06") return "Weekends";
    return d.length ? d.map(function (x) { return DAY_SHORT[x]; }).join(", ") : "No days";
  }

  /* ---------------- what is on the days ---------------- */

  // Calendar items for the planned habits from..to (inclusive). One per habit per planned day and per time of that day.
  // The first row of a habit has the key "habit:<id>@<date>"; the others add "#<usual time>". A habit with several times a day is ticked one time at a time.
  // opts: { today } the day that counts as today (days after it can be looked at but not ticked).
  function items(habits, from, to, opts) {
    const out = [], today = opts && opts.today;
    if (!Array.isArray(habits) || !isDate(from) || !isDate(to) || to < from) return out;
    const last = addDays(from, MAX_RANGE_DAYS) < to ? addDays(from, MAX_RANGE_DAYS) : to;
    const seen = {};
    habits.forEach(function (h) {
      if (!h || typeof h.id !== "string" || !h.id || !h.name || seen[h.id]) return;
      if (!plan(h) && !Object.keys(cleanMoves(h.planMoves)).length) return;
      seen[h.id] = true;
      const dur = durationOf(h), p = plan(h), many = !!p && p.times.length > 1;
      for (let d = from; d <= last; d = addDays(d, 1)) {
        if (!occursOn(h, d)) continue;
        const count = HL.countOn(h, d), target = HL.dailyTarget(h), assigned = isAssigned(h, d);
        timesOn(h, d).forEach(function (row) {
          const time = row.time, s = minutesOf(time), end = Math.min(1439, s + (dur || SHOWN_MIN)), multi = many && !assigned;
          const done = multi ? isSlotDone(h, d, row.slot) : HL.isDone(h, d);
          out.push({
            key: "habit:" + h.id + "@" + d + (multi && row.index > 0 ? "#" + row.slot : ""), id: h.id, occDate: d, source: "habit", title: String(h.name), description: "", kind: "habit", category: "other", priority: "medium",
            recurring: false, linked: null, status: "", reminders: [], completed: done, point: !dur, tz: "",
            allDay: false, date: d, endDate: d, time: time, endTime: timeOf(end), startMin: s, endMin: end, startMs: null, endMs: null,
            readOnly: false, scheduled: true,       // scheduled: never overdue (see task-kind-logic.js / schedule-logic.js)
            duration: dur,                          // minutes, 0 when the habit has no length (then it is drawn as SHOWN_MIN and only its start is tested for overlaps)
            count: multi ? (done ? 1 : 0) : count, target: multi ? 1 : target, moved: row.moved, assigned: assigned, editable: HL.canEdit(d, today), days: p ? p.days.slice() : [],
            slot: multi ? row.slot : "", slotIndex: row.index, slotCount: multi ? p.times.length : 1
          });
        });
      }
    });
    return out.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.startMin - b.startMin || (a.title < b.title ? -1 : a.title > b.title ? 1 : 0); });
  }

  // { done, total } of the habit items on one day.
  function dayTotals(list, date) {
    const day = (list || []).filter(function (it) { return it && it.source === "habit" && it.date === date; });
    return { done: day.filter(function (it) { return it.completed; }).length, total: day.length };
  }

  /* ---------------- changing the plan ---------------- */

  const PLAN_KEYS = ["planTime", "planTimes", "planDays", "planFrom", "planMoves", "planDuration"];
  function find(habits, id) { return Array.isArray(habits) ? habits.filter(function (h) { return h && h.id === id; })[0] || null : null; }
  function swap(habits, id, fn) { return habits.map(function (h) { return h && h.id === id ? fn(h) : h; }); }
  function without(h, keys) { const o = Object.assign({}, h); keys.forEach(function (k) { delete o[k]; }); return o; }

  // input: { time, days, from } -> { ok, habits, errors }. Puts a habit on the planner, or changes its time and days. Its one-day moves are kept.
  function setPlan(habits, id, input) {
    const h = find(habits, id);
    if (!h) return { ok: false, habits: habits, errors: {}, error: "That habit isn't there any more." };
    const i = input || {}, errors = {}, days = cleanDays(i.days);
    const times = cleanTimes([i.time].concat(Array.isArray(i.times) ? i.times : []));
    if (!isTime(i.time) && !times.length) errors.time = "Choose a time.";
    if (!days.length) errors.days = "Choose at least one day.";
    if (!isDate(i.from)) errors.from = "Choose the first day.";
    if (Object.keys(errors).length) return { ok: false, habits: habits, errors: errors, error: errors.time || errors.days || errors.from };
    const patch = { planTime: times[0], planDays: days, planFrom: i.from };
    let dropTimes = true;
    if (times.length > 1) { patch.planTimes = times; dropTimes = false; }
    let dropDuration = false;
    if (i.duration !== undefined) {
      const dur = cleanDuration(i.duration);
      if (i.duration !== "" && i.duration !== null && Number(i.duration) !== 0 && !dur) return { ok: false, habits: habits, errors: { duration: "Choose 5 to 480 minutes, or leave the length empty." }, error: "Choose 5 to 480 minutes, or leave the length empty." };
      if (dur) patch.planDuration = dur; else dropDuration = true;
    }
    return { ok: true, habits: swap(habits, id, function (x) {
      let n = Object.assign({}, x, patch);
      if (dropTimes) n = without(n, ["planTimes"]);
      if (dropDuration) n = without(n, ["planDuration"]);
      if (times.length > 1 && !(Number(n.dailyTarget) >= times.length)) n.dailyTarget = times.length;     // each time is one tick, so the day's count has room for all of them
      return n;
    }), errors: {} };
  }

  // Puts a habit's planner fields back exactly as they were (undo). `saved` is what fields() gave before the change ({} = it was not on the planner).
  function restorePlan(habits, id, saved) {
    if (!find(habits, id)) return { ok: false, habits: habits, error: "That habit isn't there any more." };
    return { ok: true, habits: swap(habits, id, function (x) { return Object.assign(without(x, PLAN_KEYS), fields(saved)); }) };
  }

  // Takes a habit off the planner. The habit, its streak and every completion stay exactly as they were.
  function clearPlan(habits, id) {
    if (!find(habits, id)) return { ok: false, habits: habits, error: "That habit isn't there any more." };
    return { ok: true, habits: swap(habits, id, function (x) { return without(x, PLAN_KEYS); }) };
  }

  // A different time for one day. Moving it back to its usual time removes the move. `slot` names which time of a habit with several times a day moves
  // (its usual time); leave it out for a habit with one time.
  function moveOn(habits, id, date, time, slot) {
    const h = find(habits, id);
    if (!h) return { ok: false, habits: habits, error: "That habit isn't there any more." };
    if (!isTime(time)) return { ok: false, habits: habits, error: "That isn't a time." };
    if (!occursOn(h, date)) return { ok: false, habits: habits, error: "That habit isn't planned for that day." };
    const p = plan(h) || { time: "", times: [] }, usual = usualDay(h, date);
    const from = p.times.length > 1 && usual ? (p.times.indexOf(slot) !== -1 ? slot : p.times[0]) : "";
    const key = from ? moveKey(date, from) : date, back = from ? from : p.time;
    return { ok: true, habits: swap(habits, id, function (x) {
      const moves = cleanMoves(x.planMoves);
      if (usual && time === back) delete moves[key]; else moves[key] = time;     // back to its usual time takes the move off; an extra day keeps its time
      const keys = Object.keys(moves).sort();
      while (keys.length > MAX_MOVES) delete moves[keys.shift()];
      return Object.keys(moves).length ? Object.assign({}, x, { planMoves: moves }) : without(x, ["planMoves"]);
    }) };
  }
  function clearMove(habits, id, date, slot) {
    const h = find(habits, id);
    if (!h) return { ok: false, habits: habits, error: "That habit isn't there any more." };
    if (usualDay(h, date)) { const p = plan(h), from = p.times.indexOf(slot) !== -1 ? slot : p.time; return moveOn(habits, id, date, from, from); }
    const moves = cleanMoves(h.planMoves);       // a day that is not one of its usual days (or a habit with no usual time): take that one day's time off
    delete moves[date];
    return { ok: true, habits: swap(habits, id, function (x) { return Object.keys(moves).length ? Object.assign({}, x, { planMoves: moves }) : without(x, ["planMoves"]); }) };
  }
  // Gives one day of a habit a time. On one of its usual days that is a move for that day only; on any other day (or for a habit with no usual time) it puts the habit on that day only. Its usual days and time are not touched.
  function assignOn(habits, id, date, time, slot) {
    const h = find(habits, id);
    if (!h) return { ok: false, habits: habits, error: "That habit isn't there any more." };
    if (!isDate(date)) return { ok: false, habits: habits, error: "That isn't a day." };
    if (!isTime(time)) return { ok: false, habits: habits, error: "That isn't a time." };
    if (usualDay(h, date)) return moveOn(habits, id, date, time, slot);
    return { ok: true, habits: swap(habits, id, function (x) {
      const moves = cleanMoves(x.planMoves);
      moves[date] = time;
      const keys = Object.keys(moves).sort();
      while (keys.length > MAX_MOVES) delete moves[keys.shift()];
      return Object.assign({}, x, { planMoves: moves });
    }) };
  }
  // How long it takes, in minutes (5 to 480); 0 or empty takes the length off.
  function setDuration(habits, id, minutes) {
    if (!find(habits, id)) return { ok: false, habits: habits, error: "That habit isn't there any more." };
    const dur = cleanDuration(minutes);
    if (minutes !== "" && minutes !== null && minutes !== undefined && Number(minutes) !== 0 && !dur) return { ok: false, habits: habits, error: "Choose 5 to 480 minutes, or leave the length empty." };
    return { ok: true, habits: swap(habits, id, function (x) { return dur ? Object.assign({}, x, { planDuration: dur }) : without(x, ["planDuration"]); }) };
  }

  return {
    SHOWN_MIN: SHOWN_MIN, DAY_SHORT: DAY_SHORT, ALL_DAYS: ALL_DAYS, isDate: isDate, isTime: isTime, weekday: weekday, minutesOf: minutesOf, timeOf: timeOf,
    cleanDays: cleanDays, cleanTimes: cleanTimes, cleanSlots: cleanSlots, cleanMoves: cleanMoves, timesOf: timesOf, timesOn: timesOn, slotsDone: slotsDone, isSlotDone: isSlotDone, setSlot: setSlot, MAX_TIMES: MAX_TIMES, cleanDuration: cleanDuration, durationOf: durationOf, isAssigned: isAssigned, assignOn: assignOn, setDuration: setDuration, fields: fields, plan: plan, onPlanner: onPlanner, occursOn: occursOn, timeOn: timeOn, isMoved: isMoved, daysLabel: daysLabel,
    items: items, dayTotals: dayTotals, setPlan: setPlan, restorePlan: restorePlan, clearPlan: clearPlan, moveOn: moveOn, clearMove: clearMove
  };
});
