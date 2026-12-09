/* ==========================================================================
   JARVIS — Goals: numbers that come from other sections (pure functions: no page, storage or network).

   A goal's metric can be filled in by you, or read from something JARVIS already records, so nothing is typed twice:

     tasks     the points earned by the tasks you assigned to the goal. Each task counts for points: its own `points` (1 to 20) when you set one,
               otherwise by how important it is (high 3, medium 2, low 1). The target is the points you set, or, when you set none, all the points
               assigned so far ("of the tasks you have assigned so far": a goal planned a period at a time has no tasks for later periods yet).
               Tasks under the goal's quarterly, monthly and weekly goals count too, and so does a weekly goal with no tasks (finishing it moves the goal).
               A checkpoint's own task, and a task that stands for one day of a habit, are not counted here: checkpoints count by themselves.
     workout   your best set of one exercise in your workout records: the heaviest working set, or the estimated one-rep max (Epley). Warm-ups are not counted.
     reading   the current page of one book; its total pages is the target when you gave none.
     habit     (a repeated-action metric that follows a habit) is read in goals-logic.js: syncFromHabits.

   Nothing is invented: a metric whose source has no data yet is left as it is, and one that needs a number it doesn't have says so (waiting).
   ========================================================================== */

(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./goals-logic.js"), require("./workout-logic.js"));
  else root.JarvisGoalSources = factory(root.JarvisGoalsLogic, root.JarvisWorkoutLogic);
})(typeof self !== "undefined" ? self : this, function (GL, WL) {
  "use strict";

  const TYPES = [["manual", "I enter it myself"], ["tasks", "Tasks I assign (they count as points)"], ["workout", "My workout records"], ["reading", "A book I am reading"]];
  const MEASURES = [["heaviest", "Heaviest working set"], ["e1rm", "Estimated one-rep max"]];
  const POINT_CHOICES = [[1, "Small (1 point)"], [2, "Normal (2 points)"], [3, "Big (3 points)"], [5, "Major (5 points)"], [8, "Huge (8 points)"]];
  const HISTORY_MAX = 120;

  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function list(v) { return Array.isArray(v) ? v : []; }
  function num(v, d) { const n = typeof v === "number" ? v : (typeof v === "string" && v.trim() !== "" ? Number(v) : NaN); return isFinite(n) ? n : (d === undefined ? 0 : d); }
  function isDate(d) { return GL.isDate(d); }

  /* ---------------- tasks as points ---------------- */

  // How much a task counts for toward its goal.
  function taskPoints(t) {
    const own = Math.round(num(isObj(t) ? t.points : 0, 0));
    if (own >= 1 && own <= 20) return own;
    return t && t.priority === "high" ? 3 : t && t.priority === "low" ? 1 : 2;
  }
  // Everything planned under a goal counts toward it, so finishing a linked weekly, monthly or quarterly goal's work moves the goal:
  //   the tasks assigned to the goal itself, the tasks under its plan items (a task linked to a plan item that serves the goal, or in one of its weekly goals),
  //   and a weekly goal that serves the goal and has no tasks of its own (it is the smallest piece there is, so it counts as one).
  // A checkpoint's own task and a task that stands for a habit day are not counted here: checkpoints and habits count by themselves.
  // ctx: { nodes, links, weeks } (the plan; without it only the tasks assigned to the goal are counted).
  function servingNodes(g, nodes) {
    const by = {}; list(nodes).forEach(function (n) { if (isObj(n) && n.id && !n.deletedAt && n.status !== "dropped") by[n.id] = n; });
    const out = {};
    Object.keys(by).forEach(function (id) { let cur = by[id], guard = 0; while (cur && guard++ < 6) { if (cur.smartGoalId === g.id || (cur.goalId === g.id && cur.measure === "goal")) { out[id] = true; break; } cur = cur.parentId ? by[cur.parentId] : null; } });
    return out;
  }
  function servingWeekGoals(g, weeks, serves) {
    const out = [];
    list(weeks).forEach(function (w) { if (isObj(w) && !w.deletedAt) list(w.goals).forEach(function (x) { if (isObj(x) && x.id && (x.goalId === g.id || (x.parentId && serves[x.parentId]))) out.push(x); }); });
    return out;
  }
  // -> { tasks: [task], weekGoals: [weekly goal with no tasks] }
  function tracked(g, tasks, ctx) {
    const c = ctx || {}, serves = servingNodes(g, c.nodes), wgs = servingWeekGoals(g, c.weeks, serves), wgIds = {}; wgs.forEach(function (x) { wgIds[x.id] = true; });
    const linkNode = {}; list(c.links).forEach(function (l) { if (isObj(l) && l.id && l.nodeId && !l.deletedAt) linkNode[l.id] = l.nodeId; });
    const mine = list(tasks).filter(function (t) {
      if (!isObj(t) || t.deletedAt || t.milestoneId || t.habitId || typeof t.text !== "string") return false;
      return t.goalId === g.id || (linkNode[t.id] && serves[linkNode[t.id]]) || (t.weekGoalId && wgIds[t.weekGoalId]);
    });
    const withTasks = {}; list(tasks).forEach(function (t) { if (isObj(t) && !t.deletedAt && t.weekGoalId) withTasks[t.weekGoalId] = true; });
    return { tasks: mine, weekGoals: wgs.filter(function (x) { return !withTasks[x.id]; }) };
  }
  function trackedTasks(g, tasks, ctx) { return tracked(g, tasks, ctx).tasks; }
  // -> { earned, total, done, count } (count: the tasks and the task-less weekly goals that count)
  function points(g, tasks, ctx) {
    const out = { earned: 0, total: 0, done: 0, count: 0 }, t = tracked(g, tasks, ctx);
    t.tasks.forEach(function (x) { const p = taskPoints(x); out.total += p; out.count++; if (x.completed) { out.earned += p; out.done++; } });
    t.weekGoals.forEach(function (x) { const p = taskPoints(x); out.total += p; out.count++; if (x.done) { out.earned += p; out.done++; } });
    return out;
  }

  /* ---------------- reading a source ---------------- */

  function bookOf(books, id) { return list(books).filter(function (b) { return isObj(b) && b.id === id && !b.deletedAt; })[0] || null; }
  // The current number for a source, or null when there is nothing to read yet. data: { tasks, workouts, books }
  // -> { value, target?, start?, label } | null
  function read(g, m, data) {
    const s = m.source, d = data || {};
    if (!s) return null;
    if (s.type === "tasks") { const p = points(g, d.tasks, d); return { value: p.earned, target: p.total, start: 0, label: p.done + " of " + p.count + (p.count === 1 ? " task" : " tasks") }; }
    if (s.type === "workout") {
      const b = WL && WL.bestSets ? WL.bestSets(list(d.workouts), s.exerciseId) : { heaviest: null, e1rm: null };
      if (!b.heaviest) return null;
      const v = s.measure === "e1rm" ? Math.round(b.e1rm.value * 10) / 10 : b.heaviest.weight;
      return { value: v, label: s.measure === "e1rm" ? "estimated one-rep max" : "heaviest working set" };
    }
    if (s.type === "reading") {
      const b = bookOf(d.books, s.bookId);
      if (!b) return null;
      const total = num(b.totalPages, 0);
      return { value: Math.max(0, num(b.currentPage, 0)), target: total > 0 ? total : undefined, start: 0, label: "page " + Math.max(0, num(b.currentPage, 0)) + (total > 0 ? " of " + total : "") };
    }
    return null;
  }
  // Where a metric's number comes from, in words (the dashboard and the card).
  function describe(m) {
    const s = m && m.source;
    if (!s) return m && m.habitId ? "Counts a habit's done days" : "";
    if (s.type === "tasks") return "Updates from the tasks you assign (points)";
    if (s.type === "workout") return "Updates from your workouts";
    if (s.type === "reading") return "Updates from your reading";
    return "";
  }

  /* ---------------- keeping metrics in step ---------------- */

  // Reads every sourced metric and updates the goals whose number changed. A change is recorded in the metric's history and in the goal's history.
  // data: { tasks, workouts, books }. -> { goals, changed, changes: [ { goalId, goalName, metricId, name, from, to, unit, label } ] }
  function sync(goals, data, today, ctx) {
    const c = ctx || {}, now = typeof c.now === "number" ? c.now : Date.now(), l = list(goals), changes = [], d = data || {};
    let changed = false;
    const out = l.map(function (g) {
      if (!isObj(g) || !Array.isArray(g.metrics)) return g;
      const read0 = GL.metrics(g);
      let dirty = false, next = g;
      const ms = g.metrics.map(function (raw) {
        const m = isObj(raw) ? read0.filter(function (x) { return x.id === raw.id; })[0] : null;
        if (!m || !m.source) return raw;
        const r = read(g, m, d);
        if (!r) return raw;
        const n = Object.assign({}, raw);
        let touched = false;
        if (r.value !== m.current || raw.current === undefined) { n.current = r.value; touched = true; }
        if ((raw.start === undefined || raw.start === null || raw.start === "") && r.start !== undefined) { n.start = r.start; touched = true; }
        else if ((raw.start === undefined || raw.start === null || raw.start === "") && m.source.type === "workout") { n.start = r.value; touched = true; }       // the first number read is where you started
        if (m.source.type === "tasks" && m.source.auto && r.target !== undefined && r.target !== m.target) { n.target = r.target; touched = true; }
        if (m.source.type === "reading" && !(m.target > 0) && r.target !== undefined) { n.target = r.target; touched = true; }
        if (!touched) return raw;
        dirty = true;
        if (r.value !== m.current && isDate(today)) n.history = list(raw.history).filter(function (h) { return !(isObj(h) && h.date === today); }).concat([{ date: today, value: r.value }]).slice(-HISTORY_MAX);
        if (r.value !== m.current) changes.push({ goalId: g.id, goalName: String(g.name || ""), metricId: m.id, name: m.name, from: m.current, to: r.value, unit: m.unit, label: r.label });
        return n;
      });
      if (!dirty) return g;
      changed = true;
      next = Object.assign({}, g, { metrics: ms, updatedAt: now });
      changes.filter(function (x) { return x.goalId === g.id && !x.logged; }).forEach(function (x) {
        x.logged = true;
        next = GL.withHistory(next, { kind: "metric", date: isDate(today) ? today : undefined, text: x.name + ": " + x.to + (x.unit && x.unit !== "$" ? " " + x.unit : "") + " (" + x.label + ")" }, now, d.tasks);
      });
      return next;
    });
    return { goals: changed ? out : l, changed: changed, changes: changes };
  }

  return { TYPES: TYPES, MEASURES: MEASURES, POINT_CHOICES: POINT_CHOICES, taskPoints: taskPoints, trackedTasks: trackedTasks, tracked: tracked, points: points, read: read, describe: describe, sync: sync };
});
