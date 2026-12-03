"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const A = require("../../js/ai-apply-logic.js");
const PL = require("../../js/plan-logic.js");
const GL = require("../../js/goals-logic.js");
const DPL = require("../../js/day-planner-logic.js");
const S = require("../../js/ai-schemas.js");

const TODAY = "2026-12-03";
const NOW = Date.UTC(2026, 11, 3, 15);
function ctx(over) { let n = 0; return Object.assign({ now: NOW, today: TODAY, runId: "run_1", makeId: (p) => p + "_n" + (++n) }, over || {}); }
function empty() { return { goals: [], tasks: [], nodes: [], links: [], weeks: [], days: [] }; }

const goalOp = (o) => Object.assign({ op: "goal.create", ref: "g1", name: "Reach $100k revenue", category: "business", priority: "high", due: "2028-12-01", trackMode: "numeric", unit: "$", targetValue: 100000,
  specific: "Reach $100k in sales", measurable: "Monthly sales total", achievable: "Grow in steps", relevant: "Supports the vision", obstacles: ["Time"], resources: ["Inventory"], milestones: [{ text: "First $1k", due: "2027-03-01" }], why: "w", sensitive: false }, o || {});
const nodeOp = (o) => Object.assign({ op: "node.create", ref: "n1", nodeType: "objective", title: "Year 1", goal: "g1", year: 2027, why: "w", sensitive: false }, o || {});
const taskOp = (o) => Object.assign({ op: "task.create", ref: "t1", text: "Order samples", date: "2026-12-04", time: "16:00", durationMin: 30, priority: "high", goal: "g1", why: "w", sensitive: false }, o || {});
const all = (ops) => ops.map((_, i) => i);

function breakdown() {
  return [goalOp(),
    nodeOp({ ref: "n1", nodeType: "objective", title: "Year 1: launch", year: 2027 }),
    nodeOp({ ref: "n2", nodeType: "priority", title: "Q1: first drop", year: 2027, quarter: 1, parent: "n1" }),
    nodeOp({ ref: "n3", nodeType: "milestone", title: "January: samples", month: "2027-01", parent: "n2" }),
    { op: "weekgoal.create", ref: "w1", weekStart: "2026-12-07", title: "Pick a manufacturer", parent: "n3", goal: "g1", steps: ["Email three", "Compare quotes"], why: "w", sensitive: false },
    taskOp({ ref: "t1", parent: "w1" }),
    taskOp({ ref: "t2", text: "Compare quotes", date: "2026-12-08", time: undefined, durationMin: 45, parent: "n3" }),
    { op: "habit.create", ref: "h1", name: "Weekly supplier check-in", time: "09:00", days: [1], durationMin: 15, goal: "g1", why: "w", sensitive: false }];
}

