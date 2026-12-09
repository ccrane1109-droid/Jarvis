"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../../js/planner-logic.js");

test("Goals has six sections, in order: Ultimate Goals, Annual Milestones, then quarterly, monthly and weekly goals (each in two categories)", () => {
  assert.deepEqual(P.GOALS_SECTIONS.map((s) => s.title), [
    "Vision Board", "Ultimate Goals (1–5 Years)", "Annual Milestones", "Quarterly Goals", "Monthly Goals", "Weekly Goals"
  ]);
  assert.deepEqual(P.GOALS_SECTIONS.map((s) => s.id), ["vision", "smart", "yearly", "quarterly", "monthly", "weekly"]);
});

test("Planning has three sub-tabs: Daily, Weekly, Monthly", () => {
  assert.deepEqual(P.PLANNER_TABS.map((t) => t.label), ["Daily", "Weekly", "Monthly"]);
  assert.deepEqual(P.PLANNER_TABS.map((t) => t.id), ["daily", "weekly", "monthly"]);
});

test("every goal you keep can head a plan; one that is deleted or has no name cannot", () => {
  assert.equal(P.isSmartGoal({ id: "g1", name: "Reach $100k", smart: { specific: "x" } }), true);
  assert.equal(P.isSmartGoal({ id: "g2", name: "Launch", longTerm: true }), true);
  assert.equal(P.isSmartGoal({ id: "g3", name: "Read more" }), true, "a goal written before the SMART fields is still a goal");
  assert.equal(P.isSmartGoal({ id: "g4", name: "Gone", smart: {}, deletedAt: 5 }), false);
  assert.equal(P.isSmartGoal({ id: "g5", name: "  " }), false);
  assert.equal(P.isSmartGoal(null), false);
  assert.equal(P.isSmartGoal({ name: "No id" }), false);
});

test("horizon wording", () => {
  assert.equal(P.horizonLabel("2031-12-03", "2026-12-03"), "5 years");
  assert.equal(P.horizonLabel("2028-12-03", "2026-12-03"), "2 years");
  assert.equal(P.horizonLabel("2028-06-03", "2026-12-03"), "18 months");
  assert.equal(P.horizonLabel("2027-06-03", "2026-12-03"), "6 months");
  assert.equal(P.horizonLabel("2026-12-24", "2026-12-03"), "3 weeks");
  assert.equal(P.horizonLabel("2026-12-06", "2026-12-03"), "3 days");
  assert.equal(P.horizonLabel("2026-12-03", "2026-12-03"), "today");
  assert.equal(P.horizonLabel("2026-11-01", "2026-12-03"), "past its date");
  assert.equal(P.horizonLabel("", "2026-12-03"), "");
  assert.equal(P.horizonLabel("2027-02-31", "2026-12-03"), "");
});

test("smartGoals lists open goals by date, finished ones last, and ignores deleted or nameless ones", () => {
  const goals = [
    { id: "a", name: "A", smart: {}, targetDate: "2031-12-03", createdAt: Date.parse("2026-12-03T12:00:00Z") },
    { id: "b", name: "B", longTerm: true, targetDate: "2028-01-01" },
    { id: "c", name: "C", smart: {}, targetDate: "2027-01-01", completed: true },
    { id: "d", name: "D" },
    { id: "e", name: "E", smart: {} },
    { id: "f", name: "F", deletedAt: 3 },
    { id: "g", name: "" }
  ];
  const out = P.smartGoals(goals, "2026-12-03");
  assert.deepEqual(out.map((x) => x.id), ["b", "a", "e", "d", "c"], "SMART and long-term goals first (by date), then the others, finished ones last");
  assert.equal(out[1].years, 5);
  assert.equal(out[1].left, "5 years");
  assert.equal(out[2].due, "");
  assert.equal(out[2].left, "");
  assert.equal(out[4].done, true);
});

