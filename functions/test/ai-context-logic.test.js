"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const X = require("../../js/ai-context-logic.js");
const PL = require("../../js/plan-logic.js");
const S = require("../../js/ai-schemas.js");

const TODAY = "2026-12-03";      // a Thursday
const T0 = Date.UTC(2026, 10, 1);

function data(over) {
  const nodes = PL.addNode([], { type: "objective", title: "Launch Gratiel", year: 2027, measure: "tasks" }, { now: 1, makeId: () => "pn_fixed" }).nodes;
  return Object.assign({
    today: TODAY, nowHm: "10:20", zone: "America/New_York",
    vision: { statement: "A trusted brand built on faith, discipline and growth.", targetDate: "2031-12-03" },
    goals: [
      { id: "goal_n", name: "Reach $100k revenue", targetDate: "2028-12-01", trackMode: "numeric", hasNumericTarget: true, targetValue: 100000, unit: "$", createdAt: T0, smart: { specific: "x", needsStart: true } },
      { id: "goal_m", name: "Launch drop 001", targetDate: "2026-12-31", trackMode: "milestones", createdAt: T0, milestones: [{ id: "m1", text: "Samples", done: true }, { id: "m2", text: "Photos", done: false }] },
      { id: "goal_done", name: "Old", targetDate: "2026-01-01", completed: true, trackMode: "manual", createdAt: 1 }
    ],
    tasks: [
      { id: "t_over", text: "Email manufacturer", date: "2026-12-01", completed: false, priority: "high", goalId: "goal_m" },
      { id: "t_today", text: "Write product copy", date: TODAY, time: "14:00", completed: false },
      { id: "t_sched", text: "Gym", date: "2026-12-02", time: "07:00", kind: "scheduled", completed: false },
      { id: "t_done", text: "Order labels", date: "2026-12-02", completed: true },
      { id: "t_lock", text: "Dentist", date: "2026-12-04", time: "10:00", completed: false, locked: true },
      { id: "t_arch", text: "Old idea", date: "2026-11-20", completed: false }
    ],
    nodes: nodes, links: [{ id: "t_today", nodeId: nodes[0].id, estMin: 45, createdAt: 1, updatedAt: 1 }, { id: "t_arch", nodeId: "", estMin: 0, archived: true, createdAt: 1, updatedAt: 1 }],
    weeks: [{ id: "wk_2026-11-23", weekStart: "2026-11-23", top: [], wins: "Shipped samples", lessons: "Evenings after school were too tired", unfinished: "Photos", nextFocus: "Do hard work in the morning" }],
    days: [{ id: "pd_2026-12-02", date: "2026-12-02", top: [], notes: "", reflection: "Tired after school, skipped the copy." }],
    habits: [{ id: "h_read", name: "Read", targetDays: 5, dailyTarget: 1, completions: { "2026-12-02": 1, "2026-12-01": 1, "2026-11-30": 1 } }],
    items: [
      { id: "e1", source: "event", date: TODAY, time: "08:00", endTime: "15:00", title: "School", allDay: false },
      { id: "b1", source: "block", date: TODAY, time: "18:00", endTime: "19:00", title: "Family dinner" },
      { id: "t_today", source: "task", date: TODAY, time: "14:00", title: "Write product copy" },
      { id: "x", source: "goal", date: TODAY, title: "Goal deadline", allDay: true },
      { id: "e_far", source: "event", date: "2026-12-20", time: "10:00", endTime: "11:00", title: "Far away" }
    ],
    planSettings: { dayStart: "07:00", dayEnd: "22:00", dailyLimitHours: 6 },
    aiSettings: { protected: [{ label: "Sleep", start: "22:30", end: "06:30", days: [0, 1, 2, 3, 4, 5, 6] }, { label: "Dinner", start: "18:00", end: "19:00", days: [1, 2, 3, 4, 5] }], insights: [{ text: "Hard work goes best before noon." }] }
  }, over || {});
}

test("the daily context holds the real records and nothing estimated", () => {
  const c = X.build("daily", data(), { input: { date: TODAY } });
  assert.deepEqual([c.kind, c.today, c.timezone, c.window], ["daily", TODAY, "America/New_York", { from: TODAY, to: TODAY }]);
  assert.equal(c.vision.statement.slice(0, 9), "A trusted");
  const num = c.goals.find((g) => g.id === "goal_n");
  assert.equal(num.measurable.start, undefined, "an unknown starting number is absent, not 0");
  assert.equal(num.progressPct, 0);
  assert.equal(num.smart.needsStart, true);
  assert.ok(num.expectedPct > 0 && num.expectedPct < 100, "expected progress is worked out from the dates");
  assert.deepEqual(c.goals.find((g) => g.id === "goal_m").measurable, { done: 1, total: 2 });
  assert.ok(!c.goals.some((g) => g.id === "goal_done"), "a completed goal is left out");
  assert.deepEqual(c.settings, { awakeFrom: "07:00", awakeTo: "22:00", dailyLimitHours: 6 });
});

