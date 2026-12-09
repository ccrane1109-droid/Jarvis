/* ==========================================================================
   JARVIS — Goals: the rules behind the Goals dashboard (pure functions; no page, storage or network, so they can be tested
   outside the browser).

   A goal is a record in jarvisGoals (Habits > Progress > Goals). Records made before the dashboard are read exactly as they were saved;
   everything new is an optional field with a default, so nothing is rewritten or lost:

     id, name, description, category, targetDate, createdAt     as before
     hasNumericTarget, startValue*, currentValue, targetValue, unit, manualProgressPct, completed
     trackMode*     "milestones" | "numeric" | "manual". Old goals without it are "numeric" if they had a numeric target and "manual"
                    otherwise, so their progress is never recalculated behind your back.
     priority*      "high" | "medium" | "low" (medium when missing): how much it matters, chosen by you
     milestones     [ { id, text, done, due*, taskId*, doneAt* } ]   (older ones only had id, text, done)
     completedAt*, updatedAt*                                          (* = new, optional)

   SMART goals (made in the guided form, see smart-goal-logic.js) add more optional fields, all kept exactly as saved:
     startDate*      the day the goal starts (the pace is measured from it; older goals use the day they were made)
     framework*      the answers to the SMART questions and the approved statement (smart-goal-logic.js)
     metrics*        [ { id, name, kind: "number" | "money" | "percent" | "recurring", unit, start, current, target, weight 1-5, habitId*, history: [ { date, value } ] } ]
                     trackMode "metrics": one goal can have several. A metric with no starting number yet is left out of the progress and asked about
     milestones      the goal's CHECKPOINTS: the same list as before, each may also have requirement (how you know it is done), priority, dependsOn (ids of
                     checkpoints that come first), steps, note, phase
     history*, notes*, obstacles*, reviews*, assumptions*, dismissed*   the dashboard's records (see smart-progress-logic.js)

   Progress of a goal with metrics is the weighted average of its metrics and of its checkpoints (all checkpoints count as one part, weighted like three
   metrics). Finished tasks are never counted by themselves: a task counts only through the checkpoint it is linked to.

   A milestone can have one task (taskId, a task in the To-Do list / Calendar). While the task exists, the milestone is done exactly when
   the task is: the task is the one source of truth, so completing it in the Calendar completes the milestone and there is nothing to
   keep in step. Nothing here ever changes progress by itself: milestone progress is counted from milestones, and numeric and manual
   progress change only when you change them.
   ========================================================================== */

