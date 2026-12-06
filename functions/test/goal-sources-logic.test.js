"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../../js/goal-sources-logic.js");
const GL = require("../../js/goals-logic.js");

const TODAY = "2026-12-06";
const goal = (metrics, o) => Object.assign({ id: "g", name: "Strength", trackMode: "metrics", createdAt: Date.parse("2026-09-01T12:00:00Z"), startDate: "2026-09-01", targetDate: "2027-09-01", milestones: [], metrics: metrics }, o || {});
const session = (id, date, exerciseId, sets) => ({ schema: 2, id: id, dateTime: date + "T09:00", date: date, createdAt: 1, exercises: [{ exerciseId: exerciseId, sets: sets }] });
const sync = (g, data, ctx) => S.sync([g], data, TODAY, Object.assign({ now: Date.parse("2026-12-06T12:00:00Z") }, ctx || {}));

test("task points: its own number, else by importance; checkpoint tasks and habit days are not counted", () => {
  assert.deepEqual([S.taskPoints({ points: 5 }), S.taskPoints({ priority: "high" }), S.taskPoints({ priority: "medium" }), S.taskPoints({ priority: "low" }), S.taskPoints({}), S.taskPoints({ points: 99, priority: "low" }), S.taskPoints({ points: 0, priority: "high" })], [5, 3, 2, 1, 2, 1, 3]);
  const g = goal([]);
  const tasks = [{ id: "a", text: "a", goalId: "g", completed: true, points: 5 }, { id: "b", text: "b", goalId: "g", completed: false, priority: "high" }, { id: "c", text: "c", goalId: "g", completed: true, priority: "low" },
    { id: "d", text: "checkpoint", goalId: "g", completed: true, milestoneId: "m1", kind: "deadline" }, { id: "e", text: "habit day", goalId: "g", completed: true, habitId: "h1" }, { id: "f", text: "other", goalId: "x", completed: true }, { id: "z", text: "gone", goalId: "g", deletedAt: 1 }];
  assert.deepEqual(S.points(g, tasks), { earned: 6, total: 9, done: 2, count: 3 });
});

test("a task-based metric: points earned against the target you set, or against everything assigned so far", () => {
  const tasks = [{ id: "a", text: "a", goalId: "g", completed: true, points: 5 }, { id: "b", text: "b", goalId: "g", completed: false, points: 3 }];
  const auto = sync(goal([{ id: "m1", name: "Work done", kind: "number", unit: "points", source: { type: "tasks" } }]), { tasks: tasks });
  assert.ok(auto.changed);
  let m = GL.metrics(auto.goals[0])[0];
  assert.deepEqual([m.current, m.target, m.start, m.startKnown], [5, 8, 0, true], "no target given: all the points assigned so far");
  assert.equal(GL.progress(auto.goals[0], tasks).pct, 63);
  const more = sync(auto.goals[0], { tasks: tasks.concat([{ id: "c", text: "c", goalId: "g", completed: false, points: 8 }]) });
  assert.equal(GL.metrics(more.goals[0])[0].target, 16, "a new task raises the total; the target follows because you set none");
  const fixed = sync(goal([{ id: "m1", name: "Work done", kind: "number", unit: "points", target: 100, source: { type: "tasks", auto: false } }]), { tasks: tasks });
  m = GL.metrics(fixed.goals[0])[0];
  assert.deepEqual([m.current, m.target], [5, 100], "a target you set stays");
  assert.equal(GL.progress(fixed.goals[0], tasks).pct, 5);
  const none = sync(goal([{ id: "m1", name: "Work done", kind: "number", unit: "points", source: { type: "tasks" } }]), { tasks: [] });
  const p = GL.progress(none.goals[0], []);
  assert.deepEqual([p.pct, p.metrics[0].waiting, p.metrics[0].pct, p.needsStart, p.reached], [0, true, null, 0, false], "no tasks assigned yet: waiting, not 100% and not a made-up number");
});

