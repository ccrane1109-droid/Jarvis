/* ==========================================================================
   JARVIS — Goal planner: turns a goal into a plan, and adjusts the plan when your progress changes (pure functions; no page, storage or
   network, so they can be tested outside the browser).

   generate(goal, options) works backward from the goal's own date and numbers and proposes, in the same kinds of change the AI proposes:

     quarterly goals   one for each of the next quarters up to the goal's date, each with a figure to reach by its last day (its deadline)
     monthly goals     for the next months, under the quarter they are in, each with its figure and its deadline
     weekly goals      for this week and the next, under their month, with the step to take that week
     daily tasks       the focused sessions of those weeks on the days you can plan, and a short check of where you are each week;
                       each says how long it takes and how much concentration it needs (deep work for the sessions, light for the check)
     habits            one small habit that keeps you looking at the goal
     deadlines         every quarterly and monthly goal has one; so does every task (its day) and every milestone you gave the goal

   Everything is worked out from what you entered: the target date, the number you are at and the number you want, the milestones you wrote, or
   the percentage you set. Nothing is invented about your circumstances. Where something is missing (no target date, a number goal with no
   starting number) it says so in `notes` and says what it assumed. The wording of the steps is plain and generic ("Focused session: <goal>"),
   because only you know what the work is; with JARVIS AI available it can write the specific work instead.

   replan(goal, state, options) is the same plan worked out again from where you are now. It lines the new figures up with the plan items and
   weekly goals JARVIS made earlier that you have not locked, finished or edited into something else, and proposes only wording and deadline
   changes for them (a locked one is listed and left alone). It never touches what you made yourself.

   drift(goal, today, progressPct) says whether progress is ahead of or behind the share of time that has passed.
   ========================================================================== */

