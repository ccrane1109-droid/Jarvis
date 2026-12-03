/* ==========================================================================
   JARVIS — Planner and Strategy: the rules that decide what goes where (pure functions; no page, storage or network, so they can be
   tested outside the browser).

   Two screens use this:

     Planner (Planning › Planner)   Daily Planner, Weekly Planner, Monthly Planner: where the schedule is built.
     Strategy                       one page, six sections in a fixed order: Vision board · 1–5-year SMART goals · Quarterly goals ·
                                    Monthly goals · Weekly goals · Daily and weekly reviews.

   Nothing here stores anything. The records are the ones that already exist: goals (jarvisGoals), plan items (jarvisPlanNodes: quarterly
   priorities and monthly milestones), weekly goals (inside jarvisPlanWeeks), tasks (jarvisTasks), days (jarvisPlanDays) and weeks.

   SMART-linked or independent
   A quarterly goal, a monthly goal or a weekly goal is "SMART-linked" when it can be traced to one of your SMART goals, and "independent"
   when it can't. A plan item is traced by its own smartGoalId, by the goal it follows (goalId), or by the plan items above it. A weekly
   goal is traced by its goalId or by the plan item it belongs to. A link to something that is gone is not a link: the goal is independent.
   ========================================================================== */

(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.JarvisPlannerLogic = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const STRATEGY_SECTIONS = [
    { id: "vision", title: "Vision board" },
    { id: "smart", title: "1–5-year SMART goals" },
    { id: "quarterly", title: "Quarterly goals" },
    { id: "monthly", title: "Monthly goals" },
    { id: "weekly", title: "Weekly goals" },
    { id: "reviews", title: "Daily and weekly reviews" }
  ];
  const PLANNER_TABS = [
    { id: "daily", label: "Daily Planner" },
    { id: "weekly", label: "Weekly Planner" },
    { id: "monthly", label: "Monthly Planner" }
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

  // A goal counts as a SMART goal when the SMART flow made it (it has the smart fields) or it is marked long term.
  function isSmartGoal(g) { return isObj(g) && typeof g.id === "string" && !!g.id && !g.deletedAt && (isObj(g.smart) || g.longTerm === true); }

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

  // The SMART goals, open ones first (by their date), finished ones after. Each is { goal, id, due, years, left, done }.
  function smartGoals(goals, today) {
    const out = list(goals).filter(isSmartGoal).map(function (g) {
      const due = isDate(g.targetDate) ? g.targetDate : "";
      const from = typeof g.createdAt === "number" ? new Date(g.createdAt).toISOString().slice(0, 10) : today;
      return { goal: g, id: g.id, due: due, years: spanYears(isDate(from) ? from : today, due), left: horizonLabel(due, today), done: !!g.completed };
    });
    out.sort(function (a, b) {
      if (a.done !== b.done) return a.done ? 1 : -1;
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

  /* ---------------- reviews ---------------- */

  function nonEmpty(v) { return typeof v === "string" && v.trim() !== ""; }
  // What has been written, newest first: day reflections and notes, and weekly reviews. -> { daily: [...], weekly: [...] }
  function reviewHistory(days, weeks, limit) {
    const max = typeof limit === "number" ? limit : 12;
    const daily = list(days).filter(function (r) { return isObj(r) && !r.deletedAt && isDate(r.date) && (nonEmpty(r.reflection) || nonEmpty(r.notes)); })
      .map(function (r) { return { date: r.date, reflection: r.reflection || "", notes: r.notes || "" }; })
      .sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; }).slice(0, max);
    const weekly = list(weeks).filter(function (w) {
      return isObj(w) && !w.deletedAt && isDate(w.weekStart) && (w.reviewedAt || nonEmpty(w.wins) || nonEmpty(w.lessons) || nonEmpty(w.unfinished) || nonEmpty(w.onPriorities) || nonEmpty(w.nextFocus));
    }).map(function (w) { return { weekStart: w.weekStart, reviewed: !!w.reviewedAt, wins: w.wins || "", lessons: w.lessons || "", unfinished: w.unfinished || "", onPriorities: w.onPriorities || "", nextFocus: w.nextFocus || "" }; })
      .sort(function (a, b) { return a.weekStart < b.weekStart ? 1 : a.weekStart > b.weekStart ? -1 : 0; }).slice(0, max);
    return { daily: daily, weekly: weekly };
  }

  return {
    STRATEGY_SECTIONS: STRATEGY_SECTIONS, PLANNER_TABS: PLANNER_TABS,
    isDate: isDate, addDays: addDays, mondayOf: mondayOf, monthOf: monthOf, addMonths: addMonths, weekday: weekday,
    isSmartGoal: isSmartGoal, horizonLabel: horizonLabel, spanYears: spanYears, smartGoals: smartGoals, smartIdSet: smartIdSet,
    nodeMap: nodeMap, smartIdOfNode: smartIdOfNode, smartIdOfWeekGoal: smartIdOfWeekGoal, splitBySmart: splitBySmart,
    quarterGoals: quarterGoals, monthGoals: monthGoals, yearlyObjectives: yearlyObjectives,
    weekGoalsIn: weekGoalsIn, weekGoalMap: weekGoalMap, weeksOfMonth: weeksOfMonth, monthGrid: monthGrid,
    tasksToSchedule: tasksToSchedule, weekTasks: weekTasks, earlierOpen: earlierOpen, reviewHistory: reviewHistory
  };
});