test("a workout metric reads the heaviest working set of one exercise; warm-ups do not count; nothing logged leaves it alone", () => {
  const ws = [session("w1", "2026-10-01", "bench", [{ weight: 100, reps: 10, warmup: true }, { weight: 155, reps: 5 }]), session("w2", "2026-11-10", "bench", [{ weight: 175, reps: 3 }, { weight: 135, reps: 10 }]), session("w3", "2026-11-12", "squat", [{ weight: 300, reps: 5 }])];
  const g = goal([{ id: "m1", name: "Bench press", kind: "number", unit: "lb", target: 190, start: 155, source: { type: "workout", exerciseId: "bench", measure: "heaviest" } }]);
  const r = sync(g, { workouts: ws });
  const m = GL.metrics(r.goals[0])[0];
  assert.deepEqual([m.current, m.start, m.target], [175, 155, 190]);
  assert.equal(GL.progress(r.goals[0], []).pct, Math.round(100 * 20 / 35));
  assert.deepEqual(r.changes.map((c) => [c.name, c.from, c.to]), [["Bench press", 155, 175]]);
  assert.match(r.goals[0].history.slice(-1)[0].text, /Bench press: 175 lb \(heaviest working set\)/);
  assert.deepEqual(m.history, [{ date: TODAY, value: 175 }]);
  const e = sync(g, { workouts: ws.slice(0, 2) }, {}), e1 = sync(goal([{ id: "m1", name: "Bench", kind: "number", unit: "lb", target: 250, start: 155, source: { type: "workout", exerciseId: "bench", measure: "e1rm" } }]), { workouts: ws });
  assert.equal(GL.metrics(e1.goals[0])[0].current, 192.5, "estimated one-rep max (Epley): 175 x 3 beats 155 x 5 and 135 x 10");
  assert.ok(e.changed);
  const none = sync(g, { workouts: [session("w3", "2026-11-12", "squat", [{ weight: 300, reps: 5 }])] });
  assert.equal(none.changed, false, "no record of this exercise: the number is left as it is");
  const again = sync(r.goals[0], { workouts: ws });
  assert.equal(again.changed, false, "reading it again changes nothing, and writes no second history line");
  const noStart = sync(goal([{ id: "m1", name: "Bench", kind: "number", unit: "lb", target: 190, source: { type: "workout", exerciseId: "bench" } }]), { workouts: ws });
  assert.deepEqual([GL.metrics(noStart.goals[0])[0].start, GL.metrics(noStart.goals[0])[0].current], [175, 175], "with no starting number the first one read is where you started");
});

test("a reading metric follows the current page; the book's total pages is the target when you gave none", () => {
  const books = [{ id: "b1", title: "Atomic Habits", totalPages: 320, currentPage: 80 }, { id: "b2", title: "Gone", totalPages: 100, currentPage: 10, deletedAt: 5 }];
  const r = sync(goal([{ id: "m1", name: "Finish the book", kind: "number", unit: "pages", source: { type: "reading", bookId: "b1" } }]), { books: books });
  const m = GL.metrics(r.goals[0])[0];
  assert.deepEqual([m.current, m.target, m.start], [80, 320, 0]);
  assert.equal(GL.progress(r.goals[0], []).pct, 25);
  const moved = sync(r.goals[0], { books: [Object.assign({}, books[0], { currentPage: 160 })] });
  assert.equal(GL.progress(moved.goals[0], []).pct, 50);
  const own = sync(goal([{ id: "m1", name: "Read 200 pages", kind: "number", unit: "pages", target: 200, source: { type: "reading", bookId: "b1" } }]), { books: books });
  assert.deepEqual([GL.metrics(own.goals[0])[0].current, GL.metrics(own.goals[0])[0].target], [80, 200], "a target you gave is kept");
  assert.equal(sync(goal([{ id: "m1", name: "x", kind: "number", target: 10, start: 0, source: { type: "reading", bookId: "b2" } }]), { books: books }).changed, false, "a deleted book is not read");
  const noTotal = sync(goal([{ id: "m1", name: "x", kind: "number", source: { type: "reading", bookId: "b3" } }]), { books: [{ id: "b3", title: "No total", currentPage: 40 }] });
  assert.deepEqual([GL.progress(noTotal.goals[0], []).metrics[0].waiting, GL.progress(noTotal.goals[0], []).pct], [true, 0], "no total and no target: waiting, not made up");
});