test("a breakdown becomes real, connected records, each marked as made by the AI", () => {
  const ops = breakdown(), r = A.apply(ops, all(ops), empty(), ctx());
  assert.equal(r.skipped.length, 0, JSON.stringify(r.skipped));
  const st = r.state;
  assert.equal(st.goals.length, 1);
  const g = st.goals[0];
  assert.deepEqual([g.name, g.targetDate, g.category, g.priority, g.trackMode, g.hasNumericTarget, g.targetValue, g.longTerm], ["Reach $100k revenue", "2028-12-01", "business", "high", "numeric", true, 100000, true]);
  assert.equal(g.smart.achievable, "Grow in steps");
  assert.deepEqual(g.milestones.map((m) => m.text), ["First $1k"]);
  assert.deepEqual([g.ai.run, g.ai.op], ["run_1", "g1"]);
  assert.equal(g.startValue, undefined, "no starting number was invented");
  assert.equal(g.smart.needsStart, true, "and the goal says it still needs one");
  assert.equal(GL.progress(g, []).pct, 0);

  const nodes = PL.liveNodes(st.nodes);
  assert.deepEqual(nodes.map((n) => n.type), ["objective", "priority", "milestone"]);
  assert.equal(nodes[1].parentId, nodes[0].id);
  assert.equal(nodes[2].parentId, nodes[1].id);
  assert.ok(nodes.every((n) => n.smartGoalId === g.id && n.ai.run === "run_1"), "every plan item points at its SMART goal");
  assert.deepEqual([nodes[2].month, nodes[2].quarter, nodes[2].year], ["2027-01", 1, 2027]);

  const week = st.weeks.find((w) => w.id === "wk_2026-12-07");
  assert.equal(week.goals.length, 1);
  assert.equal(week.goals[0].parentId, nodes[2].id);
  assert.equal(week.goals[0].goalId, g.id);
  assert.deepEqual(week.goals[0].steps.map((s) => s.text), ["Email three", "Compare quotes"]);

  assert.equal(st.tasks.length, 2);
  const t1 = st.tasks.find((t) => t.text === "Order samples"), t2 = st.tasks.find((t) => t.text === "Compare quotes");
  assert.deepEqual([t1.date, t1.time, t1.priority, t1.goalId, t1.completed, t1.kind], ["2026-12-04", "16:00", "high", g.id, false, "scheduled"]);
  assert.equal(t1.weekGoalId, week.goals[0].id);
  assert.equal(t2.time, "");
  assert.equal(t2.kind, undefined, "an untimed task is left unmarked");
  assert.equal(PL.linkOf(st.links, t2.id).nodeId, nodes[2].id, "linked to its monthly milestone");
  assert.equal(PL.linkOf(st.links, t2.id).estMin, 45);
  assert.equal(PL.linkOf(st.links, t1.id).estMin, 30);
  assert.ok(t1.ai.run === "run_1");
  assert.equal(r.effects.length, 1, "a habit is handed back to the Habits module, not written here");
  assert.deepEqual([r.effects[0].kind, r.effects[0].name, r.effects[0].days, r.effects[0].goalId], ["habit.create", "Weekly supplier check-in", [1], g.id]);
  assert.deepEqual(r.counts, { goals: 1, nodes: 3, tasks: 2, weekGoals: 1, habits: 1, changed: 0, skipped: 0 });
});

