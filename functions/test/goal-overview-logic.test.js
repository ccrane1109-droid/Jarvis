"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const O = require("../../js/goal-overview-logic.js");

const TODAY = "2026-12-06";          // a Sunday: its week starts Monday 2026-11-30
const g1 = { id: "g1", name: "Launch the brand", category: "business", priority: "high", createdAt: Date.parse("2026-09-01T12:00:00Z"), startDate: "2026-09-01", targetDate: "2028-09-01", trackMode: "milestones", framework: { v: 1 },
  milestones: [{ id: "c1", text: "Samples approved", due: "2026-11-20", requirement: "3 approved" }, { id: "c2", text: "First run", due: "2027-05-01", dependsOn: ["c1"] }] };
const g2 = { id: "g2", name: "Save $10k", category: "finances", priority: "medium", createdAt: Date.parse("2026-09-01T12:00:00Z"), startDate: "2026-09-01", targetDate: "2027-09-01", trackMode: "metrics", framework: { v: 1 },
  metrics: [{ id: "m1", name: "Savings", kind: "money", start: 0, current: 5500, target: 10000 }], milestones: [], history: [{ id: "h", at: Date.parse("2026-12-01T12:00:00Z"), date: "2026-12-01", kind: "metric", text: "Savings: 5500", pct: 55 }] };
const g3 = { id: "g3", name: "Read more", category: "personal", priority: "low", createdAt: 5, targetDate: "2027-02-01", trackMode: "manual", manualProgressPct: 30 };
const done = { id: "g4", name: "Old goal", completed: true, trackMode: "manual", manualProgressPct: 100, createdAt: 1 };
const nodes = [
  { id: "q1", type: "priority", title: "Q4: Samples approved", year: 2026, quarter: 4, smartGoalId: "g1", due: "2026-12-31" },
  { id: "q0", type: "priority", title: "Q3: old", year: 2026, quarter: 3, smartGoalId: "g1" },
  { id: "q2", type: "priority", title: "Q4: Get fit", year: 2026, quarter: 4 },
  { id: "m1", type: "milestone", title: "December: order samples", month: "2026-12", parentId: "q1" },
  { id: "m2", type: "milestone", title: "December: tidy", month: "2026-12" },
  { id: "m3", type: "milestone", title: "January", month: "2027-01" },
  { id: "d", type: "milestone", title: "Dropped", month: "2026-12", status: "dropped" }];
const weeks = [{ id: "wk_2026-11-30", weekStart: "2026-11-30", goals: [{ id: "w1", title: "Choose a manufacturer", goalId: "g1", done: true }, { id: "w2", title: "Call the bank", parentId: "m2" }, { id: "w3", title: "Order samples", parentId: "m1" }] }, { id: "wk_2026-12-07", weekStart: "2026-12-07", goals: [{ id: "w9", title: "Next week" }] }];
const state = { nodes: nodes, weeks: weeks, tasks: [] };
const o = { nodeProgress: (id) => ({ q1: 40, m1: 100 })[id] === undefined ? null : ({ q1: 40, m1: 100 })[id], weekGoalPct: (x) => (x.done ? 100 : 0) };

test("overall progress is the average of the open goals; finished goals are counted apart", () => {
  const ov = O.overview([g1, g2, g3, done], state, TODAY, o);
  assert.deepEqual([ov.overall.open, ov.overall.counts.done], [3, 1]);
  const pcts = ov.goals.map((r) => r.pct);
  assert.equal(ov.overall.pct, Math.round(pcts.reduce((a, b) => a + b, 0) / 3));
  assert.deepEqual(ov.goals.map((r) => r.id), ["g1", "g2", "g3"], "most important first (priority, then date)");
  assert.equal(O.overview([done], state, TODAY, o).overall.pct, null, "no open goal: no average");
});

test("who is on track and who is falling behind comes from the goal's own status, with its reason", () => {
  const ov = O.overview([g1, g2, g3], state, TODAY, o);
  const by = (id) => ov.goals.filter((r) => r.id === id)[0];
  assert.equal(by("g1").state, "behind", "a checkpoint is overdue");
  assert.match(by("g1").reason, /Samples approved/);
  assert.ok(ov.behind.some((r) => r.id === "g1"));
  assert.ok(["ahead", "ontrack"].includes(by("g2").state), "55% saved at 38% of the time: " + by("g2").state);
  assert.ok(ov.onTrack.some((r) => r.id === "g2"));
  assert.equal(ov.onTrack.concat(ov.behind).length <= 3, true);
});

test("milestones: the next checkpoints across goals, overdue first", () => {
  const ov = O.overview([g1, g2, g3], state, TODAY, o);
  assert.deepEqual(ov.milestones.map((m) => [m.goalName, m.text, m.overdue]), [["Launch the brand", "Samples approved", true], ["Launch the brand", "First run", false]]);
  assert.equal(ov.milestones[0].daysUntil, -16);
});

test("this quarter's, this month's and this week's goals, with the goal each serves (or that it is an individual goal)", () => {
  const ov = O.overview([g1, g2, g3], state, TODAY, o);
  assert.equal(ov.quarterLabel, "Q4 2026");
  assert.deepEqual(ov.quarter.map((n) => [n.title, n.pct, n.goalName, n.linked]), [["Q4: Samples approved", 40, "Launch the brand", true], ["Q4: Get fit", null, "", false]]);
  assert.deepEqual(ov.month.map((n) => [n.title, n.goalName, n.linked]), [["December: order samples", "Launch the brand", true], ["December: tidy", "", false]], "a monthly goal is traced through its quarter; a dropped one is left out");
  assert.deepEqual(ov.week.map((w) => [w.title, w.done, w.goalName, w.linked]), [["Choose a manufacturer", true, "Launch the brand", true], ["Call the bank", false, "", false], ["Order samples", false, "Launch the brand", true]], "only this week's");
  assert.equal(ov.weekStart, "2026-11-30");
});

test("recommended next actions: one per goal, the most pressing first, each with why", () => {
  const ov = O.overview([g1, g2, g3], state, TODAY, o);
  assert.equal(ov.next[0].goalName, "Launch the brand");
  assert.match(ov.next[0].text, /Samples approved/);
  assert.ok(ov.next[0].why.length > 10);
  assert.ok(ov.next.length <= 5);
  assert.equal(ov.next.some((n) => n.goalId === "g3" && n.kind === "setup"), false, "an older goal is not nagged to add a metric");
});

test("day: the tasks finished toward a goal and what the goals wrote that day", () => {
  const tasks = [{ id: "t1", text: "Email the supplier", date: TODAY, completed: true, goalId: "g1" }, { id: "t2", text: "Gym", date: TODAY, completed: true }, { id: "t3", text: "Habit day", date: TODAY, completed: true, goalId: "g1", habitId: "h" }, { id: "t4", text: "Open", date: TODAY, goalId: "g1" }];
  const goals = [Object.assign({}, g1, { history: [{ date: TODAY, kind: "checkpoint", text: "Reached “Samples approved”", pct: 50 }, { date: TODAY, kind: "note", text: "a note" }, { date: "2026-12-05", kind: "metric", text: "yesterday" }] })];
  const d = O.day(goals, tasks, TODAY);
  assert.deepEqual(d.tasks, [{ goalId: "g1", goalName: "Launch the brand", text: "Email the supplier" }]);
  assert.deepEqual(d.moves.map((m) => [m.text, m.pct]), [["Reached “Samples approved”", 50]]);
});