test("a plan item is traced to a SMART goal by its own link, its goal, or what is above it", () => {
  const smart = P.smartIdSet([{ id: "s1", name: "S1", smart: {} }, { id: "s2", name: "S2", longTerm: true }, { id: "nameless" }]);
  assert.deepEqual(Object.keys(smart).sort(), ["s1", "s2"]);
  const nodes = [
    { id: "o", type: "objective", smartGoalId: "s1" },
    { id: "p", type: "priority", parentId: "o" },
    { id: "m", type: "milestone", parentId: "p" },
    { id: "own", type: "priority", smartGoalId: "s2" },
    { id: "viaGoal", type: "priority", goalId: "s2" },
    { id: "lone", type: "priority" },
    { id: "stale", type: "priority", smartGoalId: "gone" },
    { id: "plainGoal", type: "priority", goalId: "plain" },
    { id: "deleted", type: "priority", smartGoalId: "s1", deletedAt: 9 }
  ];
  const map = P.nodeMap(nodes);
  const of = (id) => P.smartIdOfNode(map[id], map, smart);
  assert.equal(of("o"), "s1");
  assert.equal(of("p"), "s1");
  assert.equal(of("m"), "s1");
  assert.equal(of("own"), "s2");
  assert.equal(of("viaGoal"), "s2");
  assert.equal(of("lone"), "");
  assert.equal(of("stale"), "");
  assert.equal(of("plainGoal"), "");
  assert.equal(map.deleted, undefined);
});

test("a loop in the parents does not hang", () => {
  const nodes = [{ id: "a", parentId: "b" }, { id: "b", parentId: "a" }];
  const map = P.nodeMap(nodes);
  assert.equal(P.smartIdOfNode(map.a, map, { s: true }), "");
});

test("a weekly goal is traced by its goal, or by the plan item it belongs to", () => {
  const smart = P.smartIdSet([{ id: "s1", name: "S1", smart: {} }]);
  const nodes = [{ id: "m", type: "milestone", smartGoalId: "s1" }, { id: "x", type: "milestone" }];
  const map = P.nodeMap(nodes);
  const wgs = [
    { id: "w1", title: "A", goalId: "s1" },
    { id: "w2", title: "B", parentId: "m" },
    { id: "w3", title: "C", parentId: "x" },
    { id: "w4", title: "D" },
    { id: "w5", title: "E", parentId: "w2" },
    { id: "w6", title: "F", goalId: "gone" }
  ];
  const byId = {}; wgs.forEach((g) => { byId[g.id] = g; });
  const of = (g) => P.smartIdOfWeekGoal(g, map, smart, byId);
  assert.deepEqual(wgs.map(of), ["s1", "s1", "", "", "s1", ""]);
});

test("splitBySmart makes the two categories and keeps the order", () => {
  const r = P.splitBySmart([{ n: 1 }, { n: 2 }, { n: 3 }], (x) => (x.n % 2 ? "s" : ""));
  assert.deepEqual(r.linked.map((x) => x.item.n), [1, 3]);
  assert.deepEqual(r.linked.map((x) => x.smartId), ["s", "s"]);
  assert.deepEqual(r.independent.map((x) => x.n), [2]);
  assert.deepEqual(P.splitBySmart(null, () => "s"), { linked: [], independent: [] });
});

test("quarterly and monthly goals come from the plan items of that period, never dropped or deleted ones", () => {
  const nodes = [
    { id: "p1", type: "priority", year: 2026, quarter: 4, order: 2 },
    { id: "p2", type: "priority", year: 2026, quarter: 4, order: 1 },
    { id: "p3", type: "priority", year: 2026, quarter: 3 },
    { id: "p4", type: "priority", year: 2026, quarter: 4, status: "dropped" },
    { id: "p5", type: "priority", year: 2026, quarter: 4, deletedAt: 1 },
    { id: "m1", type: "milestone", month: "2026-12" },
    { id: "m2", type: "milestone", month: "2026-11" },
    { id: "o1", type: "objective", year: 2027 }, { id: "o0", type: "objective", year: 2026 }
  ];
  assert.deepEqual(P.quarterGoals(nodes, 2026, 4).map((n) => n.id), ["p2", "p1"]);
  assert.deepEqual(P.monthGoals(nodes, "2026-12").map((n) => n.id), ["m1"]);
  assert.deepEqual(P.yearlyObjectives(nodes).map((n) => n.id), ["o0", "o1"]);
});

test("weekly goals are read from the week's own record", () => {
  const weeks = [
    { id: "wk_2026-11-30", goals: [{ id: "g1", title: "A" }, { id: "g2" }, null] },
    { id: "wk_2026-12-07", goals: [{ id: "g3", title: "B" }], deletedAt: 1 },
    { id: "wk_2026-12-14" }
  ];
  assert.deepEqual(P.weekGoalsIn(weeks, "2026-11-30").map((g) => g.id), ["g1"]);
  assert.deepEqual(P.weekGoalsIn(weeks, "2026-12-07"), []);
  assert.deepEqual(P.weekGoalsIn(weeks, "2026-12-14"), []);
  assert.deepEqual(P.weekGoalsIn(null, "2026-12-14"), []);
  assert.deepEqual(Object.keys(P.weekGoalMap(weeks)), ["g1", "g2"]);
});

