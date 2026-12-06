/* ==========================================================================
   JARVIS — Goals: the dashboard over all of them (pure functions: no page, storage or network).

   One look at where everything stands, worked out from the same records as the goal cards (nothing is stored or copied):

     overall         the average progress of your open goals, and how many are ahead / on track / behind / need a review
     goals           each open goal: progress, how it is going and why, time left
     milestones      the next checkpoints across all goals (overdue first), by date
     quarter         the quarterly goals of the quarter you are in, each with its progress and which goal it serves (or that it is an individual goal)
     month           the same for this month's goals
     week            this week's goals, done or not, and which goal each serves
     onTrack         goals that are ahead or on track
     behind          goals that are behind, or that need a review (a target date passed, a number is missing, nothing recorded for a while)
     next            the most useful thing to do now, a few across all goals, each with why
     today           (day(): for the daily review) what moved toward your goals on one day

   "How it is going" is smart-progress-logic.js status(): the rules and reasons are the ones the goal's own dashboard prints.
   ========================================================================== */

(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./goals-logic.js"), require("./smart-progress-logic.js"));
  else root.JarvisGoalOverview = factory(root.JarvisGoalsLogic, root.JarvisSmartProgress);
})(typeof self !== "undefined" ? self : this, function (GL, SP) {
  "use strict";

  const LIMITS = { milestones: 6, nodes: 8, week: 10, next: 5 };

  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function list(v) { return Array.isArray(v) ? v : []; }
  function isDate(d) { return GL.isDate(d); }
  function quarterOf(d) { return Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1; }
  function mondayOf(d) { const t = new Date(d + "T12:00:00Z"), k = (t.getUTCDay() + 6) % 7; return GL.addDays(d, -k); }
  function oneLine(s, max) { return String(s === undefined || s === null ? "" : s).replace(/\s+/g, " ").trim().slice(0, max); }

  // The goal a plan item serves: its own smartGoalId, else the one it follows (goalId), else the one of the item above it.
  function serves(n, byNode, goalIds) {
    let cur = n, guard = 0;
    while (cur && guard++ < 6) {
      if (cur.smartGoalId && goalIds[cur.smartGoalId]) return cur.smartGoalId;
      if (cur.goalId && goalIds[cur.goalId]) return cur.goalId;
      cur = cur.parentId ? byNode[cur.parentId] : null;
    }
    return "";
  }

  // goals: every goal record. state: { nodes, weeks, tasks }. o: { nodeProgress(id) -> percent | null, weekGoalPct(goal) -> percent }.
  function overview(goals, state, today, o) {
    const opt = o || {}, st = state || {}, tasks = list(st.tasks), nodes = list(st.nodes).filter(function (n) { return isObj(n) && !n.deletedAt && n.status !== "dropped"; });
    const all = list(goals).filter(function (g) { return isObj(g) && typeof g.id === "string" && g.id && typeof g.name === "string" && g.name.trim(); });
    const open = all.filter(function (g) { return !g.completed; }), done = all.length - open.length, ids = {}, names = {};
    all.forEach(function (g) { ids[g.id] = true; names[g.id] = g.name; });
    const byNode = {}; nodes.forEach(function (n) { byNode[n.id] = n; });

    const rows = open.map(function (g) {
      const p = GL.progress(g, tasks), s = SP.status(g, tasks, today), tl = SP.timeLeft(g, today);
      return { id: g.id, name: g.name, category: GL.categoryLabel(g.category), priority: GL.priorityOf(g), pct: p.pct, state: s.state, label: s.label, reason: s.reasons[0] || "", timeLeft: tl.text, due: isDate(g.targetDate) ? g.targetDate : "", smart: !!g.framework, imageIds: list(g.imageIds) };
    }).sort(function (a, b) { return ({ high: 0, medium: 1, low: 2 })[a.priority] - ({ high: 0, medium: 1, low: 2 })[b.priority] || (a.due || "9999").localeCompare(b.due || "9999"); });

    const counts = { ahead: 0, ontrack: 0, behind: 0, review: 0, notstarted: 0, done: done };
    rows.forEach(function (r) { counts[r.state] = (counts[r.state] || 0) + 1; });
    const overall = { pct: rows.length ? Math.round(rows.reduce(function (a, r) { return a + r.pct; }, 0) / rows.length) : null, open: rows.length, counts: counts };

    // checkpoints across all goals: overdue first, then by date
    const ms = [];
    open.forEach(function (g) { SP.split(g, tasks, today).upcoming.forEach(function (c) { if (c.due) ms.push({ goalId: g.id, goalName: g.name, id: c.id, text: c.text, due: c.due, daysUntil: c.daysUntil, overdue: !!c.overdue, requirement: c.requirement }); }); });
    ms.sort(function (a, b) { return (b.overdue ? 1 : 0) - (a.overdue ? 1 : 0) || a.due.localeCompare(b.due); });

    const y = Number(today.slice(0, 4)), q = quarterOf(today), month = today.slice(0, 7), ws = mondayOf(today);
    const nodeRow = function (n) { const gid = serves(n, byNode, ids), pct = opt.nodeProgress ? opt.nodeProgress(n.id) : null; return { id: n.id, title: oneLine(n.title, 100), pct: typeof pct === "number" ? Math.min(100, pct) : null, due: isDate(n.due) ? n.due : "", goalId: gid, goalName: gid ? names[gid] : "", linked: !!gid, locked: !!n.locked, done: !!n.doneAt }; };
    const quarter = nodes.filter(function (n) { return n.type === "priority" && n.year === y && n.quarter === q; }).map(nodeRow).slice(0, LIMITS.nodes);
    const monthly = nodes.filter(function (n) { return n.type === "milestone" && n.month === month; }).map(nodeRow).slice(0, LIMITS.nodes);
    const week = [];
    list(st.weeks).forEach(function (w) {
      if (!isObj(w) || w.deletedAt || w.weekStart !== ws) return;
      list(w.goals).forEach(function (x) {
        if (!isObj(x) || !x.title) return;
        const parent = x.parentId ? byNode[x.parentId] : null, gid = x.goalId && ids[x.goalId] ? x.goalId : (parent ? serves(parent, byNode, ids) : "");
        week.push({ id: x.id, weekStart: ws, title: oneLine(x.title, 100), done: !!x.done, pct: opt.weekGoalPct ? opt.weekGoalPct(x) : (x.done ? 100 : 0), goalId: gid, goalName: gid ? names[gid] : "", linked: !!gid, locked: !!x.locked });
      });
    });

    const next = [];
    open.forEach(function (g) {
      SP.nextActions(g, tasks, today, 1).forEach(function (a) { if (a.kind === "setup" && !g.framework) return; next.push({ goalId: g.id, goalName: g.name, kind: a.kind, text: a.text, why: a.why, checkpointId: a.checkpointId || "" }); });
    });
    const urgency = { overdue: 0, start: 1, unblock: 2, checkpoint: 3, metric: 4, log: 5, setup: 6 };
    next.sort(function (a, b) { return (urgency[a.kind] === undefined ? 9 : urgency[a.kind]) - (urgency[b.kind] === undefined ? 9 : urgency[b.kind]); });

    return { overall: overall, goals: rows, milestones: ms.slice(0, LIMITS.milestones), quarter: quarter, month: monthly, week: week.slice(0, LIMITS.week), quarterLabel: "Q" + q + " " + y, monthKey: month, weekStart: ws,
      onTrack: rows.filter(function (r) { return r.state === "ontrack" || r.state === "ahead"; }), behind: rows.filter(function (r) { return r.state === "behind" || r.state === "review"; }), next: next.slice(0, LIMITS.next) };
  }

  // What moved toward your goals on one day, for the daily review: the tasks you finished that belong to a goal, and the lines the goals wrote in their history that day.
  // -> { tasks: [ { goalId, goalName, text } ], moves: [ { goalId, goalName, text, pct } ] }
  function day(goals, tasks, date) {
    const by = {}; list(goals).forEach(function (g) { if (isObj(g) && g.id) by[g.id] = g; });
    const done = list(tasks).filter(function (t) { return isObj(t) && !t.deletedAt && t.completed && t.date === date && t.goalId && by[t.goalId] && !t.habitId; }).map(function (t) { return { goalId: t.goalId, goalName: by[t.goalId].name, text: oneLine(t.text, 100) }; });
    const moves = [];
    Object.keys(by).forEach(function (id) { list(by[id].history).forEach(function (h) { if (isObj(h) && h.date === date && h.kind !== "note" && h.kind !== "review" && h.text) moves.push({ goalId: id, goalName: by[id].name, text: oneLine(h.text, 120), pct: typeof h.pct === "number" ? h.pct : null }); }); });
    return { tasks: done.slice(0, 12), moves: moves.slice(0, 12) };
  }

  return { LIMITS: LIMITS, overview: overview, day: day };
});
