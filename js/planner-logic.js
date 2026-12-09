/* ==========================================================================
   JARVIS — Planning and Goals: the rules that decide what goes where (pure functions; no page, storage or network, so they can be
   tested outside the browser).

   Two screens use this:

     Planning (Planning › Planning)  Daily, Weekly, Monthly: where the schedule is built, with the daily and weekly reviews.
     Goals (Planning › Goals)        one page, six sections in a fixed order: Vision Board · 1–5 Year SMART Goals · Yearly Goals ·
                                     Quarterly Goals · Monthly Goals · Weekly Goals.

   Nothing here stores anything. The records are the ones that already exist: goals (jarvisGoals), plan items (jarvisPlanNodes: quarterly
   priorities and monthly milestones), weekly goals (inside jarvisPlanWeeks), tasks (jarvisTasks), days (jarvisPlanDays) and weeks.

   SMART-linked or independent
   A yearly goal, a quarterly goal, a monthly goal or a weekly goal is "SMART-linked" when it can be traced to one of your SMART goals, and "independent"
   when it can't. A plan item is traced by its own smartGoalId, by the goal it follows (goalId), or by the plan items above it. A weekly
   goal is traced by its goalId or by the plan item it belongs to. A link to something that is gone is not a link: the goal is independent.
   ========================================================================== */