test("the weeks of a month are whole Monday-to-Sunday weeks", () => {
  const w = P.weeksOfMonth("2026-12");
  assert.deepEqual(w.map((x) => x.weekStart), ["2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"]);
  assert.equal(w[0].inMonth, 6);
  assert.equal(w[4].inMonth, 4);
  assert.equal(w[0].dates.length, 7);
  const g = P.monthGrid("2026-12");
  assert.equal(g.length, 35);
  assert.equal(g[0].date, "2026-11-30");
  assert.equal(g[0].inMonth, false);
  assert.equal(g[1].inMonth, true);
  assert.equal(P.weeksOfMonth("2026-02").length, 5);   // Feb 1, 2026 is a Sunday, so the first week starts in January
  assert.equal(P.addMonths("2026-12", 1), "2027-01");
  assert.equal(P.addMonths("2026-01", -1), "2025-12");
});

test("tasks to schedule are open, dated that day, have no time, are not habits and are not put away", () => {
  const tasks = [
    { id: "t1", text: "A", date: "2026-12-03" },
    { id: "t2", text: "B", date: "2026-12-03", time: "09:00" },
    { id: "t3", text: "C", date: "2026-12-03", completed: true },
    { id: "t4", text: "D", date: "2026-12-02" },
    { id: "t5", text: "E", date: "2026-12-03", habitId: "h" },
    { id: "t6", text: "F", date: "2026-12-03" },
    { id: "t7", text: "G", date: "2026-12-03", order: 0 }
  ];
  const links = [{ id: "t6", archived: true }];
  assert.deepEqual(P.tasksToSchedule(tasks, links, "2026-12-03").map((t) => t.id), ["t1", "t7"]);
});

test("earlier open tasks: past, open, not habits, not scheduled activities, not put away; newest first", () => {
  const tasks = [
    { id: "a", text: "A", date: "2026-12-01" },
    { id: "b", text: "B", date: "2026-11-20" },
    { id: "c", text: "C", date: "2026-12-02", kind: "scheduled" },
    { id: "d", text: "D", date: "2026-12-02", habitId: "h" },
    { id: "e", text: "E", date: "2026-12-02", completed: true },
    { id: "f", text: "F", date: "2026-12-03" },
    { id: "g", text: "G", date: "2026-12-02" },
    { id: "h", text: "H" }
  ];
  assert.deepEqual(P.earlierOpen(tasks, [{ id: "g", archived: true }], "2026-12-03").map((t) => t.id), ["a", "b"]);
});

test("week tasks are in date order", () => {
  const tasks = [
    { id: "a", text: "A", date: "2026-12-05" }, { id: "b", text: "B", date: "2026-12-01" },
    { id: "c", text: "C", date: "2026-12-08" }, { id: "d", text: "D", date: "2026-12-03", time: "10:00" }
  ];
  assert.deepEqual(P.weekTasks(tasks, [], "2026-11-30").map((t) => t.id), ["b", "d", "a"]);
});

test("review history: only days and weeks with something written, newest first", () => {
  const days = [
    { date: "2026-12-01", reflection: "ok" }, { date: "2026-12-02", notes: "n" }, { date: "2026-12-03" },
    { date: "2026-11-30", reflection: "  " }, { date: "2026-11-29", reflection: "x", deletedAt: 1 }
  ];
  const weeks = [
    { weekStart: "2026-11-23", wins: "w" }, { weekStart: "2026-11-30", reviewedAt: 5 }, { weekStart: "2026-12-07" },
    { weekStart: "2026-11-16", wins: "z", deletedAt: 2 }
  ];
  const r = P.reviewHistory(days, weeks);
  assert.deepEqual(r.daily.map((d) => d.date), ["2026-12-02", "2026-12-01"]);
  assert.deepEqual(r.weekly.map((w) => w.weekStart), ["2026-11-30", "2026-11-23"]);
  assert.equal(r.weekly[0].reviewed, true);
  assert.equal(r.weekly[1].reviewed, false);
  assert.equal(P.reviewHistory(days, weeks, 1).daily.length, 1);
  assert.deepEqual(P.reviewHistory(null, null), { daily: [], weekly: [] });
});