test("tasks: overdue, scheduled, locked and archived are told apart", () => {
  const c = X.build("daily", data(), { input: { date: TODAY } });
  const byId = Object.fromEntries(c.tasks.open.map((t) => [t.id, t]));
  assert.equal(byId.t_over.overdueDays, 2);
  assert.equal(byId.t_sched.overdueDays, undefined, "a scheduled activity is never overdue");
  assert.equal(byId.t_lock.locked, true);
  assert.equal(byId.t_today.durationMin, 45, "a length is only reported when one was saved");
  assert.equal(byId.t_over.durationMin, undefined);
  assert.ok(!byId.t_arch, "an archived task is not offered");
  assert.ok(byId.t_today.nodeId, "its plan item is reported");
  assert.deepEqual(c.tasks.recentDone, [{ id: "t_done", text: "Order labels", date: "2026-12-02" }]);
  assert.equal(c.tasks.counts.overdue, 1);
  assert.equal(c.tasks.open[0].id, "t_over", "overdue first, then today");
});

test("the calendar lists only timed, real items inside the window, with locks marked", () => {
  const c = X.build("daily", data(), { input: { date: TODAY } });
  const titles = c.calendar.busy.map((b) => b.title);
  assert.deepEqual(titles, ["School", "Write product copy", "Family dinner"], "in time order");
  assert.ok(!titles.includes("Far away") && !titles.includes("Goal deadline"), "outside the day, and all-day deadlines, are not busy time");
  assert.equal(c.calendar.busy[1].id, "t_today");
  const w = X.build("weekly", data(), { input: { weekStart: "2026-12-07" } });
  assert.equal(w.window.from, "2026-12-07");
  assert.deepEqual(w.calendar.busy.map((b) => b.title), [], "nothing is on that week");
});

test("protected times, habits and what the person wrote are passed on, shortened", () => {
  const c = X.build("daily", data({ days: [{ id: "pd_2026-12-02", date: "2026-12-02", reflection: "x".repeat(600), notes: "" }] }), { input: { date: TODAY } });
  assert.deepEqual(c.protected.map((p) => p.label), ["Sleep", "Dinner"]);
  assert.equal(c.protected[0].days, undefined, "every day is implied");
  assert.deepEqual(c.protected[1].days, [1, 2, 3, 4, 5]);
  assert.ok(c.reviews.days[0].reflection.length <= 220);
  assert.deepEqual(c.habits, [{ id: "h_read", name: "Read", targetDaysPerWeek: 5, done14: 3, planned14: 10 }]);
  assert.deepEqual(c.insights, ["Hard work goes best before noon."]);
  assert.equal(c.reviews.weeks[0].obstacles, "Evenings after school were too tired");
});

test("a smart-goal request sends the goals and the vision, not the whole task list", () => {
  const c = X.build("smart_goal", data(), { input: { text: "I want to make $100k" } });
  assert.ok(c.vision && c.goals.length === 2);
  assert.equal(c.tasks.open, undefined);
  assert.equal(c.plan, undefined);
  assert.equal(c.calendar, undefined);
  assert.equal(c.habits, undefined);
});

test("a breakdown is about one goal and looks two weeks ahead", () => {
  const c = X.build("breakdown", data(), { input: { goalId: "goal_n" } });
  assert.deepEqual(c.goals.map((g) => g.id), ["goal_n"]);
  assert.deepEqual(c.window, { from: TODAY, to: "2026-12-16" });
});

test("a reschedule request lists the overdue tasks and any the person named", () => {
  const c = X.build("reschedule", data(), { input: { taskIds: ["t_over"] } });
  assert.deepEqual(c.tasks.overdue.map((t) => t.id), ["t_over"]);
  assert.deepEqual(c.tasks.requested, ["t_over"]);
});

test("every id the AI may refer to is in the context, so answers can be checked", () => {
  const ids = S.collectIds(X.build("weekly", data(), { input: { weekStart: "2026-11-30" } }));
  ["goal_n", "goal_m", "t_over", "t_today", "t_lock", "h_read"].forEach((id) => assert.ok(ids.includes(id), id));
  assert.ok(!ids.includes("t_arch"));
});

test("one plan per period: the key does not change with the clock or the context", () => {
  assert.equal(X.periodKey("monthly", {}, TODAY), "monthly|2026-12");
  assert.equal(X.periodKey("monthly", { month: "2027-01" }, TODAY), "monthly|2027-01");
  assert.equal(X.periodKey("weekly", {}, TODAY), "weekly|2026-11-30");
  assert.equal(X.periodKey("weekly", { weekStart: "2026-12-09" }, TODAY), "weekly|2026-12-07");
  assert.equal(X.periodKey("daily", {}, TODAY), "daily|2026-12-03");
  assert.equal(X.periodKey("breakdown", { goalId: "g1" }, TODAY), "breakdown|g1");
  assert.equal(X.periodKey("assistant", {}, TODAY), "");
  const a = X.build("daily", data({ nowHm: "10:20" }), { input: { date: TODAY } }), b = X.build("daily", data({ nowHm: "11:45" }), { input: { date: TODAY } });
  assert.notEqual(a.now, b.now);
  assert.equal(X.hash(a), X.hash(b), "the hash ignores the clock");
  assert.notEqual(X.hash(a), X.hash(X.build("daily", data({ tasks: data().tasks.slice(1) }), { input: { date: TODAY } })), "but changes when your data does");
});