(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.JarvisGoalPlanner = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const DAY_MS = 86400000;
  const DEFAULTS = { sessionsPerWeek: 3, sessionMin: 60, quarters: 4, months: 3, weeks: 2, days: [1, 2, 3, 4, 5] };
  const LIMITS = { sessionsPerWeek: [1, 7], sessionMin: [15, 240], quarters: [1, 8], months: [1, 6], weeks: [1, 4] };
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const MON3 = MONTHS.map(function (m) { return m.slice(0, 3); });

  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function list(v) { return Array.isArray(v) ? v : []; }
  function isDate(d) {
    if (typeof d !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
    const p = d.split("-").map(Number), t = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    return t.getUTCFullYear() === p[0] && t.getUTCMonth() === p[1] - 1 && t.getUTCDate() === p[2];
  }
  function dayNo(d) { return Math.round(Date.parse(d + "T00:00:00Z") / DAY_MS); }
  function fromNo(n) { return new Date(n * DAY_MS).toISOString().slice(0, 10); }
  function addDays(d, n) { return fromNo(dayNo(d) + n); }
  function weekday(d) { return new Date(d + "T12:00:00Z").getUTCDay(); }
  function mondayOf(d) { return addDays(d, -((weekday(d) + 6) % 7)); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function lastOfMonth(y, m) { return y + "-" + pad(m) + "-" + pad(new Date(Date.UTC(y, m, 0)).getUTCDate()); }     // m is 1-12
  function clampInt(v, lim, fallback) { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(lim[1], Math.max(lim[0], n)) : fallback; }
  function oneLine(v, max) { return String(v === undefined || v === null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max); }
  function shortDate(d) { const p = d.split("-"); return MON3[Number(p[1]) - 1] + " " + Number(p[2]) + ", " + p[0]; }

  function options(o) {
    const x = isObj(o) ? o : {}, days = list(x.days).map(Number).filter(function (d, i, a) { return Number.isInteger(d) && d >= 0 && d <= 6 && a.indexOf(d) === i; }).sort(function (a, b) { return a - b; });
    return {
      sessionsPerWeek: clampInt(x.sessionsPerWeek, LIMITS.sessionsPerWeek, DEFAULTS.sessionsPerWeek), sessionMin: Math.round(clampInt(x.sessionMin, LIMITS.sessionMin, DEFAULTS.sessionMin) / 15) * 15,
      quarters: clampInt(x.quarters, LIMITS.quarters, DEFAULTS.quarters), months: clampInt(x.months, LIMITS.months, DEFAULTS.months), weeks: clampInt(x.weeks, LIMITS.weeks, DEFAULTS.weeks),
      days: days.length ? days : DEFAULTS.days.slice()
    };
  }

  /* ---------------- what the goal measures ---------------- */

  // -> { kind: "number" | "milestones" | "percent", ... } worked out from the goal's own fields.
  function measureOf(goal) {
    const g = isObj(goal) ? goal : {};
    const target = Number(g.targetValue), hasTarget = g.hasNumericTarget === true && Number.isFinite(target) && g.targetValue !== "" && g.targetValue !== null;
    if (hasTarget && g.trackMode !== "milestones" && g.trackMode !== "manual") {
      const start = Number(g.startValue), cur = Number(g.currentValue);
      const hasCur = g.currentValue !== undefined && g.currentValue !== null && g.currentValue !== "" && Number.isFinite(cur);
      const hasStart = g.startValue !== undefined && g.startValue !== null && g.startValue !== "" && Number.isFinite(start);
      return { kind: "number", target: target, current: hasCur ? cur : (hasStart ? start : 0), assumedStart: !hasCur && !hasStart, unit: oneLine(g.unit, 16) };
    }
    if (g.trackMode === "manual") { const p = Number(g.manualProgressPct); return { kind: "percent", target: 100, current: Number.isFinite(p) ? Math.max(0, Math.min(100, p)) : 0, unit: "%" }; }
    const ms = list(g.milestones).filter(function (m) { return isObj(m) && oneLine(m.text, 80); });
    if (ms.length) return { kind: "milestones", milestones: ms.map(function (m) { return { id: m.id || "", text: oneLine(m.text, 80), due: isDate(m.due) ? m.due : "", done: !!m.done }; }) };
    return { kind: "percent", target: 100, current: 0, unit: "%", assumedStart: true, noMeasure: true };
  }
  function isSymbol(u) { return !!u && u.length <= 2 && !/[A-Za-z0-9]/.test(u); }
  function fmtNum(n) { return Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 }); }
  function fmtVal(v, unit) { return isSymbol(unit) ? unit + fmtNum(v) : fmtNum(v) + (unit ? (unit === "%" ? "%" : " " + unit) : ""); }
  // A figure rounded to a step people would actually use (about a hundredth of the target), so a plan says "$23,000" and not "$22,560.34".
  function nice(v, target) {
    const span = Math.abs(Number(target)) || Math.abs(v) || 1, raw = span / 100;
    const mag = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / mag, step = (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * mag;
    const r = Math.round(v / step) * step;
    return Math.round(r * 1e6) / 1e6;
  }

  /* ---------------- the pace ---------------- */

  // How far along the way to the goal's date a day is, 0 to 1, counted from today.
  function share(today, due, day) {
    const total = dayNo(due) - dayNo(today);
    if (total <= 0) return 1;
    return Math.max(0, Math.min(1, (dayNo(day) - dayNo(today)) / total));
  }
  // The figure to be at on `day`, going in a straight line from where you are today to the goal.
  function figureOn(m, today, due, day) { return nice(m.current + (m.target - m.current) * share(today, due, day), m.target); }
  function shortName(goal) { const n = oneLine(goal.name, 80); return n.length > 44 ? n.slice(0, 43).replace(/\s+\S*$/, "") + "…" : n; }

  function quarterOf(d) { return Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1; }
  function quarterEnd(y, q) { return lastOfMonth(y, q * 3); }

  /* ---------------- generate ---------------- */

  // goal: a goal record. o: { today, sessionsPerWeek, sessionMin, quarters, months, weeks, days } -> { ok, error?, summary, notes, roadmap, ops, stats }
  function generate(goal, o) {
    const g = isObj(goal) ? goal : {}, opt = options(o), today = isDate(o && o.today) ? o.today : "";
    if (!today) return { ok: false, error: "The date is missing." };
    if (!g.id || !oneLine(g.name, 80)) return { ok: false, error: "That goal has no name." };
    if (!isDate(g.targetDate)) return { ok: false, error: "Give the goal a target date first. JARVIS plans backward from it." };
    if (g.targetDate <= today) return { ok: false, error: "The goal's target date has already passed. Move it to a later date to plan it." };
    const due = g.targetDate, name = shortName(g), m = measureOf(g), notes = [], ops = [];
    const ref = function (p, i) { return p + i; };
    const gref = g.id;

    if (m.kind === "number" && m.assumedStart) notes.push("Your starting number isn't set, so the steps count from 0. Enter where you are now and plan again.");
    if (m.kind === "percent" && m.noMeasure) notes.push("This goal has no number, milestones or percentage to measure by, so the steps are a steady 0 to 100% by its date. Add a measure for sharper steps.");
    const sess = opt.sessionsPerWeek + (opt.sessionsPerWeek === 1 ? " session" : " sessions") + " of " + opt.sessionMin + " minutes a week";
    notes.push("This plan comes from your dates and numbers. It assumes " + sess + " on " + dayNames(opt.days) + ". You can change any of it before you approve.");
    notes.push("It is a pacing plan made by rules, not an AI: the steps share the time between now and the target date, and it does not know what your goal needs. For a plan built on what has to happen first, describe the goal as a SMART goal with checkpoints.");

    // ---- which quarters
    const firstQ = (function () {
      const y = Number(today.slice(0, 4)), q = quarterOf(today), end = quarterEnd(y, q);
      return dayNo(end) - dayNo(today) >= 14 ? { y: y, q: q } : (q === 4 ? { y: y + 1, q: 1 } : { y: y, q: q + 1 });
    })();
    const quarters = [];
    for (let y = firstQ.y, q = firstQ.q; quarters.length < opt.quarters; ) {
      const start = y + "-" + pad((q - 1) * 3 + 1) + "-01";
      if (start > due) break;
      quarters.push({ y: y, q: q, end: quarterEnd(y, q) < due ? quarterEnd(y, q) : due, last: quarterEnd(y, q) >= due });
      if (quarterEnd(y, q) >= due) break;
      if (q === 4) { y++; q = 1; } else q++;
    }
    if (!quarters.length) quarters.push({ y: Number(due.slice(0, 4)), q: quarterOf(due), end: due, last: true });

    // ---- the pieces of each level, by what the goal measures
    function figureLine(day) { return m.kind === "number" || m.kind === "percent" ? figureOn(m, today, due, day) : null; }
    function target(day, lastOne) { return lastOne ? m.target : figureLine(day); }
    const msLeft = m.kind === "milestones" ? m.milestones.filter(function (x) { return !x.done; }) : [];
    function msIn(from, to) { return msLeft.filter(function (x) { return x.due && x.due >= from && x.due <= to; }); }
    function msNames(a) { return a.slice(0, 2).map(function (x) { return "“" + x.text + "”"; }).join(" and ") + (a.length > 2 ? " and " + (a.length - 2) + " more" : ""); }

    quarters.forEach(function (qq, i) {
      const from = qq.y + "-" + pad((qq.q - 1) * 3 + 1) + "-01", ms = msIn(from, qq.end), tv = target(qq.end, qq.last), label = "Q" + qq.q + " " + qq.y;
      let title, metric, criteria;
      if (m.kind === "milestones") {
        title = label + (ms.length ? ": finish " + msNames(ms) : qq.last ? ": reach “" + name + "”" : ": make steady progress");
        metric = ms.length ? ms.length + (ms.length === 1 ? " milestone" : " milestones") + " done" : "The next milestone is on track";
        criteria = ms.length ? "Done when " + msNames(ms) + (ms.length === 1 ? " is" : " are") + " finished by " + shortDate(qq.end) + "." : "Look at where you are and move the next milestone forward by " + shortDate(qq.end) + ".";
      } else {
        title = label + ": " + (qq.last ? "reach " : "get to ") + fmtVal(tv, m.unit);
        metric = fmtVal(tv, m.unit) + " by " + shortDate(qq.end);
        criteria = "Done when you are at " + fmtVal(tv, m.unit) + " or more" + (m.target < m.current ? " (or lower)" : "") + " by " + shortDate(qq.end) + ".";
      }
      ops.push({ op: "node.create", ref: ref("q", i), nodeType: "priority", title: oneLine(title, 140), criteria: oneLine(criteria, 500), successMetric: oneLine(metric, 140), parent: null, goal: gref, year: qq.y, quarter: qq.q, due: qq.end, why: "A step toward " + name + " with its own deadline." });
    });

    // ---- months: the next few, inside the quarters above
    const months = [];
    for (let k = 0, y = Number(today.slice(0, 4)), mo = Number(today.slice(5, 7)); months.length < opt.months && k < 24; k++) {
      const end = lastOfMonth(y, mo), skip = k === 0 && dayNo(end) - dayNo(today) < 10;
      const qi = quarters.findIndex(function (qq) { return qq.y === y && qq.q === Math.ceil(mo / 3); });
      if (!skip && qi !== -1 && (y + "-" + pad(mo) + "-01") <= due) months.push({ y: y, mo: mo, end: end < due ? end : due, last: end >= due, qi: qi, key: y + "-" + pad(mo) });
      if (mo === 12) { y++; mo = 1; } else mo++;
      if ((y + "-" + pad(mo) + "-01") > due) break;
    }
    months.forEach(function (mm, i) {
      const first = mm.key + "-01", ms = msIn(first, mm.end), tv = target(mm.end, mm.last);
      let title, metric;
      if (m.kind === "milestones") { title = MON3[mm.mo - 1] + ": " + (ms.length ? "finish " + msNames(ms) : mm.last ? "reach “" + name + "”" : "keep the next milestone moving"); metric = ms.length ? ms.length + " milestone" + (ms.length === 1 ? "" : "s") + " done" : "Progress on the next milestone"; }
      else { title = MONTHS[mm.mo - 1] + ": " + (mm.last ? "reach " : "get to ") + fmtVal(tv, m.unit); metric = fmtVal(tv, m.unit) + " by " + shortDate(mm.end); }
      ops.push({ op: "node.create", ref: ref("m", i), nodeType: "milestone", title: oneLine(title, 140), criteria: "", successMetric: oneLine(metric, 140), parent: ref("q", mm.qi), goal: gref, month: mm.key, due: mm.end, why: "This month's share of " + quarterLabel(quarters[mm.qi]) + "." });
    });

    // ---- weeks and days
    const wd0 = weekday(today), firstMonday = wd0 === 6 || wd0 === 0 ? addDays(mondayOf(today), 7) : mondayOf(today);     // from the weekend on, the plan starts next Monday
    const weeks = [];
    for (let i = 0; i < opt.weeks; i++) { const ws = addDays(firstMonday, 7 * i); if (ws <= due) weeks.push(ws); }
    const checkDay = opt.days.slice().sort(function (a, b) { return ((a + 6) % 7) - ((b + 6) % 7); }).pop();
    let taskN = 0;
    weeks.forEach(function (ws, i) {
      const thu = addDays(ws, 3), monthKey = thu.slice(0, 7), mi = months.findIndex(function (mm) { return mm.key === monthKey; });
      const qi = quarters.findIndex(function (qq) { return qq.y === Number(thu.slice(0, 4)) && qq.q === quarterOf(thu); });
      const parent = mi !== -1 ? ref("m", mi) : qi !== -1 ? ref("q", qi) : null;
      const weekEnd = addDays(ws, 6), end = weekEnd < due ? weekEnd : due, msW = msIn(ws, weekEnd);
      let title; const steps = [];
      if (m.kind === "milestones") title = msW.length ? "Finish " + msNames(msW) : "Work on " + name + ": " + opt.sessionsPerWeek + (opt.sessionsPerWeek === 1 ? " focused session" : " focused sessions");
      else {
        // the step for the week is worked out on its own scale, so a small step does not round away to nothing
        const toGo = Math.max(1, Math.ceil((dayNo(due) - dayNo(ws)) / 7)), inc = nice((m.target - m.current) / toGo, (m.target - m.current) / toGo);
        title = inc === 0 ? "Keep " + name + " steady this week" : (inc > 0 ? "Add about " : "Take off about ") + fmtVal(Math.abs(inc), m.unit) + " this week, to about " + fmtVal(nice(m.current + inc * (i + 1), (m.target - m.current) / toGo), m.unit) + " by " + shortDate(end);
      }
      steps.push("Do " + opt.sessionsPerWeek + (opt.sessionsPerWeek === 1 ? " focused session" : " focused sessions") + " of " + opt.sessionMin + " minutes");
      steps.push("Write down where you are now");
      ops.push({ op: "weekgoal.create", ref: ref("w", i), weekStart: ws, title: oneLine(title, 140), parent: parent, goal: gref, steps: steps, why: "This week's step toward " + name + "." });
      // the work sessions: spread over the days of that week that can still be used (this week may have only a few left)
      const open = opt.days.filter(function (wd) { const d = addDays(ws, (wd + 6) % 7); return d >= today && d <= due; });
      const picks = spread(open, opt.sessionsPerWeek);
      picks.forEach(function (wd, k) {
        const date = addDays(ws, (wd + 6) % 7);
        taskN++;
        ops.push({ op: "task.create", ref: ref("t", taskN), text: oneLine("Focused session: " + name + (picks.length > 1 ? " (" + (k + 1) + " of " + picks.length + ")" : ""), 140), date: date, durationMin: opt.sessionMin, priority: g.priority === "high" ? "high" : g.priority === "low" ? "low" : "medium", energy: "deep", goal: gref, parent: ref("w", i), why: "Focused time is how " + name + " moves." });
      });
      // the check of where you are
      const cd = addDays(ws, (checkDay + 6) % 7);
      if (cd >= today && cd <= due) { taskN++; ops.push({ op: "task.create", ref: ref("t", taskN), text: oneLine("Check where you are on " + name, 140), date: cd, durationMin: 10, priority: "medium", energy: "light", goal: gref, parent: ref("w", i), why: "Writing down where you are keeps the plan true." }); }
    });
    // milestones that fall due soon get their own task
    const soon = addDays(today, opt.weeks * 7 + 14);
    msLeft.filter(function (x) { return x.due && x.due >= today && x.due <= soon; }).slice(0, 4).forEach(function (x) {
      const date = addDays(x.due, -3) >= today ? addDays(x.due, -3) : x.due;
      taskN++;
      ops.push({ op: "task.create", ref: ref("t", taskN), text: oneLine("Finish milestone: " + x.text, 140), date: date, durationMin: 45, priority: "high", energy: "moderate", goal: gref, why: "It is due " + shortDate(x.due) + "." });
    });

    // ---- a habit
    const hdays = opt.days.slice();
    ops.push({ op: "habit.create", ref: "h1", name: oneLine("Look at " + name, 60), durationMin: 5, days: hdays.length === 7 ? null : hdays, goal: gref, why: "Five minutes with the goal each day keeps it in view." });

    // ---- the roadmap, a year at a time, for goals longer than a year
    const roadmap = [];
    if (dayNo(due) - dayNo(today) > 400) {
      const endsSoon = dayNo(today.slice(0, 4) + "-12-31") - dayNo(today) < 60;       // the rest of this year is too short to be "Year 1"
      for (let y = Number(today.slice(0, 4)) + (endsSoon ? 1 : 0), n = 0; y <= Number(due.slice(0, 4)) && n < 24; y++, n++) {
        const end = y + "-12-31" < due ? y + "-12-31" : due, v = m.kind === "milestones" ? null : (end >= due ? m.target : figureOn(m, today, due, end));
        const ms = m.kind === "milestones" ? msIn(y + "-01-01", end) : [];
        roadmap.push({ label: end >= due ? "Year " + (n + 1) + " (goal date)" : "Year " + (n + 1), period: String(y), outcome: oneLine(m.kind === "milestones" ? (ms.length ? "Finish " + msNames(ms) : "Keep the next milestones moving") : (end >= due ? "Reach " : "Be at ") + fmtVal(v, m.unit) + " by " + shortDate(end), 200) });
      }
    }

    const counts = { quarterly: quarters.length, monthly: months.length, weekly: weeks.length, tasks: taskN, habits: 1 };
    return {
      ok: true, summary: oneLine("A plan for “" + name + "” to " + shortDate(due) + ": " + counts.quarterly + (counts.quarterly === 1 ? " quarterly goal" : " quarterly goals") + ", " + counts.monthly + (counts.monthly === 1 ? " monthly goal" : " monthly goals") + ", " + counts.weekly + (counts.weekly === 1 ? " weekly goal" : " weekly goals") + ", " + counts.tasks + (counts.tasks === 1 ? " task" : " tasks") + " and a habit.", 500),
      notes: notes, roadmap: roadmap, ops: ops, questions: [], stats: counts, measure: m.kind
    };
  }
  function quarterLabel(q) { return q ? "Q" + q.q + " " + q.y : "the quarter"; }
  function dayNames(days) { const n = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"]; return days.length === 7 ? "any day" : days.length === 5 && days.join("") === "12345" ? "weekdays" : days.map(function (d) { return n[d]; }).join(", "); }
  // `count` days spread evenly across the days that can be planned (Mon-Fri, 3 -> Mon, Wed, Fri). Weekday numbers, 0 = Sunday, Monday first.
  function spread(days, count) {
    const order = days.slice().sort(function (a, b) { return ((a + 6) % 7) - ((b + 6) % 7); });
    if (count >= order.length) return order;
    if (count === 1) return [order[Math.floor((order.length - 1) / 2)]];
    const out = [];
    for (let i = 0; i < count; i++) out.push(order[Math.round(i * (order.length - 1) / (count - 1))]);
    return out.filter(function (d, i, a) { return a.indexOf(d) === i; });
  }

  /* ---------------- progress against the plan ---------------- */

  // Is progress ahead of, level with or behind the share of time that has passed? -> { state: "behind"|"ahead"|"level"|"unknown", expected, actual, gap, text }
  function drift(goal, today, actualPct) {
    const g = isObj(goal) ? goal : {};
    if (!isDate(today) || !isDate(g.targetDate) || typeof actualPct !== "number" || !Number.isFinite(actualPct)) return { state: "unknown", text: "" };
    const startMs = typeof g.createdAt === "number" ? g.createdAt : 0, start = startMs ? new Date(startMs).toISOString().slice(0, 10) : today;
    const from = isDate(start) && start < today ? start : today, total = dayNo(g.targetDate) - dayNo(from), gone = dayNo(today) - dayNo(from);
    if (total <= 0 || gone < 14) return { state: "unknown", text: "" };          // too early to say anything
    const expected = Math.round(100 * Math.max(0, Math.min(1, gone / total))), gap = Math.round(actualPct) - expected;
    const state = gap <= -10 ? "behind" : gap >= 10 ? "ahead" : "level";
    return { state: state, expected: expected, actual: Math.round(actualPct), gap: gap,
      text: state === "behind" ? "You are about " + Math.abs(gap) + "% behind the share of time that has passed (" + Math.round(actualPct) + "% done, " + expected + "% of the time used)." : state === "ahead" ? "You are about " + gap + "% ahead of the share of time that has passed (" + Math.round(actualPct) + "% done, " + expected + "% of the time used)." : "You are on pace (" + Math.round(actualPct) + "% done, " + expected + "% of the time used)." };
  }

  /* ---------------- replan ---------------- */

  // state: { nodes, weeks, tasks } (the records as they are now). A node or weekly goal is JARVIS's to adjust when it has an `ai` mark, belongs to this goal,
  // is not locked and is not done. -> same shape as generate(): ops are node.retarget / weekgoal.update / weekgoal.create / task.create, plus a note
  // for every locked one that was left alone. { ok, summary, notes, ops, kept: [{ title, why }] }
  function replan(goal, state, o) {
    const st = isObj(state) ? state : {}, today = isDate(o && o.today) ? o.today : "";
    const fresh = generate(goal, o);
    if (!fresh.ok) return fresh;
    const g = goal, nodes = list(st.nodes).filter(function (n) { return isObj(n) && !n.deletedAt && n.status !== "dropped" && n.smartGoalId === g.id; });
    const ops = [], kept = [];
    const refToNode = {};            // new plan item ref -> the existing plan item it lines up with
    function mine(n) { return !!n.ai; }
    // The planner remembers how it left each item (ai.sig). One that reads differently now was changed by you, so it stays as you wrote it.
    function sigOfNode(n) { return [n.title || "", n.due || "", n.successMetric || ""].join("|"); }
    function editedByYou(x, now) { return !!(x.ai && x.ai.sig !== undefined && x.ai.sig !== now); }
    // plan items: line up by quarter or month
    fresh.ops.forEach(function (op) {
      if (op.op !== "node.create") return;
      const found = nodes.filter(function (n) { return n.type === op.nodeType && (op.nodeType === "priority" ? n.year === op.year && n.quarter === op.quarter : n.month === op.month); })[0];
      if (!found) return;
      refToNode[op.ref] = found;
      if (!mine(found)) return;                                              // one you made yourself is yours: not touched
      if (found.locked) { kept.push({ title: found.title, why: "locked" }); ops.push({ op: "node.retarget", id: found.id, title: op.title, successMetric: op.successMetric, due: op.due, why: "Locked, so it stays as it is." }); return; }
      if (editedByYou(found, sigOfNode(found))) { kept.push({ title: found.title, why: "edited" }); return; }
      if (found.doneAt || found.status === "done") return;
      if (found.title === op.title && (found.successMetric || "") === (op.successMetric || "") && (found.due || "") === (op.due || "")) return;
      ops.push({ op: "node.retarget", id: found.id, title: op.title, successMetric: op.successMetric, due: op.due, why: "Worked out again from where you are now." });
    });
    // plan items for periods the old plan did not reach
    fresh.ops.forEach(function (op) {
      if (op.op !== "node.create" || refToNode[op.ref]) return;
      const parent = op.parent ? (refToNode[op.parent] && refToNode[op.parent].id ? refToNode[op.parent].id : "n_" + op.parent) : null;
      ops.push(Object.assign({}, op, { parent: parent, ref: "n_" + op.ref }));
    });
    // weekly goals: line up by week, among the ones JARVIS made for this goal
    const weekOps = fresh.ops.filter(function (op) { return op.op === "weekgoal.create"; });
    const weekRef = {};
    weekOps.forEach(function (op) {
      const rec = list(st.weeks).filter(function (w) { return isObj(w) && !w.deletedAt && (w.weekStart === op.weekStart || w.id === "wk_" + op.weekStart); })[0];
      const found = rec ? list(rec.goals).filter(function (x) { return isObj(x) && x.ai && x.goalId === g.id; })[0] : null;
      if (found) {
        weekRef[op.ref] = found.id;
        if (found.locked) { kept.push({ title: found.title, why: "locked" }); ops.push({ op: "weekgoal.update", id: found.id, title: op.title, why: "Locked, so it stays as it is." }); return; }
        if (found.done) return;
        if (editedByYou(found, sigOfNode({ title: found.title }))) { kept.push({ title: found.title, why: "edited" }); return; }
        if (found.title !== op.title) ops.push({ op: "weekgoal.update", id: found.id, title: op.title, why: "Worked out again from where you are now." });
      } else {
        const parent = op.parent && refToNode[op.parent] && refToNode[op.parent].id ? refToNode[op.parent].id : (op.parent ? "n_" + op.parent : null);
        ops.push(Object.assign({}, op, { parent: parent, ref: "n_" + op.ref }));
      }
    });
    // the tasks are the same each week, so the ones that already exist are recognised as duplicates when the review is built; new weeks get theirs
    fresh.ops.forEach(function (op) {
      if (op.op !== "task.create") return;
      const parent = op.parent ? (weekRef[op.parent] || "n_" + op.parent) : undefined;
      const rec = Object.assign({}, op, { ref: "n_" + op.ref });
      if (parent) rec.parent = parent; else delete rec.parent;
      ops.push(rec);
    });
    const notes = ["Worked out again from where you are now" + (fresh.measure === "number" ? " (" + fmtVal(measureOf(g).current, measureOf(g).unit) + ")" : "") + ". Locked items, finished items and anything you made yourself are not changed."]
      .concat(fresh.notes.filter(function (n) { return /starting number|no number/.test(n); }));
    const changed = ops.filter(function (x) { return x.op === "node.retarget" || x.op === "weekgoal.update"; }).length, added = ops.length - changed;
    return { ok: true, summary: oneLine("Adjusted plan for “" + shortName(g) + "”: " + changed + (changed === 1 ? " change" : " changes") + " to what JARVIS made earlier and " + added + " new " + (added === 1 ? "item" : "items") + ".", 500), notes: notes, ops: ops, questions: [], roadmap: fresh.roadmap, kept: kept, measure: fresh.measure };
  }

  return { DEFAULTS: DEFAULTS, LIMITS: LIMITS, options: options, measureOf: measureOf, generate: generate, replan: replan, drift: drift, spread: spread, nice: nice, fmtVal: fmtVal, figureOn: figureOn };
});