(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.JarvisGoalsLogic = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const CATEGORIES = [["business", "Business"], ["finances", "Finances"], ["education", "Education"], ["faith", "Faith"], ["health", "Health"], ["skills", "Skills"], ["personal-development", "Personal Development"], ["lifestyle", "Lifestyle"]];
  // Goals saved before the longer list keep their words; these older names (and the AI's) land on the same chips.
  const CATEGORY_ALIAS = { learning: "education", personal: "personal-development", "personal development": "personal-development", finance: "finances", financial: "finances", money: "finances", school: "education", study: "education", spiritual: "faith", fitness: "health" };
  const MODES = ["milestones", "numeric", "manual", "metrics"];
  const METRIC_KINDS = ["number", "money", "percent", "recurring"];
  const METRIC_LIMIT = 8, METRIC_HISTORY = 120, CHECKPOINT_WEIGHT = 3;
  const PRIORITIES = ["high", "medium", "low"];
  const NAME_MAX = 80, CAT_MAX = 40, MS_MAX = 80, DESC_MAX = 500, SOON_DAYS = 14, SOON_STEP_DAYS = 7, MS_LIMIT = 60;

  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function str(v, max) { return String(v === undefined || v === null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max || 1000); }
  function isDate(d) { return typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d + "T12:00:00Z")); }
  function num(v, d) { const n = typeof v === "number" ? v : (typeof v === "string" && v.trim() !== "" ? Number(v) : NaN); return isFinite(n) ? n : (d === undefined ? 0 : d); }
  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
  function dayNo(d) { return Math.round(Date.parse(d + "T00:00:00Z") / 86400000); }
  function diffDays(a, b) { return dayNo(b) - dayNo(a); }
  function addDays(d, n) { return new Date((dayNo(d) + n) * 86400000).toISOString().slice(0, 10); }
  function live(goals) { return (Array.isArray(goals) ? goals : []).filter(function (g) { return isObj(g) && typeof g.id === "string" && g.id; }); }
  function rankOf(p) { return p === "high" ? 0 : p === "low" ? 2 : 1; }
  function priorityOf(g) { return PRIORITIES.indexOf(g && g.priority) !== -1 ? g.priority : "medium"; }

  /* ---------------- reading a goal ---------------- */

  function mode(g) {
    if (g && MODES.indexOf(g.trackMode) !== -1) return g.trackMode;
    return g && g.hasNumericTarget ? "numeric" : "manual";
  }
  function milestones(g) {
    return (g && Array.isArray(g.milestones) ? g.milestones : []).filter(function (m) { return isObj(m) && typeof m.id === "string" && m.id; }).map(function (m) {
      return { id: m.id, text: str(m.text, MS_MAX), done: !!m.done, due: isDate(m.due) ? m.due : "", taskId: typeof m.taskId === "string" ? m.taskId : "", doneAt: typeof m.doneAt === "number" ? m.doneAt : 0,
        requirement: str(m.requirement, 200), priority: PRIORITIES.indexOf(m.priority) !== -1 ? m.priority : "", dependsOn: Array.isArray(m.dependsOn) ? m.dependsOn.filter(function (d) { return typeof d === "string" && d && d !== m.id; }).slice(0, 8) : [],
        steps: Array.isArray(m.steps) ? m.steps.map(function (x) { return str(x, 140); }).filter(Boolean).slice(0, 10) : [], note: str(m.note, 300), phase: str(m.phase, 60), basis: m.basis === "assumed" || m.basis === "ai" ? m.basis : "you" };
    });
  }
  // The day the goal starts: the start date you gave, else the day it was made.
  function startOf(g) {
    if (g && isDate(g.startDate)) return g.startDate;
    return g && typeof g.createdAt === "number" && g.createdAt > 0 ? new Date(g.createdAt).toISOString().slice(0, 10) : "";
  }

  /* ---------------- metrics (a goal can have several) ---------------- */

  // Where a metric's number comes from, when JARVIS reads it from another section instead of you typing it:
  //   tasks     points earned by the tasks you assigned to the goal (goal-sources-logic.js)
  //   workout   your best set of one exercise in your workout records ("heaviest" working set, or "e1rm" the estimated one-rep max)
  //   reading   the current page of one book (its total pages is the target when you gave none)
  // -> { type, exerciseId?, measure?, bookId?, auto? } or null (you enter it yourself; a recurring metric may follow a habit instead: habitId)
  function readSource(s) {
    if (!isObj(s)) return null;
    if (s.type === "tasks") return { type: "tasks", auto: s.auto !== false };
    if (s.type === "workout" && typeof s.exerciseId === "string" && s.exerciseId) return { type: "workout", exerciseId: s.exerciseId.slice(0, 80), measure: s.measure === "e1rm" ? "e1rm" : "heaviest" };
    if (s.type === "reading" && typeof s.bookId === "string" && s.bookId) return { type: "reading", bookId: s.bookId.slice(0, 80) };
    return null;
  }
  function metrics(g) {
    return (g && Array.isArray(g.metrics) ? g.metrics : []).filter(function (m) { return isObj(m) && typeof m.id === "string" && m.id; }).slice(0, METRIC_LIMIT).map(function (m) {
      const kind = METRIC_KINDS.indexOf(m.kind) !== -1 ? m.kind : "number", known = !(m.start === undefined || m.start === null || m.start === "") || kind === "recurring" || kind === "percent";
      const start = kind === "recurring" ? 0 : num(m.start, 0), target = num(m.target, 0), src = readSource(m.source);
      const known2 = known || !!(src && src.type === "tasks");
      return { source: src, waiting: !!src && (src.type === "tasks" || src.type === "reading") && target <= 0, id: m.id, name: str(m.name, 60), kind: kind, unit: kind === "money" ? (str(m.unit, 4) || "$") : kind === "percent" ? "%" : kind === "recurring" ? str(m.unit, 20) || "times" : str(m.unit, 20),
        start: start, current: m.current === undefined || m.current === null || m.current === "" ? start : num(m.current, start), target: target, startKnown: known2,
        weight: clamp(Math.round(num(m.weight, 1)), 1, 5), habitId: typeof m.habitId === "string" ? m.habitId : "", period: m.period === "week" || m.period === "month" ? m.period : "", perPeriod: Math.max(0, num(m.perPeriod, 0)),
        history: Array.isArray(m.history) ? m.history.filter(function (h) { return isObj(h) && isDate(h.date) && isFinite(Number(h.value)); }).slice(-METRIC_HISTORY).map(function (h) { return { date: h.date, value: Number(h.value) }; }) : [] };
    });
  }
  // 0..100, or null while the starting number is not known (a progress made from a guessed start would be a made-up figure).
  function metricPct(m) {
    if (!m.startKnown || m.waiting) return null;
    const span = m.target - m.start;
    if (span === 0) return m.current === m.target ? 100 : 0;
    return clamp(Math.round(100 * (m.current - m.start) / span), 0, 100);
  }
  function metricReached(m) { const span = m.target - m.start; return m.startKnown && !m.waiting && (span === 0 ? m.current === m.target : span > 0 ? m.current >= m.target : m.current <= m.target); }
  function taskOf(tasks, id) { if (!id || !Array.isArray(tasks)) return null; for (let i = 0; i < tasks.length; i++) if (tasks[i] && tasks[i].id === id) return tasks[i]; return null; }
  // A milestone with a live task is done when that task is; otherwise it is done when it was ticked.
  function milestoneDone(m, tasks) { const t = taskOf(tasks, m.taskId); return t ? !!t.completed : !!m.done; }

  // -> { mode, pct, done, total, start, current, target, remaining, unit, reached }
  function progress(g, tasks) {
    const md = mode(g), out = { mode: md, pct: 0, done: 0, total: 0, start: 0, current: 0, target: 0, remaining: 0, unit: str(g && g.unit, 20), reached: false };
    if (md === "metrics") {
      const ms = metrics(g), cps = milestones(g), comps = [];
      out.metrics = ms.map(function (m) { const pct = metricPct(m); if (pct !== null) comps.push({ w: m.weight, pct: pct }); return { id: m.id, name: m.name, kind: m.kind, unit: m.unit, start: m.start, current: m.current, target: m.target, pct: pct, reached: metricReached(m), needsStart: !m.startKnown, waiting: m.waiting, source: m.source, weight: m.weight }; });
      out.total = cps.length; out.done = cps.filter(function (m) { return milestoneDone(m, tasks); }).length;
      if (cps.length) comps.push({ w: CHECKPOINT_WEIGHT, pct: Math.round(100 * out.done / cps.length) });
      const wsum = comps.reduce(function (a, c) { return a + c.w; }, 0);
      out.pct = wsum ? clamp(Math.round(comps.reduce(function (a, c) { return a + c.w * c.pct; }, 0) / wsum), 0, 100) : 0;
      out.reached = comps.length > 0 && out.metrics.every(function (m) { return m.needsStart || m.waiting || m.reached; }) && (!cps.length || out.done === cps.length) && !out.metrics.some(function (m) { return m.needsStart; });
      out.needsStart = out.metrics.filter(function (m) { return m.needsStart; }).length;
    } else if (md === "milestones") {
      const ms = milestones(g);
      out.total = ms.length; out.done = ms.filter(function (m) { return milestoneDone(m, tasks); }).length;
      out.pct = out.total ? Math.round(100 * out.done / out.total) : 0;
      out.reached = out.total > 0 && out.done === out.total;
    } else if (md === "numeric") {
      out.start = num(g.startValue, 0); out.current = num(g.currentValue, 0); out.target = num(g.targetValue, 0);
      const span = out.target - out.start;
      if (span === 0) out.pct = clamp(Math.round(num(g.manualProgressPct, 0)), 0, 100);
      else out.pct = clamp(Math.round(100 * (out.current - out.start) / span), 0, 100);
      out.remaining = span >= 0 ? Math.max(0, out.target - out.current) : Math.max(0, out.current - out.target);
      out.reached = span !== 0 && (span > 0 ? out.current >= out.target : out.current <= out.target);
    } else {
      out.pct = clamp(Math.round(num(g && g.manualProgressPct, 0)), 0, 100);
      out.reached = out.pct >= 100;
    }
    if (g && g.completed) out.pct = 100;
    return out;
  }

  /* ---------------- dates and wording ---------------- */

  // -> { days, tone: "none" | "overdue" | "soon" | "later", text }
  function dueInfo(date, today) {
    if (!isDate(date) || !isDate(today)) return { days: null, tone: "none", text: "No target date" };
    const n = diffDays(today, date);
    if (n < 0) return { days: n, tone: "overdue", text: n === -1 ? "Overdue by 1 day" : "Overdue by " + (-n) + " days" };
    if (n === 0) return { days: 0, tone: "soon", text: "Due today" };
    if (n === 1) return { days: 1, tone: "soon", text: "Due tomorrow" };
    const tone = n <= SOON_DAYS ? "soon" : "later";
    return { days: n, tone: tone, text: n <= 60 ? "Due in " + n + " days" : "Due in " + Math.round(n / 30) + " months" };
  }

  /* ---------------- categories and the list ---------------- */

  // The chip a category belongs to: one of the eight standard keys, "c:<slug>" for a category you typed yourself, "other" for none.
  function categoryKey(cat) {
    const c = str(cat, CAT_MAX).toLowerCase();
    if (!c) return "other";
    for (let i = 0; i < CATEGORIES.length; i++) if (CATEGORIES[i][0] === c || CATEGORIES[i][1].toLowerCase() === c) return CATEGORIES[i][0];
    if (CATEGORY_ALIAS[c]) return CATEGORY_ALIAS[c];
    return "c:" + (c.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30) || "x");
  }
  // What to call it: the standard name, or exactly what you typed for your own category.
  function categoryLabel(cat) {
    const k = categoryKey(cat);
    for (let i = 0; i < CATEGORIES.length; i++) if (CATEGORIES[i][0] === k) return CATEGORIES[i][1];
    return k === "other" ? "" : str(cat, CAT_MAX);
  }
  // The filter chips: All Goals, then every category some goal has (the standard ones in their order, your own after them), "Other" for goals with none.
  // -> [ { key, label, count } ]
  function chips(goals) {
    const list = live(goals), count = {}, own = {};
    list.forEach(function (g) { const k = categoryKey(g.category); count[k] = (count[k] || 0) + 1; if (k.indexOf("c:") === 0 && !own[k]) own[k] = str(g.category, CAT_MAX); });
    const out = [{ key: "all", label: "All Goals", count: list.length }];
    CATEGORIES.forEach(function (c) { if (count[c[0]]) out.push({ key: c[0], label: c[1], count: count[c[0]] }); });
    Object.keys(own).sort().forEach(function (k) { out.push({ key: k, label: own[k], count: count[k] }); });
    if (count.other) out.push({ key: "other", label: "Other", count: count.other });
    return out;
  }
  function filter(goals, key) { return live(goals).filter(function (g) { return !key || key === "all" || categoryKey(g.category) === key; }); }
  // Active goals first (soonest target date first, then the ones you marked more important), finished ones last (latest first).
  function order(goals) {
    const arr = live(goals).map(function (g, i) { return { g: g, i: i }; });
    arr.sort(function (a, b) {
      const ca = a.g.completed ? 1 : 0, cb = b.g.completed ? 1 : 0;
      if (ca !== cb) return ca - cb;
      if (ca) return (b.g.completedAt || b.g.createdAt || 0) - (a.g.completedAt || a.g.createdAt || 0) || a.i - b.i;
      const da = isDate(a.g.targetDate) ? a.g.targetDate : "9999", db = isDate(b.g.targetDate) ? b.g.targetDate : "9999";
      return da < db ? -1 : da > db ? 1 : rankOf(priorityOf(a.g)) - rankOf(priorityOf(b.g)) || a.i - b.i;
    });
    return arr.map(function (x) { return x.g; });
  }

  /* ---------------- the four numbers on top ---------------- */

  // -> { active, completed, dueSoon, overdue, overall (the average progress of the active goals, or null with none) }
  function stats(goals, tasks, today) {
    const list = live(goals), active = list.filter(function (g) { return !g.completed; });
    let soon = 0, over = 0, sum = 0;
    active.forEach(function (g) {
      sum += progress(g, tasks).pct;
      if (isDate(g.targetDate) && isDate(today)) { const n = diffDays(today, g.targetDate); if (n < 0) over++; if (n <= SOON_DAYS) soon++; }
    });
    return { active: active.length, completed: list.length - active.length, dueSoon: soon, overdue: over, overall: active.length ? Math.round(sum / active.length) : null };
  }

  /* ---------------- what to do next ---------------- */

  // Every open step of every active goal: its unfinished milestones, and its open tasks that are not a milestone's own task.
  // Ranked by how soon it is due (overdue, then within a week, then later, then undated), and inside each of those by how much
  // you said the goal (or task) matters, then by date. Reading this changes nothing.
  // -> [ { key, kind: "milestone" | "task", goalId, goalName, milestoneId, taskId, title, due, scheduled, tier, overdue, onToday, priority } ]
  function steps(goals, tasks, today) {
    const out = [], claimed = {}, list = Array.isArray(tasks) ? tasks : [];
    live(goals).forEach(function (g) { milestones(g).forEach(function (m) { if (m.taskId && taskOf(list, m.taskId)) claimed[m.taskId] = true; }); });
    live(goals).forEach(function (g, gi) {
      if (g.completed) return;
      const gp = priorityOf(g);
      milestones(g).forEach(function (m, mi) {
        if (milestoneDone(m, list)) return;
        const t = taskOf(list, m.taskId), date = m.due || (t && isDate(t.date) ? t.date : "");
        out.push({ key: "ms:" + g.id + ":" + m.id, kind: "milestone", goalId: g.id, goalName: str(g.name, NAME_MAX), milestoneId: m.id, taskId: t ? t.id : "", title: m.text, due: date, scheduled: t && isDate(t.date) ? t.date : "", priority: gp, gi: gi, mi: mi });
      });
      list.forEach(function (t, ti) {
        if (!t || t.goalId !== g.id || t.completed || claimed[t.id]) return;
        const tp = PRIORITIES.indexOf(t.priority) !== -1 ? t.priority : "medium";
        out.push({ key: "task:" + t.id, kind: "task", goalId: g.id, goalName: str(g.name, NAME_MAX), milestoneId: "", taskId: t.id, title: str(t.text, 140), due: isDate(t.date) ? t.date : "", scheduled: isDate(t.date) ? t.date : "", priority: rankOf(tp) < rankOf(gp) ? tp : gp, gi: gi, mi: 1000 + ti });
      });
    });
    out.forEach(function (s) {
      const n = isDate(s.due) && isDate(today) ? diffDays(today, s.due) : null;
      s.overdue = n !== null && n < 0;
      s.tier = n === null ? 3 : n < 0 ? 0 : n <= SOON_STEP_DAYS ? 1 : 2;
      s.onToday = s.scheduled === today;
    });
    out.sort(function (a, b) {
      if (a.tier !== b.tier) return a.tier - b.tier;
      const pa = rankOf(a.priority), pb = rankOf(b.priority);
      if (pa !== pb) return pa - pb;
      const da = a.due || "9999", db = b.due || "9999";
      return da < db ? -1 : da > db ? 1 : a.gi - b.gi || a.mi - b.mi;
    });
    return out;
  }
  function nextFor(list, goalId) { for (let i = 0; i < list.length; i++) if (list[i].goalId === goalId) return list[i]; return null; }

  /* ---------------- making and changing goals (each returns a new list; the old one is left alone) ---------------- */

  function validateInput(i, errors) {
    const f = {};
    f.name = str(i.name, NAME_MAX);
    if (!f.name) errors.name = "Give the goal a name.";
    f.description = String(i.description === undefined || i.description === null ? "" : i.description).replace(/\r\n?/g, "\n").trim().slice(0, DESC_MAX);
    f.category = str(i.category, CAT_MAX);
    if (i.targetDate !== undefined && i.targetDate !== "" && !isDate(i.targetDate)) errors.targetDate = "That isn't a date.";
    f.targetDate = isDate(i.targetDate) ? i.targetDate : "";
    f.priority = PRIORITIES.indexOf(i.priority) !== -1 ? i.priority : "medium";
    f.trackMode = MODES.indexOf(i.trackMode) !== -1 ? i.trackMode : "milestones";
    f.hasNumericTarget = f.trackMode === "numeric";
    // Only the fields of the chosen way of tracking are set here, so changing the way never wipes what was saved for another one.
    if (f.trackMode === "numeric") {
      const s = String(i.startValue === undefined || i.startValue === null ? "" : i.startValue).trim(), c = String(i.currentValue === undefined || i.currentValue === null ? "" : i.currentValue).trim(), t = String(i.targetValue === undefined || i.targetValue === null ? "" : i.targetValue).trim();
      f.unit = str(i.unit, 20);
      if (t === "" || !isFinite(Number(t))) errors.targetValue = "Enter the number you are aiming for.";
      if (s !== "" && !isFinite(Number(s))) errors.startValue = "Enter a number.";
      if (c !== "" && !isFinite(Number(c))) errors.currentValue = "Enter a number.";
      f.startValue = s === "" ? 0 : Number(s); f.targetValue = t === "" ? 0 : Number(t);
      f.currentValue = c === "" ? f.startValue : Number(c);
      if (!errors.targetValue && f.targetValue === f.startValue) errors.targetValue = "The target has to be different from the starting value.";
    } else if (f.trackMode === "manual") f.manualProgressPct = clamp(Math.round(num(i.manualProgressPct, 0)), 0, 100);
    return f;
  }
  function newMilestones(rows, ctx, keep) {
    const out = [], seen = {};
    (Array.isArray(rows) ? rows : []).forEach(function (r) {
      if (out.length >= MS_LIMIT) return;
      const row = isObj(r) ? r : { text: r }, text = str(row.text, MS_MAX);
      if (!text) return;
      const old = row.id && keep ? keep[row.id] : null;
      const id = old ? old.id : (ctx.makeId ? ctx.makeId("milestone") : "milestone_" + out.length + "_" + (ctx.now || 0));
      if (seen[id]) return; seen[id] = true;
      const m = Object.assign({}, old || {}, { id: id, text: text, done: old ? !!old.done : false });
      if (isDate(row.due)) m.due = row.due; else delete m.due;
      out.push(m);
    });
    return out;
  }
  // input: { name, description, category, targetDate, priority, trackMode, startValue, currentValue, targetValue, unit, manualProgressPct, milestones: [ { text, due } ] }
  // ctx: { now, makeId }. -> { ok, goals, goal } or { ok: false, goals, errors }
  function create(goals, input, ctx) {
    const c = ctx || {}, errors = {}, f = validateInput(isObj(input) ? input : {}, errors), list = Array.isArray(goals) ? goals : [];
    if (Object.keys(errors).length) return { ok: false, goals: list, errors: errors };
    const now = typeof c.now === "number" ? c.now : Date.now();
    const goal = Object.assign({ startValue: 0, currentValue: 0, targetValue: 0, unit: "", manualProgressPct: 0 }, f, { id: c.makeId ? c.makeId("goal") : "goal_" + now, completed: false, milestones: newMilestones(input.milestones, Object.assign({ now: now }, c)), createdAt: now, updatedAt: now });
    return { ok: true, goals: list.concat([goal]), goal: goal };
  }
  // Same fields; milestones listed in input.milestones keep their state (done, task) by id, new ones are added, ones left out are removed.
  // Without input.milestones the milestones are not touched. A goal's completed flag and its other saved fields are kept.
  function update(goals, id, input, ctx) {
    const c = ctx || {}, errors = {}, list = Array.isArray(goals) ? goals : [], cur = live(list).filter(function (g) { return g.id === id; })[0];
    if (!cur) return { ok: false, goals: list, errors: { name: "That goal isn't there any more." } };
    const f = validateInput(Object.assign({}, input), errors);
    if (Object.keys(errors).length) return { ok: false, goals: list, errors: errors };
    const now = typeof c.now === "number" ? c.now : Date.now();
    const next = Object.assign({}, cur, f, { updatedAt: now });
    if (priorityOf(cur) !== priorityOf(next)) next.priorityShift = { from: priorityOf(cur), to: priorityOf(next), at: now };
    if (Array.isArray(input.milestones)) {
      const keep = {}; milestones(cur).forEach(function (m) { keep[m.id] = (cur.milestones || []).filter(function (x) { return x && x.id === m.id; })[0]; });
      next.milestones = newMilestones(input.milestones, Object.assign({ now: now }, c), keep);
    }
    return { ok: true, goals: list.map(function (g) { return g === cur ? next : g; }), goal: next };
  }
  function patch(goals, id, fn) {
    const list = Array.isArray(goals) ? goals : [], cur = list.filter(function (g) { return isObj(g) && g.id === id; })[0];
    if (!cur) return { ok: false, goals: list };
    const next = fn(cur);
    return next ? { ok: true, goals: list.map(function (g) { return g === cur ? next : g; }), goal: next } : { ok: false, goals: list };
  }
  function setCompleted(goals, id, done, ctx) {
    const now = ctx && typeof ctx.now === "number" ? ctx.now : Date.now();
    return patch(goals, id, function (g) { const n = Object.assign({}, g, { completed: !!done, updatedAt: now }); if (done) n.completedAt = now; else delete n.completedAt; return n; });
  }
  // Numeric goals: the number you are at now. It never completes the goal for you (progress shows it; the Complete button is yours).
  function setCurrent(goals, id, value, ctx) {
    const v = String(value === undefined || value === null ? "" : value).trim(), now = ctx && typeof ctx.now === "number" ? ctx.now : Date.now();
    if (v === "" || !isFinite(Number(v))) return { ok: false, goals: goals, error: "Enter a number." };
    const r = patch(goals, id, function (g) { return mode(g) === "numeric" ? Object.assign({}, g, { currentValue: Number(v), updatedAt: now }) : null; });
    return r.ok ? r : { ok: false, goals: goals, error: "That goal isn't tracked with a number." };
  }
  // Manual goals: up or down by a step, from the percentage you set.
  function stepManual(goals, id, delta, ctx) {
    const now = ctx && typeof ctx.now === "number" ? ctx.now : Date.now();
    return patch(goals, id, function (g) { return mode(g) === "manual" ? Object.assign({}, g, { manualProgressPct: clamp(Math.round(num(g.manualProgressPct, 0)) + delta, 0, 100), updatedAt: now }) : null; });
  }
  // The Vision Board pictures that stand for a goal (up to four ids).
  function setImages(goals, id, ids, ctx) {
    const now = ctx && typeof ctx.now === "number" ? ctx.now : Date.now(), list = (Array.isArray(ids) ? ids : []).filter(function (x) { return typeof x === "string" && x; }).slice(0, 4);
    return patch(goals, id, function (g) { return Object.assign({}, g, { imageIds: list, updatedAt: now }); });
  }
  function setPriority(goals, id, p, ctx) {
    const now = ctx && typeof ctx.now === "number" ? ctx.now : Date.now();
    return patch(goals, id, function (g) { if (PRIORITIES.indexOf(p) === -1) return null; const n = Object.assign({}, g, { priority: p, updatedAt: now }); if (priorityOf(g) !== p) n.priorityShift = { from: priorityOf(g), to: p, at: now }; return n; });
  }

  /* ---------------- changing metrics and keeping a history ---------------- */

  // One line in the goal's progress history. kind: "progress" | "checkpoint" | "note" | "review" | "adjust" | "metric".
  function withHistory(g, entry, now, tasks) {
    const day = new Date(now).toISOString().slice(0, 10), pct = progress(g, tasks).pct;
    const e = { id: "h_" + now + "_" + (Array.isArray(g.history) ? g.history.length : 0), at: now, date: isDate(entry.date) ? entry.date : day, kind: entry.kind || "progress", text: str(entry.text, 200), pct: pct };
    return Object.assign({}, g, { history: (Array.isArray(g.history) ? g.history : []).concat([e]).slice(-300) });
  }
  function mapMetric(g, id, fn) {
    let found = false;
    const list = (Array.isArray(g.metrics) ? g.metrics : []).map(function (m) { if (isObj(m) && m.id === id) { found = true; return fn(m); } return m; });
    return found ? Object.assign({}, g, { metrics: list }) : null;
  }
  // Where you are now on one metric. Adds it to the metric's own history and to the goal's progress history.
  function setMetric(goals, goalId, metricId, value, ctx, tasks) {
    const c = ctx || {}, now = typeof c.now === "number" ? c.now : Date.now(), v = String(value === undefined || value === null ? "" : value).trim();
    if (v === "" || !isFinite(Number(v))) return { ok: false, goals: goals, error: "Enter a number." };
    const day = isDate(c.today) ? c.today : new Date(now).toISOString().slice(0, 10);
    const r = patch(goals, goalId, function (g) {
      const next = mapMetric(g, metricId, function (m) {
        const hist = (Array.isArray(m.history) ? m.history : []).filter(function (h) { return !(isObj(h) && h.date === day); }).concat([{ date: day, value: Number(v) }]).slice(-METRIC_HISTORY);
        const out = Object.assign({}, m, { current: Number(v), history: hist });
        if (m.start === undefined || m.start === null || m.start === "") out.start = Number(v);      // the first number you give is where you started
        return out;
      });
      if (!next) return null;
      const m = metrics(next).filter(function (x) { return x.id === metricId; })[0];
      return withHistory(Object.assign({}, next, { updatedAt: now }), { kind: "metric", date: day, text: m.name + ": " + m.current + (m.unit && m.kind !== "money" ? " " + m.unit : "") + " of " + m.target }, now, tasks);
    });
    return r.ok ? r : { ok: false, goals: goals, error: "That metric isn't there any more." };
  }
  function setMetricStart(goals, goalId, metricId, value, ctx) {
    const now = ctx && typeof ctx.now === "number" ? ctx.now : Date.now(), v = String(value === undefined || value === null ? "" : value).trim();
    if (v === "" || !isFinite(Number(v))) return { ok: false, goals: goals, error: "Enter a number." };
    const r = patch(goals, goalId, function (g) { const n = mapMetric(g, metricId, function (m) { return Object.assign({}, m, { start: Number(v), current: m.current === undefined || m.current === null || m.current === "" || num(m.current, 0) === num(m.start, 0) ? Number(v) : m.current }); }); return n ? Object.assign({}, n, { updatedAt: now }) : null; });
    return r.ok ? r : { ok: false, goals: goals, error: "That metric isn't there any more." };
  }
  function addMetric(goals, goalId, m, ctx) {
    const c = ctx || {}, now = typeof c.now === "number" ? c.now : Date.now(), name = str(isObj(m) ? m.name : "", 60);
    if (!name) return { ok: false, goals: goals, error: "Name the metric." };
    if (!isObj(m) || METRIC_KINDS.indexOf(m.kind) === -1) return { ok: false, goals: goals, error: "Pick what kind of metric it is." };
    if (!isFinite(Number(m.target)) || String(m.target).trim() === "") return { ok: false, goals: goals, error: "Enter the number you are aiming for." };
    const r = patch(goals, goalId, function (g) {
      const cur = Array.isArray(g.metrics) ? g.metrics : [];
      if (cur.length >= METRIC_LIMIT) return null;
      const rec = { id: c.makeId ? c.makeId("metric") : "metric_" + now + "_" + cur.length, name: name, kind: m.kind, unit: str(m.unit, 20), target: Number(m.target), weight: clamp(Math.round(num(m.weight, 1)), 1, 5) };
      if (!(m.start === undefined || m.start === null || String(m.start).trim() === "") && isFinite(Number(m.start))) { rec.start = Number(m.start); rec.current = Number(m.start); }
      if (typeof m.habitId === "string" && m.habitId) rec.habitId = m.habitId;
      return Object.assign({}, g, { metrics: cur.concat([rec]), trackMode: "metrics", updatedAt: now });
    });
    return r.ok ? r : { ok: false, goals: goals, error: "A goal can have up to " + METRIC_LIMIT + " metrics." };
  }
  function removeMetric(goals, goalId, metricId, ctx) {
    const now = ctx && typeof ctx.now === "number" ? ctx.now : Date.now();
    return patch(goals, goalId, function (g) { const list = (g.metrics || []).filter(function (m) { return !(isObj(m) && m.id === metricId); }); return list.length === (g.metrics || []).length ? null : Object.assign({}, g, { metrics: list, updatedAt: now }); });
  }
  // A recurring metric that follows a habit counts the days that habit was done since the goal started. habits: the habit records (completions by day).
  // -> { goals, changed }
  function syncFromHabits(goals, habits, today, ctx, tasks) {
    const now = ctx && typeof ctx.now === "number" ? ctx.now : Date.now(), list = Array.isArray(goals) ? goals : [], hs = Array.isArray(habits) ? habits : [];
    let changed = false;
    const out = list.map(function (g) {
      if (!isObj(g) || !Array.isArray(g.metrics) || !g.metrics.some(function (m) { return isObj(m) && m.kind === "recurring" && m.habitId; })) return g;
      const from = startOf(g);
      let dirty = false;
      const ms = g.metrics.map(function (m) {
        if (!isObj(m) || m.kind !== "recurring" || !m.habitId) return m;
        const h = hs.filter(function (x) { return x && x.id === m.habitId; })[0];
        if (!h || !h.completions || !isObj(h.completions)) return m;
        let n = 0;
        Object.keys(h.completions).forEach(function (d) { if (isDate(d) && (!from || d >= from) && (!isDate(today) || d <= today) && Number(h.completions[d]) > 0) n++; });
        if (num(m.current, 0) === n) return m;
        dirty = true;
        return Object.assign({}, m, { current: n, history: (Array.isArray(m.history) ? m.history : []).filter(function (x) { return !(isObj(x) && x.date === today); }).concat(isDate(today) ? [{ date: today, value: n }] : []).slice(-METRIC_HISTORY) });
      });
      if (!dirty) return g;
      changed = true;
      return Object.assign({}, g, { metrics: ms, updatedAt: now });
    });
    return { goals: changed ? out : list, changed: changed };
  }

  /* ---------------- milestones ---------------- */

  function mapMilestone(g, msId, fn, now) {
    let found = null;
    const ms = (Array.isArray(g.milestones) ? g.milestones : []).map(function (m) { if (isObj(m) && m.id === msId) { found = m; return fn(m); } return m; });
    return found ? Object.assign({}, g, { milestones: ms, updatedAt: now }) : null;
  }
  function addMilestone(goals, goalId, row, ctx) {
    const c = ctx || {}, now = typeof c.now === "number" ? c.now : Date.now(), text = str(isObj(row) ? row.text : row, MS_MAX);
    if (!text) return { ok: false, goals: goals, error: "Write the milestone first." };
    const r = patch(goals, goalId, function (g) {
      const cur = Array.isArray(g.milestones) ? g.milestones : [];
      if (cur.length >= MS_LIMIT) return null;
      const m = { id: c.makeId ? c.makeId("milestone") : "milestone_" + now + "_" + cur.length, text: text, done: false };
      if (isObj(row) && isDate(row.due)) m.due = row.due;
      return Object.assign({}, g, { milestones: cur.concat([m]), updatedAt: now });
    });
    return r.ok ? r : { ok: false, goals: goals, error: "A goal can have up to " + MS_LIMIT + " milestones." };
  }
  // fields: { text, due } (either). -> also taskPatch { taskId, date } when the milestone's task was on the old due date, so they stay together.
  function editMilestone(goals, goalId, msId, fields, tasks, ctx) {
    const now = ctx && typeof ctx.now === "number" ? ctx.now : Date.now(), f = fields || {};
    let taskPatch = null;
    const r = patch(goals, goalId, function (g) {
      return mapMilestone(g, msId, function (m) {
        const n = Object.assign({}, m);
        if (f.text !== undefined) { const t = str(f.text, MS_MAX); if (t) n.text = t; }
        if (f.due !== undefined) {
          const was = isDate(m.due) ? m.due : "", to = isDate(f.due) ? f.due : "";
          if (to) n.due = to; else delete n.due;
          const t = taskOf(tasks, m.taskId);
          if (t && !t.completed && to && t.date === was && was !== to) taskPatch = { taskId: t.id, date: to };
        }
        return n;
      }, now);
    });
    return r.ok ? Object.assign({}, r, { taskPatch: taskPatch }) : r;
  }
  function removeMilestone(goals, goalId, msId, ctx) {
    const now = ctx && typeof ctx.now === "number" ? ctx.now : Date.now();
    return patch(goals, goalId, function (g) {
      const ms = (g.milestones || []).filter(function (m) { return !(isObj(m) && m.id === msId); });
      return ms.length === (g.milestones || []).length ? null : Object.assign({}, g, { milestones: ms, updatedAt: now });
    });
  }
  // Ticks (or unticks) a milestone. If it has a live task, the task is what changes (taskPatch); the milestone follows it.
  // -> { ok, goals, taskPatch: { taskId, completed } | null }
  function setMilestoneDone(goals, goalId, msId, done, tasks, ctx) {
    const now = ctx && typeof ctx.now === "number" ? ctx.now : Date.now();
    let taskPatch = null, text = "";
    const r = patch(goals, goalId, function (g) {
      const next = mapMilestone(g, msId, function (m) {
        const t = taskOf(tasks, m.taskId), n = Object.assign({}, m, { done: !!done });
        text = str(m.text, MS_MAX);
        if (done) n.doneAt = now; else delete n.doneAt;
        if (t && !!t.completed !== !!done) taskPatch = { taskId: t.id, completed: !!done };
        return n;
      }, now);
      if (!next) return null;
      // the history says what happened and how far along the goal is after it (with the task already counted as done)
      const after = taskPatch ? (Array.isArray(tasks) ? tasks : []).map(function (t) { return t && t.id === taskPatch.taskId ? Object.assign({}, t, { completed: taskPatch.completed }) : t; }) : tasks;
      return withHistory(next, { kind: "checkpoint", text: (done ? "Reached “" : "Reopened “") + text + "”" }, now, after);
    });
    return r.ok ? Object.assign({}, r, { taskPatch: taskPatch }) : r;
  }
  function linkTask(goals, goalId, msId, taskId, ctx) {
    const now = ctx && typeof ctx.now === "number" ? ctx.now : Date.now();
    return patch(goals, goalId, function (g) { return mapMilestone(g, msId, function (m) { const n = Object.assign({}, m); if (taskId) n.taskId = taskId; else delete n.taskId; return n; }, now); });
  }
  // Keeps what is saved on the milestones in step with their tasks, so deleting a finished task later cannot reopen its milestone.
  // A task that no longer exists is let go (the milestone stays, as it was last). -> { goals, changed }
  function syncFromTasks(goals, tasks, ctx) {
    const now = ctx && typeof ctx.now === "number" ? ctx.now : Date.now(), list = Array.isArray(goals) ? goals : [];
    let changed = false;
    const out = list.map(function (g) {
      if (!isObj(g) || !Array.isArray(g.milestones) || !g.milestones.some(function (m) { return isObj(m) && m.taskId; })) return g;
      let dirty = false;
      const moved = [];
      const ms = g.milestones.map(function (m) {
        if (!isObj(m) || !m.taskId) return m;
        const t = taskOf(tasks, m.taskId);
        if (!t) { dirty = true; const n = Object.assign({}, m); delete n.taskId; return n; }
        if (!!t.completed === !!m.done) return m;
        dirty = true;
        const n = Object.assign({}, m, { done: !!t.completed });
        if (t.completed) n.doneAt = now; else delete n.doneAt;
        moved.push({ text: str(m.text, MS_MAX), done: !!t.completed });
        return n;
      });
      if (!dirty) return g;
      changed = true;
      // a checkpoint reached (or reopened) by finishing its task anywhere (Calendar, Planning, Home) is recorded in the goal's history, once
      let out = Object.assign({}, g, { milestones: ms, updatedAt: now });
      moved.slice(0, 5).forEach(function (x) { out = withHistory(out, { kind: "checkpoint", text: (x.done ? "Reached “" : "Reopened “") + x.text + "”" }, now, tasks); });
      return out;
    });
    return { goals: changed ? out : list, changed: changed };
  }
  // The task to make for a milestone (or, with no milestone, for the goal): { text, date, time, priority, goalId }.
  function taskDraft(g, m, opts) {
    const o = opts || {}, text = str(o.text || (m ? m.text : ""), 140);
    return { text: text, date: isDate(o.date) ? o.date : (m && isDate(m.due) ? m.due : (isDate(o.today) ? o.today : "")), time: /^([01]\d|2[0-3]):[0-5]\d$/.test(o.time || "") ? o.time : "", priority: PRIORITIES.indexOf(o.priority) !== -1 ? o.priority : priorityOf(g), goalId: g.id };
  }

  /* ---------------- on the Calendar ---------------- */

  // What the Calendar shows for goals from..to: a goal's target date, and its milestones' dates. A milestone that has a task is not listed
  // (its task is already on the Calendar), so nothing appears twice. -> items in the Calendar's own shape (all-day points, source "goal").
  function calendarItems(goals, tasks, from, to) {
    const out = [], inRange = function (d) { return isDate(d) && d >= from && d <= to; };
    const base = function (o) {
      return { key: o.key, id: o.id, occDate: o.date, source: "goal", title: o.title, description: o.description || "", kind: "milestone", category: "personal", priority: o.priority, recurring: false, linked: null, status: "", reminders: [],
        completed: !!o.completed, point: true, tz: "", allDay: true, date: o.date, endDate: o.date, time: "", endTime: "", startMin: null, endMin: null, startMs: null, endMs: null, readOnly: !o.tickable, conflict: false,
        goalId: o.goalId, milestoneId: o.milestoneId || "", goalName: o.goalName };
    };
    live(goals).forEach(function (g) {
      const name = str(g.name, NAME_MAX);
      if (!name) return;
      if (inRange(g.targetDate)) out.push(base({ key: "goal:" + g.id, id: g.id, date: g.targetDate, title: "Goal: " + name, priority: priorityOf(g), completed: !!g.completed, goalId: g.id, goalName: name }));
      milestones(g).forEach(function (m) {
        if (!inRange(m.due) || !m.text || (m.taskId && taskOf(tasks, m.taskId))) return;
        out.push(base({ key: "ms:" + g.id + ":" + m.id, id: g.id, date: m.due, title: "Milestone: " + m.text, description: name, priority: priorityOf(g), completed: milestoneDone(m, tasks), tickable: true, goalId: g.id, milestoneId: m.id, goalName: name }));
      });
    });
    return out;
  }

  return {
    CATEGORIES: CATEGORIES, CATEGORY_ALIAS: CATEGORY_ALIAS, METRIC_KINDS: METRIC_KINDS, readSource: readSource, METRIC_LIMIT: METRIC_LIMIT, CHECKPOINT_WEIGHT: CHECKPOINT_WEIGHT, MODES: MODES, PRIORITIES: PRIORITIES, NAME_MAX: NAME_MAX, MS_MAX: MS_MAX, MS_LIMIT: MS_LIMIT, SOON_DAYS: SOON_DAYS,
    mode: mode, milestones: milestones, milestoneDone: milestoneDone, progress: progress, dueInfo: dueInfo, categoryKey: categoryKey, chips: chips, filter: filter, order: order,
    stats: stats, steps: steps, nextFor: nextFor, create: create, update: update, setCompleted: setCompleted, setImages: setImages, setCurrent: setCurrent, stepManual: stepManual, setPriority: setPriority,
    addMilestone: addMilestone, editMilestone: editMilestone, removeMilestone: removeMilestone, setMilestoneDone: setMilestoneDone, linkTask: linkTask, syncFromTasks: syncFromTasks,
    startOf: startOf, metrics: metrics, metricPct: metricPct, metricReached: metricReached, categoryLabel: categoryLabel, withHistory: withHistory, setMetric: setMetric, setMetricStart: setMetricStart, addMetric: addMetric, removeMetric: removeMetric, syncFromHabits: syncFromHabits,
    taskDraft: taskDraft, calendarItems: calendarItems, priorityOf: priorityOf, isDate: isDate, addDays: addDays, diffDays: diffDays
  };
});