(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.JarvisPlannerLogic = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const GOALS_SECTIONS = [
    { id: "vision", title: "Vision Board" },
    { id: "smart", title: "Ultimate Goals (1–5 Years)" },
    { id: "yearly", title: "Annual Milestones" },
    { id: "quarterly", title: "Quarterly Goals" },
    { id: "monthly", title: "Monthly Goals" },
    { id: "weekly", title: "Weekly Goals" }
  ];
  const PLANNER_TABS = [
    { id: "daily", label: "Daily" },
    { id: "weekly", label: "Weekly" },
    { id: "monthly", label: "Monthly" }
  ];
  const DAY_MS = 86400000, MAX_CHAIN = 8;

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
  function monthOf(d) { return d.slice(0, 7); }
  function addMonths(mk, n) {
    let y = Number(mk.slice(0, 4)), m = Number(mk.slice(5, 7)) - 1 + n;
    y += Math.floor(m / 12); m = ((m % 12) + 12) % 12;
    return y + "-" + pad(m + 1);
  }

  /* ---------------- SMART goals ---------------- */

  // Every goal you keep in Goals is a goal the plan can be built under: the form asks for what it is, how it is measured and when it is due (the
  // SMART questions), and a goal written before that still has a name, a date or a measure. Nothing is hidden because it has no SMART fields.
  function isSmartGoal(g) { return isObj(g) && typeof g.id === "string" && !!g.id && !g.deletedAt && typeof g.name === "string" && !!g.name.trim(); }

  // "5 years", "18 months", "6 months", "3 weeks", "today", "overdue". null when there is no usable date.
  function horizonLabel(due, today) {
    if (!isDate(due) || !isDate(today)) return "";
    const days = dayNo(due) - dayNo(today);
    if (days < 0) return "past its date";
    if (days === 0) return "today";
    if (days < 14) return days + (days === 1 ? " day" : " days");
    if (days < 60) { const w = Math.round(days / 7); return w + (w === 1 ? " week" : " weeks"); }
    if (days < 730) { const m = Math.round(days / 30.44); return m + (m === 1 ? " month" : " months"); }
    const y = Math.round(days / 365.25 * 2) / 2;
    return (y % 1 === 0 ? String(y) : y.toFixed(1)) + " years";
  }
  // Years between two dates, to one decimal (null when either date is missing). Used to say "a 3-year goal".
  function spanYears(from, to) {
    if (!isDate(from) || !isDate(to)) return null;
    return Math.round((dayNo(to) - dayNo(from)) / 365.25 * 10) / 10;
  }

  // The goals a plan can serve: open ones first (SMART or long-term ones, then the rest, each by date), finished ones after. Each is { goal, id, due, years, left, done }.
  function smartGoals(goals, today) {
    const out = list(goals).filter(isSmartGoal).map(function (g) {
      const due = isDate(g.targetDate) ? g.targetDate : "";
      const from = typeof g.createdAt === "number" ? new Date(g.createdAt).toISOString().slice(0, 10) : today;
      return { goal: g, id: g.id, due: due, years: spanYears(isDate(from) ? from : today, due), left: horizonLabel(due, today), done: !!g.completed };
    });
    // Goals you called SMART or long-term come before the shorter ones, so they are what a "SMART goal it serves" choice starts on.
    const big = function (x) { return !!(x.goal.longTerm || x.goal.smart || x.goal.horizon === "long"); };
    out.sort(function (a, b) {
      if (a.done !== b.done) return a.done ? 1 : -1;
      if (big(a) !== big(b)) return big(a) ? -1 : 1;
      const da = a.due || "9999-12-31", db = b.due || "9999-12-31";
      return da < db ? -1 : da > db ? 1 : 0;
    });
    return out;
  }
  function smartIdSet(goals) { const s = {}; list(goals).filter(isSmartGoal).forEach(function (g) { s[g.id] = true; }); return s; }

  /* ---------------- SMART-linked or independent ---------------- */

  function nodeMap(nodes) { const m = {}; list(nodes).forEach(function (n) { if (isObj(n) && n.id && !n.deletedAt) m[n.id] = n; }); return m; }

  // The SMART goal a plan item is traced to, or "".
  function smartIdOfNode(node, nodesById, smart) {
    let n = node, hops = 0;
    while (isObj(n) && hops++ < MAX_CHAIN) {
      if (n.smartGoalId && smart[n.smartGoalId]) return n.smartGoalId;
      if (n.goalId && smart[n.goalId]) return n.goalId;
      n = n.parentId ? nodesById[n.parentId] : null;
    }
    return "";
  }
  // The SMART goal a weekly goal is traced to, or "".
  function smartIdOfWeekGoal(wg, nodesById, smart, weekGoalsById) {
    if (!isObj(wg)) return "";
    if (wg.goalId && smart[wg.goalId]) return wg.goalId;
    if (wg.parentId && nodesById[wg.parentId]) return smartIdOfNode(nodesById[wg.parentId], nodesById, smart);
    if (wg.parentId && weekGoalsById && weekGoalsById[wg.parentId] && weekGoalsById[wg.parentId] !== wg) return smartIdOfWeekGoal(weekGoalsById[wg.parentId], nodesById, smart, null);
    return "";
  }
  // Splits items into the two categories. idOf(item) gives the SMART goal id or "". -> { linked: [{ item, smartId }], independent: [item] }
  function splitBySmart(items, idOf) {
    const linked = [], independent = [];
    list(items).forEach(function (it) { const id = idOf(it); if (id) linked.push({ item: it, smartId: id }); else independent.push(it); });
    return { linked: linked, independent: independent };
  }

  /* ---------------- plan items in a period ---------------- */

  function liveNodes(nodes, type) { return list(nodes).filter(function (n) { return isObj(n) && !n.deletedAt && n.type === type && n.status !== "dropped"; }); }
  function sortNodes(a, b) { return (a.order || 0) - (b.order || 0) || (a.createdAt || 0) - (b.createdAt || 0); }
  function quarterGoals(nodes, year, quarter) { return liveNodes(nodes, "priority").filter(function (n) { return n.year === year && n.quarter === quarter; }).sort(sortNodes); }
  function monthGoals(nodes, month) { return liveNodes(nodes, "milestone").filter(function (n) { return n.month === month; }).sort(sortNodes); }
  // The yearly objectives the roadmap used to be built from. They are kept, and shown with the SMART goals they belong to.
  function yearlyObjectives(nodes) { return liveNodes(nodes, "objective").sort(function (a, b) { return (a.year || 0) - (b.year || 0) || sortNodes(a, b); }); }

  /* ---------------- weekly goals ---------------- */

  // The weekly goals stored on the week that starts on weekStart (a Monday). They live inside the week's own record.
  function weekGoalsIn(weeks, weekStart) {
    const rec = list(weeks).filter(function (w) { return isObj(w) && !w.deletedAt && (w.weekStart === weekStart || w.id === "wk_" + weekStart); })[0];
    return rec ? list(rec.goals).filter(function (g) { return isObj(g) && g.id && g.title; }) : [];
  }
  function weekGoalMap(weeks) {
    const m = {};
    list(weeks).forEach(function (w) { if (isObj(w) && !w.deletedAt) list(w.goals).forEach(function (g) { if (isObj(g) && g.id) m[g.id] = g; }); });
    return m;
  }

  /* ---------------- weeks and months ---------------- */

  // The Monday-to-Sunday weeks that touch a month: [{ weekStart, dates, inMonth }] (inMonth = how many of its days are in the month).
  function weeksOfMonth(month) {
    const first = month + "-01", next = addMonths(month, 1) + "-01", last = addDays(next, -1);
    const out = [];
    for (let ws = mondayOf(first); ws <= last; ws = addDays(ws, 7)) {
      const dates = []; for (let i = 0; i < 7; i++) dates.push(addDays(ws, i));
      out.push({ weekStart: ws, dates: dates, inMonth: dates.filter(function (d) { return monthOf(d) === month; }).length });
    }
    return out;
  }
  // The days to draw for a month grid: whole weeks, Monday first. -> [{ date, inMonth }]
  function monthGrid(month) {
    const out = [];
    weeksOfMonth(month).forEach(function (w) { w.dates.forEach(function (d) { out.push({ date: d, inMonth: monthOf(d) === month }); }); });
    return out;
  }

  /* ---------------- tasks ---------------- */

  function archivedSet(links) { const s = {}; list(links).forEach(function (l) { if (isObj(l) && l.archived && !l.deletedAt) s[l.id] = true; }); return s; }
  function isPlain(t) { return isObj(t) && t.id && t.text && !t.habitId; }

  // Open tasks planned for a day that have no time yet: what the Daily Planner offers to schedule. Never overdue ones.
  function tasksToSchedule(tasks, links, date) {
    const arch = archivedSet(links);
    return list(tasks).filter(function (t) { return isPlain(t) && !t.completed && t.date === date && !t.time && !arch[t.id]; })
      .sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
  }
  // Open tasks planned for a week with no time yet, by day: what the Weekly Planner offers to place.
  function weekTasks(tasks, links, weekStart) {
    const arch = archivedSet(links), end = addDays(weekStart, 6);
    return list(tasks).filter(function (t) { return isPlain(t) && !t.completed && isDate(t.date) && t.date >= weekStart && t.date <= end && !arch[t.id]; })
      .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.order || 0) - (b.order || 0); });
  }
  // Tasks that are past their day and still open. They are not shown in the planner; this is what the "Earlier tasks" sheet lists.
  // A task that stands for a habit is not a task you missed (the habit's own history says that), and a scheduled activity is not a deadline.
  function earlierOpen(tasks, links, today) {
    const arch = archivedSet(links);
    return list(tasks).filter(function (t) { return isPlain(t) && !t.completed && isDate(t.date) && t.date < today && t.kind !== "scheduled" && !arch[t.id]; })
      .sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
  }

  /* ---------------- the goal tree: how the levels connect, and how far along each is ---------------- */

  // A weekly goal's own progress: its steps done out of its steps, or done / not done when it has none.
  function weekGoalPct(g) {
    if (!isObj(g)) return 0;
    const steps = list(g.steps);
    if (g.done) return 100;
    return steps.length ? Math.round(100 * steps.filter(function (x) { return x && x.done; }).length / steps.length) : 0;
  }
  function avg(nums) { return nums.length ? Math.round(nums.reduce(function (a, b) { return a + b; }, 0) / nums.length) : null; }

  // Everything that hangs under one goal, level by level, with the progress of each:
  //   goal -> quarterly goals (plan items of type priority) -> monthly goals (type milestone, under a quarterly goal) -> weekly goals
  // A monthly goal that names the goal but sits under no quarterly goal, and a weekly goal that sits under no monthly goal, are listed one
  // level up so that nothing traced to the goal is left out. o: { nodes, weeks, tasks, today, pctOf(nodeId) -> number|null }
  // -> { goalId, quarterly: [{ node, pct, monthly: [{ node, pct, weekly: [{ goal, weekStart, pct }] }], weekly: [...] }], looseMonthly: [...], looseWeekly: [...],
  //      counts: { quarterly, monthly, weekly, tasks }, pct }   (pct = the average of the quarterly goals' progress, null when there are none)
  function goalTree(goalId, o) {
    const nodes = nodeMap(o && o.nodes), smart = {}; smart[goalId] = true;
    const live = Object.keys(nodes).map(function (k) { return nodes[k]; }).filter(function (n) { return n.status !== "dropped"; });
    const pctOf = o && typeof o.pctOf === "function" ? o.pctOf : function () { return null; };
    const mine = function (n) { return smartIdOfNode(n, nodes, smart) === goalId; };
    const quarters = live.filter(function (n) { return n.type === "priority" && mine(n); }).sort(function (a, b) { return (a.year || 0) - (b.year || 0) || (a.quarter || 0) - (b.quarter || 0) || sortNodes(a, b); });
    const months = live.filter(function (n) { return n.type === "milestone" && mine(n); }).sort(function (a, b) { return String(a.month) < String(b.month) ? -1 : String(a.month) > String(b.month) ? 1 : sortNodes(a, b); });
    const wmap = weekGoalMap(o && o.weeks), weekly = [];
    list(o && o.weeks).forEach(function (w) {
      if (!isObj(w) || w.deletedAt || !isDate(w.weekStart)) return;
      list(w.goals).forEach(function (g) {
        if (!isObj(g) || !g.id || !g.title) return;
        if (smartIdOfWeekGoal(g, nodes, smart, wmap) === goalId) weekly.push({ goal: g, weekStart: w.weekStart, pct: weekGoalPct(g) });
      });
    });
    weekly.sort(function (a, b) { return a.weekStart < b.weekStart ? -1 : a.weekStart > b.weekStart ? 1 : 0; });
    const usedWeekly = {}, usedMonthly = {};
    const weeklyUnder = function (nodeId) { return weekly.filter(function (x) { if (x.goal.parentId === nodeId) { usedWeekly[x.goal.id] = true; return true; } return false; }); };
    const monthlyUnder = function (q) {
      return months.filter(function (m) { return m.parentId === q.id; }).map(function (m) {
        usedMonthly[m.id] = true;
        const kids = weeklyUnder(m.id);
        return { node: m, pct: pctOf(m.id), weekly: kids };
      });
    };
    const tree = quarters.map(function (q) {
      const ms = monthlyUnder(q), direct = weeklyUnder(q.id);
      return { node: q, pct: pctOf(q.id), monthly: ms, weekly: direct };
    });
    const looseMonthly = months.filter(function (m) { return !usedMonthly[m.id]; }).map(function (m) { return { node: m, pct: pctOf(m.id), weekly: weeklyUnder(m.id) }; });
    const looseWeekly = weekly.filter(function (x) { return !usedWeekly[x.goal.id]; });
    const tasks = list(o && o.tasks).filter(function (t) { return isObj(t) && t.goalId === goalId; });
    return {
      goalId: goalId, quarterly: tree, looseMonthly: looseMonthly, looseWeekly: looseWeekly,
      counts: { quarterly: quarters.length, monthly: months.length, weekly: weekly.length, tasks: tasks.length, tasksDone: tasks.filter(function (t) { return t.completed; }).length },
      pct: avg(tree.map(function (q) { return q.pct; }).filter(function (n) { return typeof n === "number"; }))
    };
  }

  /* ---------------- reviews ---------------- */

  function nonEmpty(v) { return typeof v === "string" && v.trim() !== ""; }
  // What has been written, newest first: day reflections and notes, and weekly reviews. -> { daily: [...], weekly: [...] }
  function reviewHistory(days, weeks, limit) {
    const max = typeof limit === "number" ? limit : 12;
    const daily = list(days).filter(function (r) { return isObj(r) && !r.deletedAt && isDate(r.date) && (nonEmpty(r.reflection) || nonEmpty(r.notes)); })
      .map(function (r) { return { date: r.date, reflection: r.reflection || "", notes: r.notes || "" }; })
      .sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; }).slice(0, max);
    const weekly = list(weeks).filter(function (w) {
      return isObj(w) && !w.deletedAt && isDate(w.weekStart) && (w.reviewedAt || (isObj(w.smartReview) && (nonEmpty(w.smartReview.progress) || nonEmpty(w.smartReview.next))) || nonEmpty(w.wins) || nonEmpty(w.lessons) || nonEmpty(w.unfinished) || nonEmpty(w.onPriorities) || nonEmpty(w.nextFocus));
    }).map(function (w) { return { weekStart: w.weekStart, reviewed: !!w.reviewedAt, wins: w.wins || "", lessons: w.lessons || "", unfinished: w.unfinished || "", onPriorities: w.onPriorities || "", nextFocus: w.nextFocus || "", smartReview: isObj(w.smartReview) ? w.smartReview : null }; })
      .sort(function (a, b) { return a.weekStart < b.weekStart ? 1 : a.weekStart > b.weekStart ? -1 : 0; }).slice(0, max);
    return { daily: daily, weekly: weekly };
  }

  /* ---------------- deadlines on the Calendar ---------------- */

  // The deadlines of quarterly and monthly goals as all-day Calendar items, the same shape as a goal's own deadline (source "goal"), so one calendar
  // list holds goal dates, milestones, tasks, habits and these, each once. A goal that serves a SMART goal opens that goal; an independent one opens Planning.
  // nodes: the plan items; from..to: dates. A dropped, deleted or dateless one is left out.
  function nodeDeadlineItems(nodes, from, to) {
    const out = [];
    list(nodes).forEach(function (n) {
      if (!isObj(n) || n.deletedAt || n.status === "dropped" || (n.type !== "priority" && n.type !== "milestone")) return;
      if (!isDate(n.due) || n.due < from || n.due > to || !n.title) return;
      const label = n.type === "priority" ? "Quarterly goal" : "Monthly goal", done = !!n.doneAt || n.status === "done";
      out.push({ key: "node:" + n.id, id: n.id, occDate: n.due, source: "goal", title: label + ": " + n.title, description: "", kind: "milestone", category: "personal", priority: "medium", recurring: false, linked: null, status: "", reminders: [],
        completed: done, point: true, tz: "", allDay: true, date: n.due, endDate: n.due, time: "", endTime: "", startMin: null, endMin: null, startMs: null, endMs: null, readOnly: true, conflict: false,
        goalId: typeof n.smartGoalId === "string" ? n.smartGoalId : "", milestoneId: "", goalName: label, nodeId: n.id, nodeType: n.type });
    });
    return out;
  }

  return {
    nodeDeadlineItems: nodeDeadlineItems,
    GOALS_SECTIONS: GOALS_SECTIONS, PLANNER_TABS: PLANNER_TABS,
    isDate: isDate, addDays: addDays, mondayOf: mondayOf, monthOf: monthOf, addMonths: addMonths, weekday: weekday,
    isSmartGoal: isSmartGoal, horizonLabel: horizonLabel, spanYears: spanYears, smartGoals: smartGoals, smartIdSet: smartIdSet,
    goalTree: goalTree, weekGoalPct: weekGoalPct,
    nodeMap: nodeMap, smartIdOfNode: smartIdOfNode, smartIdOfWeekGoal: smartIdOfWeekGoal, splitBySmart: splitBySmart,
    quarterGoals: quarterGoals, monthGoals: monthGoals, yearlyObjectives: yearlyObjectives,
    weekGoalsIn: weekGoalsIn, weekGoalMap: weekGoalMap, weeksOfMonth: weeksOfMonth, monthGrid: monthGrid,
    tasksToSchedule: tasksToSchedule, weekTasks: weekTasks, earlierOpen: earlierOpen, reviewHistory: reviewHistory
  };
});