test("the plan items respect the plan's own rules, and say what was refused", () => {
  const ops = [goalOp(), nodeOp({ ref: "n1", title: "Obj A", year: 2027 }),
    nodeOp({ ref: "p1", nodeType: "priority", title: "P1", year: 2027, quarter: 1, parent: "n1" }), nodeOp({ ref: "p2", nodeType: "priority", title: "P2", year: 2027, quarter: 1, parent: "n1" }),
    nodeOp({ ref: "p3", nodeType: "priority", title: "P3", year: 2027, quarter: 1, parent: "n1" }), nodeOp({ ref: "p4", nodeType: "priority", title: "P4", year: 2027, quarter: 1, parent: "n1" }),
    nodeOp({ ref: "m1", nodeType: "milestone", title: "Child of the refused one", month: "2027-01", parent: "p4" })];
  const r = A.apply(ops, all(ops), empty(), ctx());
  assert.equal(PL.liveNodes(r.state.nodes).filter((n) => n.type === "priority").length, 3);
  assert.equal(r.skipped.length, 2);
  assert.match(r.skipped[0].reason, /holds 3 priorities/);
  assert.match(r.skipped[1].reason, /parent wasn't added/);
});

test("only what you picked is applied, and children of a dropped parent are skipped, not orphaned", () => {
  const ops = breakdown();
  const r = A.apply(ops, [0, 1, 5], empty(), ctx());      // goal, objective, and the task that hangs on the weekly goal (not picked)
  assert.equal(r.state.goals.length, 1);
  assert.equal(PL.liveNodes(r.state.nodes).length, 1);
  assert.equal(r.state.tasks.length, 0);
  assert.match(r.skipped[0].reason, /parent wasn't added/);
  assert.equal(A.apply(ops, [], empty(), ctx()).state.goals.length, 0, "picking nothing changes nothing");
});

test("a second run of the same proposal adds nothing: no duplicate goals, plan items, weekly goals or tasks", () => {
  const ops = breakdown(), first = A.apply(ops, all(ops), empty(), ctx({ runId: "run_1" }));
  const second = A.apply(ops, all(ops), first.state, ctx({ runId: "run_2" }));
  assert.equal(second.state.goals.length, 1);
  assert.equal(second.state.tasks.length, 2);
  assert.equal(PL.liveNodes(second.state.nodes).length, 3);
  assert.equal(second.state.weeks.find((w) => w.id === "wk_2026-12-07").goals.length, 1);
  assert.deepEqual(second.counts, Object.assign({}, second.counts, { goals: 0, nodes: 0, tasks: 0, weekGoals: 0 }));
  assert.ok(second.skipped.some((s) => /already have this goal/.test(s.reason)));
});

test("a goal with a starting number keeps it; a numeric goal with no target falls back to milestones", () => {
  const a = A.apply([goalOp({ startValue: 5000 })], [0], empty(), ctx()).state.goals[0];
  assert.deepEqual([a.startValue, a.currentValue, a.smart.needsStart], [5000, 5000, false]);
  assert.equal(GL.progress(a, []).pct, Math.round(0));
  const b = A.apply([goalOp({ targetValue: undefined, name: "Be consistent" })], [0], empty(), ctx()).state.goals[0];
  assert.deepEqual([b.trackMode, b.hasNumericTarget], ["milestones", false]);
});

test("a locked task is never moved, re-timed or put away", () => {
  const st = Object.assign(empty(), { tasks: [{ id: "task_a", text: "Dentist", date: "2026-12-04", time: "10:00", priority: "high", completed: false, locked: true }, { id: "task_b", text: "Write essay", date: "2026-12-04", time: "", priority: "medium", completed: false }] });
  const ops = [{ op: "task.update", id: "task_a", date: "2026-12-05", time: "14:00", why: "w", sensitive: false }, { op: "task.archive", id: "task_a", why: "w", sensitive: false }, { op: "task.update", id: "task_b", date: "2026-12-05", time: "14:00", why: "w", sensitive: false }];
  const r = A.apply(ops, all(ops), st, ctx());
  assert.deepEqual(r.state.tasks.find((t) => t.id === "task_a"), st.tasks[0], "unchanged");
  assert.equal(A.preview(ops, st, ctx())[0].status, "locked");
  assert.equal(A.preview(ops, st, ctx())[0].checked, false);
  assert.deepEqual(r.skipped.map((s) => s.reason), ["It is locked", "It is locked"]);
  const b = r.state.tasks.find((t) => t.id === "task_b");
  assert.deepEqual([b.date, b.time, b.kind], ["2026-12-05", "14:00", "scheduled"]);
  assert.equal(PL.isArchived(r.state.links, "task_a"), false);
});

test("moving a task changes only what the plan said, keeps the rest, and can be taken back exactly", () => {
  const st = Object.assign(empty(), { tasks: [{ id: "task_b", text: "Write essay", date: "2026-12-04", time: "", priority: "medium", completed: false, order: 1, createdAt: 5 }] });
  const ops = [{ op: "task.update", id: "task_b", date: "2026-12-06", time: "09:30", durationMin: 90, priority: "high", why: "w", sensitive: false }];
  const r = A.apply(ops, [0], st, ctx());
  const t = r.state.tasks[0];
  assert.deepEqual([t.text, t.date, t.time, t.priority, t.createdAt, t.aiTouched], ["Write essay", "2026-12-06", "09:30", "high", 5, "run_1"]);
  assert.equal(PL.linkOf(r.state.links, "task_b").estMin, 90);
  const u = A.undo(r.state, r.undo, ctx({ now: NOW + 1000 }));
  assert.deepEqual(u.state.tasks[0], st.tasks[0], "the task is exactly as it was");
  assert.equal(PL.linkOf(u.state.links, "task_b"), null, "and the estimate is gone");
});

test("a finished task is not moved", () => {
  const st = Object.assign(empty(), { tasks: [{ id: "task_c", text: "Done thing", date: "2026-12-04", completed: true }] });
  const r = A.apply([{ op: "task.update", id: "task_c", date: "2026-12-09", why: "w", sensitive: false }], [0], st, ctx());
  assert.equal(r.state.tasks[0].date, "2026-12-04");
  assert.match(r.skipped[0].reason, /already done/);
});

test("putting a task away leaves it in the data and marks it archived in the plan", () => {
  const st = Object.assign(empty(), { tasks: [{ id: "task_d", text: "Old idea", date: "2026-11-20", completed: false }] });
  const r = A.apply([{ op: "task.archive", id: "task_d", why: "No longer relevant.", sensitive: false }], [0], st, ctx());
  assert.equal(r.state.tasks.length, 1, "nothing is deleted");
  assert.equal(PL.isArchived(r.state.links, "task_d"), true);
  const u = A.undo(r.state, r.undo, ctx());
  assert.equal(PL.isArchived(u.state.links, "task_d"), false);
});

test("deadline and status changes are applied only when you switch them on", () => {
  const nodes = PL.addNode([], { type: "objective", title: "Launch", year: 2027, due: "2027-06-30", measure: "tasks" }, ctx()).nodes;
  const goals = [{ id: "goal_x", name: "Read 12 books", targetDate: "2027-01-01", trackMode: "manual", manualProgressPct: 10, createdAt: 1 }];
  const st = Object.assign(empty(), { nodes: nodes, goals: goals });
  const ops = [{ op: "node.update", id: nodes[0].id, due: "2027-08-31", status: "paused", why: "Behind.", sensitive: true }, { op: "goal.update", id: "goal_x", due: "2027-03-01", why: "Behind.", sensitive: true }];
  const rows = A.preview(ops, st, ctx());
  assert.deepEqual(rows.map((r) => [r.sensitive, r.checked]), [[true, false], [true, false]], "shown switched off");
  assert.match(rows[0].detail, /Jun 30 → Aug 31/);
  assert.ok(rows[0].warning && rows[1].warning);
  assert.equal(A.apply(ops, [], st, ctx()).state.goals[0].targetDate, "2027-01-01");
  const r = A.apply(ops, [0, 1], st, ctx());
  assert.equal(PL.liveNodes(r.state.nodes)[0].due, "2027-08-31");
  assert.equal(PL.liveNodes(r.state.nodes)[0].status, "paused");
  assert.equal(r.state.goals[0].targetDate, "2027-03-01");
  const u = A.undo(r.state, r.undo, ctx({ now: NOW + 5000 }));
  assert.equal(PL.liveNodes(u.state.nodes)[0].due, "2027-06-30");
  assert.equal(u.state.goals[0].targetDate, "2027-01-01");
  assert.ok(u.state.goals[0].updatedAt > goals[0].createdAt, "the restored goal carries a fresh stamp so the other device takes it too");
});

test("the day's top three is set from real tasks and Undo restores what was there", () => {
  const st = Object.assign(empty(), { tasks: [{ id: "task_1", text: "A", date: TODAY, completed: false }, { id: "task_2", text: "B", date: TODAY, completed: false }] });
  st.days = DPL.update([], TODAY, { type: "top", index: 0, taskId: "task_2", text: "B" }, { now: 1 }).records;
  const ops = [taskOp({ ref: "t9", text: "New focus block", date: TODAY, time: "15:00", goal: undefined, parent: undefined }), { op: "day.top3", date: TODAY, items: ["task_1", "t9", "task_2"], why: "Most important.", sensitive: false }];
  const rows = A.preview(ops, st, ctx());
  assert.match(rows[1].detail, /A · New focus block · B/);
  assert.match(rows[1].detail, /replaces your current top three/);
  const r = A.apply(ops, [0, 1], st, ctx());
  const top = DPL.view(r.state.days, TODAY).top;
  assert.deepEqual(top.map((x) => x.text), ["A", "New focus block", "B"]);
  assert.equal(top[1].taskId, r.created.tasks[0]);
  const u = A.undo(r.state, r.undo, ctx({ now: NOW + 9 }));
  assert.deepEqual(DPL.view(u.state.days, TODAY).top.map((x) => x.taskId), ["task_2", "", ""]);
  assert.equal(u.state.tasks.length, 2, "and the new task is gone");
});

test("the week's top three goes to the week that contains the date, and a week made only for it is removed on Undo", () => {
  const st = Object.assign(empty(), { tasks: [{ id: "task_1", text: "A", date: "2026-12-09", completed: false }] });
  const ops = [{ op: "week.top3", weekStart: "2026-12-09", items: ["task_1"], why: "w", sensitive: false }];
  const r = A.apply(ops, [0], st, ctx());
  const wk = r.state.weeks.find((w) => w.id === "wk_2026-12-07");
  assert.ok(wk, "a Wednesday is turned into that week's Monday");
  assert.deepEqual(wk.top, [{ taskId: "task_1", text: "A" }]);
  const u = A.undo(r.state, r.undo, ctx());
  assert.ok(u.state.weeks.find((w) => w.id === "wk_2026-12-07").deletedAt, "the record goes (as a marker, so the other device drops it too)");
});

test("Undo removes everything a run made, but keeps a task you have since finished", () => {
  const ops = breakdown(), r = A.apply(ops, all(ops), empty(), ctx());
  const doneId = r.created.tasks[0];
  const st = Object.assign({}, r.state, { tasks: r.state.tasks.map((t) => t.id === doneId ? Object.assign({}, t, { completed: true }) : t) });
  const u = A.undo(st, r.undo, ctx({ now: NOW + 1 }));
  assert.equal(u.state.goals.length, 0);
  assert.equal(PL.liveNodes(u.state.nodes).length, 0);
  assert.deepEqual(u.state.tasks.map((t) => t.id), [doneId], "the finished task stays");
  assert.deepEqual(u.kept, [{ id: doneId, why: "you finished it" }]);
  assert.equal(u.removed, 1 + 3 + 1, "the goal, three plan items and the other task");
  assert.ok(u.state.weeks.find((w) => w.id === "wk_2026-12-07").deletedAt, "the week record made for the weekly goal goes too");
});

test("the review rows say what each change is and where it belongs", () => {
  const ops = breakdown(), rows = A.preview(ops, empty(), ctx());
  assert.deepEqual(rows.map((r) => r.kind), ["Goal", "Yearly objective", "Quarterly priority", "Monthly milestone", "Weekly goal", "Task", "Task", "Habit"]);
  assert.equal(rows[2].parent, "Year 1: launch");
  assert.equal(rows[5].parent, "Pick a manufacturer");
  assert.equal(rows[6].parent, "January: samples");
  assert.equal(rows[7].parent, "Reach $100k revenue");
  assert.match(rows[0].detail, /Due Dec 1 · target 100000 \$ · 1 milestones/);
  assert.match(rows[5].detail, /Dec 4 · 4:00 PM · 30 min/);
  assert.ok(rows.every((r) => r.status === "new" && r.checked));
  const again = A.preview(ops, A.apply(ops, all(ops), empty(), ctx()).state, ctx());
  assert.deepEqual(again.filter((r) => r.index < 7).map((r) => r.status), Array(7).fill("duplicate"), "a second look says everything already exists");
  assert.ok(again.filter((r) => r.status === "duplicate").every((r) => r.checked === false), "and switches those off");
});

test("what the server validated is what gets applied (an end-to-end check with the shared schema)", () => {
  const raw = { summary: "Plan", questions: [], notes: [], priorities: [], ops: [
    { op: "task.create", ref: "t1", text: "Email supplier", date: "2026-12-04", time: "10:00", durationMin: 20, priority: "high", category: null, goal: "goal_real", parent: null, why: "First step." },
    { op: "task.create", ref: "t2", text: "Ghost", date: "2026-12-04", time: null, durationMin: null, priority: null, category: null, goal: "goal_ghost", parent: null, why: "x" }] };
  const v = S.validateResult("weekly", raw, { today: TODAY, ids: ["goal_real"] });
  const st = Object.assign(empty(), { goals: [{ id: "goal_real", name: "Real", targetDate: "2027-01-01", trackMode: "manual", manualProgressPct: 0, createdAt: 1 }] });
  const r = A.apply(v.result.ops, all(v.result.ops), st, ctx());
  assert.equal(r.state.tasks.length, 1);
  assert.equal(r.state.tasks[0].goalId, "goal_real");
});

test("when the goal in a proposal already exists, new items attach to YOUR goal instead of being dropped", () => {
  const first = A.apply([goalOp()], [0], empty(), ctx({ runId: "run_1" }));
  const mine = first.state.goals[0];
  const ops = [goalOp(), taskOp({ ref: "t7", text: "Request a quote", date: "2026-12-10", goal: "g1" })];
  const r = A.apply(ops, all(ops), first.state, ctx({ runId: "run_2" }));
  assert.equal(r.state.goals.length, 1, "no second goal");
  assert.equal(r.state.tasks.length, 1);
  assert.equal(r.state.tasks[0].goalId, mine.id, "the new task belongs to the goal you already had");
  assert.deepEqual(r.skipped.map((s) => s.reason), ["You already have this goal"]);
  assert.equal(A.preview(ops, first.state, ctx())[1].parent, "Reach $100k revenue");
});