test("sources are read by GL.metrics, bad ones are ignored, goals without sources are untouched", () => {
  assert.equal(GL.readSource({ type: "workout" }), null);
  assert.equal(GL.readSource({ type: "nope", bookId: "x" }), null);
  assert.deepEqual(GL.readSource({ type: "workout", exerciseId: "bench", measure: "weird" }), { type: "workout", exerciseId: "bench", measure: "heaviest" });
  const plain = goal([{ id: "m1", name: "Sales", kind: "money", start: 0, target: 100 }]);
  const r = S.sync([plain], { tasks: [], workouts: [], books: [] }, TODAY, {});
  assert.equal(r.changed, false);
  assert.strictEqual(r.goals[0], plain);
  assert.equal(S.describe({ source: { type: "workout" } }), "Updates from your workouts");
});

test("work under a goal's quarterly, monthly and weekly goals counts toward it: linked tasks, tasks under its weekly goals, and a weekly goal with no tasks", () => {
  const g = goal([{ id: "m1", name: "Work done", kind: "number", unit: "points", source: { type: "tasks" } }]);
  const nodes = [
    { id: "q1", type: "priority", title: "Quarter", smartGoalId: "g" },
    { id: "mo1", type: "milestone", title: "Month", parentId: "q1" },
    { id: "other", type: "priority", title: "Another goal's quarter", smartGoalId: "x" },
    { id: "gone", type: "milestone", title: "Dropped", parentId: "q1", status: "dropped" },
  ];
  const weeks = [{ id: "w1", weekStart: "2026-11-30", goals: [
    { id: "wg1", title: "serves via the month", parentId: "mo1", done: true },
    { id: "wg2", title: "has a task", parentId: "mo1", done: false },
    { id: "wg3", title: "follows the goal directly", goalId: "g", done: false, priority: "high" },
    { id: "wg4", title: "somebody else's", parentId: "other", done: true },
    { id: "wg5", title: "no goal at all", done: true },
  ] }];
  const links = [{ id: "t2", nodeId: "mo1" }, { id: "t5", nodeId: "mo1", deletedAt: 1 }, { id: "t6", nodeId: "other" }];
  const tasks = [
    { id: "t1", text: "assigned to the goal", goalId: "g", completed: true, points: 4 },
    { id: "t2", text: "linked to the month", completed: true, priority: "high" },
    { id: "t3", text: "under weekly goal two", weekGoalId: "wg2", completed: false, points: 2 },
    { id: "t4", text: "under somebody else's", weekGoalId: "wg4", completed: true },
    { id: "t5", text: "link removed", completed: true },
    { id: "t6", text: "linked elsewhere", completed: true },
    { id: "t7", text: "checkpoint task", weekGoalId: "wg2", milestoneId: "c1", completed: true },
  ];
  const ctx = { nodes: nodes, weeks: weeks, links: links };
  // t1 (4) + t2 (3, high) + t3 (2) + wg1 (no tasks, done, normal 2) + wg3 (no tasks, open, high 3); wg2 has a task so it is not counted by itself
  assert.deepEqual(S.points(g, tasks, ctx), { earned: 4 + 3 + 2, total: 4 + 3 + 2 + 2 + 3, done: 3, count: 5 });
  assert.deepEqual(S.points(g, tasks), { earned: 4, total: 4, done: 1, count: 1 }, "without the plan only the tasks assigned to the goal count");
  const r = S.sync([g], { tasks: tasks, nodes: nodes, weeks: weeks, links: links }, TODAY, { now: 1 });
  const m = GL.metrics(r.goals[0])[0];
  assert.deepEqual([m.current, m.target], [9, 14]);
  // ticking the weekly goal's work moves the goal
  const done = tasks.map((t) => t.id === "t3" ? Object.assign({}, t, { completed: true }) : t);
  const r2 = S.sync(r.goals, { tasks: done, nodes: nodes, weeks: weeks, links: links }, TODAY, { now: 2 });
  assert.equal(GL.metrics(r2.goals[0])[0].current, 11);
});