// ---- the plan keeps a SMART-goal link on a plan item ----
const PL = require("../../js/plan-logic.js");
const GOALS = [{ id: "s1", name: "Reach $100k", smart: {} }];
const mk = (nodes, input) => PL.addNode(nodes, Object.assign({ type: "priority", title: "Launch", year: 2026, quarter: 4 }, input), { goals: GOALS, now: 1000, makeId: () => "pn_1" });

test("a quarterly goal can be added with a SMART goal, and without one", () => {
  const withLink = mk([], { smartGoalId: "s1" });
  assert.equal(withLink.ok, true);
  assert.equal(withLink.node.smartGoalId, "s1");
  const without = mk([], {});
  assert.equal(without.ok, true);
  assert.equal("smartGoalId" in without.node, false, "no empty field is added when no link was asked for");
});

test("a link to a goal that does not exist is dropped, not refused", () => {
  const r = mk([], { smartGoalId: "gone" });
  assert.equal(r.ok, true);
  assert.equal(r.node.smartGoalId, "");
});

test("editing keeps the link, changes it, and clears it", () => {
  const added = mk([], { smartGoalId: "s1" }).nodes;
  const ctx = { goals: GOALS, now: 2000 };
  const renamed = PL.editNode(added, "pn_1", { title: "Launch the shop" }, ctx);
  assert.equal(renamed.ok, true);
  assert.equal(renamed.node.smartGoalId, "s1", "an edit that does not mention the link keeps it");
  const cleared = PL.editNode(added, "pn_1", { smartGoalId: "" }, ctx);
  assert.equal(cleared.node.smartGoalId, "");
  const moved = PL.editNode(added, "pn_1", { smartGoalId: "s2" }, { goals: GOALS.concat([{ id: "s2", name: "B", smart: {} }]), now: 3000 });
  assert.equal(moved.node.smartGoalId, "s2");
});

test("an item whose goal was deleted can still be edited", () => {
  const added = mk([], { smartGoalId: "s1" }).nodes;
  const r = PL.editNode(added, "pn_1", { title: "Renamed" }, { goals: [], now: 5 });
  assert.equal(r.ok, true);
  assert.equal(r.node.smartGoalId, "");
});

test("a quarter holds three SMART-linked goals and three individual ones", () => {
  let nodes = [], n = 0;
  const add = (smart) => { const r = PL.addNode(nodes, Object.assign({ type: "priority", title: "G" + (++n), year: 2026, quarter: 4 }, smart ? { smartGoalId: "s1" } : {}), { goals: GOALS, now: n, makeId: () => "pn_" + n }); if (r.ok) nodes = r.nodes; return r; };
  for (let i = 0; i < 3; i++) { assert.equal(add(true).ok, true); assert.equal(add(false).ok, true); }
  const linked = add(true), indep = add(false);
  assert.equal(linked.ok, false);
  assert.match(linked.errors.title, /holds 3 SMART-linked goals/);
  assert.equal(indep.ok, false);
  assert.match(indep.errors.title, /holds 3 individual goals/);
  assert.equal(PL.liveNodes(nodes).length, 6);
});