test("a big account still gives a small, bounded context", () => {
  const tasks = []; for (let i = 0; i < 1500; i++) tasks.push({ id: "t" + i, text: "Task number " + i + " " + "word ".repeat(30), date: "2026-12-" + String(1 + (i % 28)).padStart(2, "0"), time: i % 3 ? "" : "10:00", completed: i % 4 === 0, priority: "high" });
  const goals = []; for (let i = 0; i < 40; i++) goals.push({ id: "g" + i, name: "Goal " + i, targetDate: "2027-12-01", trackMode: "manual", manualProgressPct: i, createdAt: T0 });
  const items = []; for (let i = 0; i < 300; i++) items.push({ id: "e" + i, source: "event", date: TODAY, time: "10:00", endTime: "10:30", title: "Event " + i });
  const habits = []; for (let i = 0; i < 40; i++) habits.push({ id: "h" + i, name: "Habit " + i, targetDays: 5, completions: {} });
  const c = X.build("assistant", data({ tasks: tasks, goals: goals, items: items, habits: habits }), { input: { message: "hi" } });
  assert.ok(c.tasks.open.length <= X.CAPS.tasksOpen);
  assert.ok(c.goals.length <= X.CAPS.goals && c.habits.length <= X.CAPS.habits && c.calendar.busy.length <= X.CAPS.busy);
  assert.ok(JSON.stringify(c).length < 60000, "context is " + JSON.stringify(c).length + " characters");
});

test("an empty account still builds a valid context (nothing is invented)", () => {
  const c = X.build("weekly", { today: TODAY }, { input: {} });
  assert.deepEqual([c.goals, c.habits, c.protected], [undefined, undefined, undefined]);
  assert.equal(c.today, TODAY);
  assert.equal(c.vision, undefined);
});

test("a missed habit is history, never an overdue task", () => {
  const d = data({ tasks: data().tasks.concat([{ id: "t_habit", text: "Read", date: "2026-12-01", completed: false, habitId: "h_read" }]) });
  const c = X.build("reschedule", d, { input: {} });
  assert.ok(!c.tasks.overdue.some((t) => t.id === "t_habit"), "not offered for rescheduling");
  assert.equal(c.tasks.counts.overdue, 1, "and not counted as overdue");
  const open = c.tasks.open.find((t) => t.id === "t_habit");
  assert.equal(open && open.overdueDays, undefined);
});

test("a SMART goal's context carries what the person wrote, the numbers and the checkpoints in order, so the AI builds on them; other goals are unchanged", () => {
  const smart = { id: "g_s", name: "Launch the brand", targetDate: "2028-12-03", startDate: "2026-12-01", trackMode: "metrics", priority: "high", createdAt: T0,
    metrics: [{ id: "m1", name: "Sales", kind: "money", start: 0, current: 1200, target: 50000 }, { id: "m2", name: "Orders", kind: "number", target: 300 }],
    milestones: [{ id: "c1", text: "Samples approved", due: "2027-02-01", requirement: "3 samples approved", done: true, doneAt: 5 }, { id: "c2", text: "First run", due: "2027-05-01", dependsOn: ["c1"], priority: "high", basis: "assumed" }],
    framework: { v: 1, specific: { what: "Launch my clothing brand", success: "300 orders", outcomes: ["A collection", "A store"] }, measurable: { how: "Sales and orders" }, achievable: { resources: ["$1,200 saved"], skills: ["Pattern making"], obstacles: ["Exams in May"], realistic: "I made three samples" }, relevant: { why: "My own business" }, statement: "x" } };
  const d = data({ goals: data().goals.concat([smart]) });
  const g = X.build("breakdown", d, { input: { goalId: "g_s" } }).goals[0];
  assert.deepEqual(g.checkpoints.map((c) => [c.id, c.due, c.dependsOn, c.done, c.basis]), [["c1", "2027-02-01", undefined, true, "you"], ["c2", "2027-05-01", ["c1"], undefined, "assumed"]]);
  assert.equal(g.checkpoints[0].requirement, "3 samples approved");
  assert.deepEqual(g.metrics.map((m) => [m.name, m.start, m.current, m.target]), [["Sales", 0, 1200, 50000], ["Orders", undefined, undefined, 300]], "a metric with no starting number sends none, it is not made up");
  assert.equal(g.startDate, "2026-12-01");
  assert.deepEqual([g.words.what, g.words.success, g.words.obstacles, g.words.realistic], ["Launch my clothing brand", "300 orders", ["Exams in May"], "I made three samples"]);
  assert.equal(g.milestones, undefined, "the old short list is not sent as well");
  const plain = X.build("breakdown", d, { input: { goalId: "goal_m" } }).goals[0];
  assert.equal(plain.checkpoints, undefined);
  assert.equal(plain.words, undefined);
  assert.ok(plain.milestones.length, "a plain goal is described as before");
  assert.ok(JSON.stringify(X.build("breakdown", d, { input: { goalId: "g_s" } })).length < 20000, "and the context stays small");
});