test("the goal tree lists what hangs under a goal, level by level, with each part's progress", () => {
  const nodes = [
    { id: "q1", type: "priority", title: "Q1: first $10k", year: 2027, quarter: 1, smartGoalId: "g1", order: 1 },
    { id: "q2", type: "priority", title: "Q2: $25k", year: 2027, quarter: 2, smartGoalId: "g1", order: 1 },
    { id: "qx", type: "priority", title: "Someone else's", year: 2027, quarter: 1, order: 2 },
    { id: "m1", type: "milestone", title: "January: $3k", month: "2027-01", parentId: "q1", order: 1 },
    { id: "m2", type: "milestone", title: "February: $6k", month: "2027-02", parentId: "q1", order: 1 },
    { id: "ml", type: "milestone", title: "Loose month", month: "2027-05", smartGoalId: "g1", order: 1 },
    { id: "dead", type: "milestone", title: "Dropped", month: "2027-01", parentId: "q1", status: "dropped" }
  ];
  const weeks = [
    { id: "wk_2026-12-28", weekStart: "2026-12-28", goals: [{ id: "w1", title: "Call three suppliers", parentId: "m1", steps: [{ id: "s1", done: true }, { id: "s2", done: false }] }, { id: "w2", title: "Direct", goalId: "g1", done: true }, { id: "w3", title: "Unrelated" }] }
  ];
  const tasks = [{ id: "t1", goalId: "g1", completed: true }, { id: "t2", goalId: "g1" }, { id: "t3", goalId: "gX" }];
  const pcts = { q1: 40, q2: 0, m1: 50, ml: null };
  const t = P.goalTree("g1", { nodes, weeks, tasks, pctOf: (id) => (id in pcts ? pcts[id] : null) });
  assert.deepEqual(t.quarterly.map((q) => q.node.id), ["q1", "q2"], "only this goal's quarterly goals, in time order");
  assert.deepEqual(t.quarterly[0].monthly.map((m) => [m.node.id, m.pct]), [["m1", 50], ["m2", null]], "monthly goals under their quarterly goal; a dropped one is left out");
  assert.deepEqual(t.quarterly[0].monthly[0].weekly.map((w) => [w.goal.id, w.pct]), [["w1", 50]], "a weekly goal under its monthly goal, with its steps' progress");
  assert.deepEqual(t.looseMonthly.map((m) => m.node.id), ["ml"], "a monthly goal that names the goal but has no quarterly goal is listed, not lost");
  assert.deepEqual(t.looseWeekly.map((w) => [w.goal.id, w.pct]), [["w2", 100]], "a weekly goal tied straight to the goal");
  assert.deepEqual(t.counts, { quarterly: 2, monthly: 3, weekly: 2, tasks: 2, tasksDone: 1 });
  assert.equal(t.pct, 20, "the average of the quarterly goals that have a number");
  const none = P.goalTree("gZ", { nodes, weeks, tasks });
  assert.deepEqual([none.quarterly.length, none.counts.weekly, none.pct], [0, 0, null]);
});

test("a weekly goal's own progress: steps done, or done / not done", () => {
  assert.equal(P.weekGoalPct({ steps: [{ done: true }, { done: false }, { done: false }, { done: true }] }), 50);
  assert.equal(P.weekGoalPct({ done: true, steps: [{ done: false }] }), 100);
  assert.equal(P.weekGoalPct({}), 0);
  assert.equal(P.weekGoalPct(null), 0);
});

test("nodeDeadlineItems: quarterly and monthly goal deadlines become one all-day Calendar item each", () => {
  const nodes = [
    { id: "q1", type: "priority", title: "Q4 2026: get to $8,500", due: "2026-12-31", smartGoalId: "g1" },
    { id: "m1", type: "milestone", title: "December", due: "2026-12-31", smartGoalId: "g1", doneAt: "2026-12-30" },
    { id: "q2", type: "priority", title: "Clean the garage", due: "2026-12-20" },
    { id: "o1", type: "objective", title: "Grow", due: "2026-12-25" },
    { id: "d1", type: "priority", title: "Dropped", due: "2026-12-22", status: "dropped" },
    { id: "x1", type: "priority", title: "Deleted", due: "2026-12-22", deletedAt: 5 },
    { id: "n1", type: "priority", title: "No date" },
    { id: "late", type: "priority", title: "Next year", due: "2027-03-31" }
  ];
  const out = P.nodeDeadlineItems(nodes, "2026-12-01", "2026-12-31");
  assert.deepEqual(out.map((i) => i.id).sort(), ["m1", "q1", "q2"], "only live quarterly/monthly goals with a date in range");
  const q1 = out.find((i) => i.id === "q1"), m1 = out.find((i) => i.id === "m1"), q2 = out.find((i) => i.id === "q2");
  assert.deepEqual([q1.source, q1.allDay, q1.readOnly, q1.date, q1.goalId, q1.title], ["goal", true, true, "2026-12-31", "g1", "Quarterly goal: Q4 2026: get to $8,500"]);
  assert.equal(m1.title, "Monthly goal: December");
  assert.equal(m1.completed, true, "a finished one shows as done");
  assert.equal(q2.goalId, "", "an independent goal has no SMART goal to open");
  assert.equal(new Set(out.map((i) => i.key)).size, out.length, "each has its own key, so none is drawn twice");
  assert.deepEqual(P.nodeDeadlineItems(null, "2026-12-01", "2026-12-31"), []);
});
