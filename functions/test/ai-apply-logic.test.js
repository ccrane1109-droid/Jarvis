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
  assert.deepEqual(r.counts, { checkpoints: 0, goals: 1, nodes: 3, tasks: 2, weekGoals: 1, habits: 1, changed: 0, skipped: 0 });
});

test("the plan items respect the plan's own rules, and say what was refused", () => {
  const ops = [goalOp(), nodeOp({ ref: "n1", title: "Obj A", year: 2027 }),
    nodeOp({ ref: "p1", nodeType: "priority", title: "P1", year: 2027, quarter: 1, parent: "n1" }), nodeOp({ ref: "p2", nodeType: "priority", title: "P2", year: 2027, quarter: 1, parent: "n1" }),
    nodeOp({ ref: "p3", nodeType: "priority", title: "P3", year: 2027, quarter: 1, parent: "n1" }), nodeOp({ ref: "p4", nodeType: "priority", title: "P4", year: 2027, quarter: 1, parent: "n1" }),
    nodeOp({ ref: "m1", nodeType: "milestone", title: "Child of the refused one", month: "2027-01", parent: "p4" })];
  const r = A.apply(ops, all(ops), empty(), ctx());
  assert.equal(PL.liveNodes(r.state.nodes).filter((n) => n.type === "priority").length, 3);
  assert.equal(r.skipped.length, 2);
  assert.match(r.skipped[0].reason, /holds 3 (SMART-linked|independent) goals/);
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
  assert.deepEqual(rows.map((r) => r.kind), ["Goal", "Yearly objective", "Quarterly goal", "Monthly goal", "Weekly goal", "Task", "Task", "Habit"]);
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

test("Undo takes back only what the plan put in a day or week, never your own notes or review", () => {
  const st = Object.assign(empty(), { tasks: [{ id: "task_1", text: "A", date: TODAY, completed: false }] });
  const ops = [{ op: "day.top3", date: TODAY, items: ["task_1"], why: "w", sensitive: false }, { op: "week.top3", weekStart: "2026-11-30", items: ["task_1"], why: "w", sensitive: false }];
  const r = A.apply(ops, [0, 1], st, ctx());
  // after the plan was applied you wrote a note for the day and a review for the week
  const days = r.state.days.map((d) => Object.assign({}, d, { notes: "Remember the dentist", reflection: "Long day" }));
  const weeks = r.state.weeks.map((w) => Object.assign({}, w, { wins: "Shipped samples", reviewedAt: 5 }));
  const u = A.undo(Object.assign({}, r.state, { days: days, weeks: weeks }), r.undo, ctx({ now: NOW + 1 }));
  const day = u.state.days.find((d) => d.id === "pd_" + TODAY), wk = u.state.weeks.find((w) => w.id === "wk_2026-11-30");
  assert.ok(!day.deletedAt && day.notes === "Remember the dentist" && day.reflection === "Long day", "your note and reflection stay");
  assert.deepEqual(day.top.map((x) => x.taskId), ["", "", ""], "only the top three goes");
  assert.ok(!wk.deletedAt && wk.wins === "Shipped samples" && wk.reviewedAt === 5, "your review stays");
  assert.deepEqual(wk.top, []);
});

test("a breakdown's roadmap is kept on the goal it was for, and Undo takes it off again", () => {
  const first = A.apply([goalOp()], [0], empty(), ctx({ runId: "run_1" }));
  const gid = first.state.goals[0].id, roadmap = [{ label: "Year 1", period: "2027", outcome: "Launch" }, { label: "Year 2", period: "2028", outcome: "Reach $100k" }];
  const ops = [taskOp({ ref: "t1", goal: gid })];
  const r = A.apply(ops, [0], first.state, ctx({ runId: "run_2", attach: { goalId: gid, roadmap: roadmap } }));
  assert.deepEqual(r.state.goals[0].roadmap, roadmap);
  assert.ok(r.touched.goals && r.touched.tasks);
  const u = A.undo(r.state, r.undo, ctx({ now: NOW + 1 }));
  assert.equal(u.state.goals[0].roadmap, undefined, "back to how the goal was");
  // nothing applied -> the roadmap is not attached
  const none = A.apply(ops, [], first.state, ctx({ runId: "run_3", attach: { goalId: gid, roadmap: roadmap } }));
  assert.equal(none.state.goals[0].roadmap, undefined);
});

test("a proposed time that lands on something already there says so and is switched off", () => {
  const st = Object.assign(empty(), { tasks: [{ id: "task_a", text: "Write copy", date: TODAY, time: "", completed: false }] });
  const env = { busy: [{ date: TODAY, start: "08:00", end: "13:00", title: "School", kind: "event" }, { date: TODAY, start: "14:00", end: "14:30", title: "Dentist", kind: "task", id: "task_dentist" }],
    protected: [{ label: "Sleep", days: [0, 1, 2, 3, 4, 5, 6], start: "22:30", end: "06:30" }, { label: "Dinner", days: [4], start: "18:00", end: "19:00" }], limitMin: 120 };
  const ops = [
    { op: "task.update", id: "task_a", time: "12:30", durationMin: 60, why: "w", sensitive: false },                 // overlaps School
    { op: "task.update", id: "task_a", time: "16:00", durationMin: 60, why: "w", sensitive: false },                 // free
    taskOp({ ref: "t1", text: "Late work", date: TODAY, time: "23:00", durationMin: 30, goal: undefined }),          // inside sleep
    taskOp({ ref: "t2", text: "Early", date: "2026-12-04", time: "06:00", durationMin: 30, goal: undefined }),       // sleep carried over from yesterday
    taskOp({ ref: "t3", text: "Dinner time work", date: TODAY, time: "18:15", durationMin: 20, goal: undefined }),   // 2026-12-03 is a Thursday: Dinner is protected
    taskOp({ ref: "t4", text: "Just after school", date: TODAY, time: "13:00", durationMin: 30, goal: undefined })   // touching, not overlapping
  ];
  const rows = A.preview(ops, st, ctx(), env);
  assert.match(rows[0].warning, /Overlaps School \(8:00 AM–1:00 PM\)/);
  assert.equal(rows[0].checked, false);
  assert.equal(rows[1].warning, undefined);
  assert.equal(rows[1].checked, true);
  assert.match(rows[2].warning, /Overlaps Sleep/);
  assert.match(rows[3].warning, /Overlaps Sleep/, "a protected time past midnight covers the early morning of the next day");
  assert.match(rows[4].warning, /Overlaps Dinner/);
  assert.equal(rows[5].warning, undefined, "ending exactly when something starts is fine");
  assert.equal(A.preview(ops, st, ctx())[0].warning, undefined, "without the calendar it says nothing");
});

test("a plan that takes the day past your limit says so", () => {
  const st = Object.assign(empty(), { tasks: [{ id: "task_x", text: "Existing", date: TODAY, time: "09:00", completed: false }] });
  const ops = [taskOp({ ref: "t1", text: "A", date: TODAY, time: "10:00", durationMin: 45, goal: undefined }), taskOp({ ref: "t2", text: "B", date: TODAY, time: "11:00", durationMin: 60, goal: undefined })];
  const rows = A.preview(ops, st, ctx(), { busy: [], protected: [], limitMin: 120 });     // 30 (existing, no estimate) + 45 = 75, + 60 = 135 > 120
  assert.equal(rows[0].warning, undefined);
  assert.match(rows[1].warning, /past your 2-hour limit/);
  assert.equal(rows[1].checked, false);
});

test("this week's goals: you can add your own, tick them and their steps, and remove them", () => {
  let weeks = [];
  const r1 = A.addWeekGoal(weeks, "2026-12-03", "Finish the logo", ctx());
  assert.equal(r1.ok, true);
  weeks = r1.weeks;
  const list1 = A.weekGoalsOf(weeks, "2026-12-04");              // any day of the week finds the same week
  assert.deepEqual([list1.length, list1[0].title, list1[0].parentId, list1[0].goalId, list1[0].ai], [1, "Finish the logo", "", "", undefined], "a goal of your own needs no parent");
  assert.equal(A.addWeekGoal(weeks, "2026-12-03", "  finish the LOGO ", ctx()).ok, false, "not twice");
  assert.match(A.addWeekGoal(weeks, "2026-12-03", "  ", ctx()).error, /Write the goal/);
  weeks = A.setWeekGoalDone(weeks, "2026-12-03", list1[0].id, true, ctx()).weeks;
  assert.equal(A.weekGoalsOf(weeks, "2026-12-03")[0].done, true);
  // an AI goal with steps keeps working next to it
  const ops = [goalOp(), { op: "weekgoal.create", ref: "w1", weekStart: "2026-11-30", title: "Order the samples", goal: "g1", steps: ["Pick sizes", "Pay"], why: "w", sensitive: false }];
  const made = A.apply(ops, [0, 1], Object.assign(empty(), { weeks: weeks }), ctx());
  weeks = made.state.weeks;
  const both = A.weekGoalsOf(weeks, "2026-12-03");
  assert.deepEqual(both.map((g) => g.title), ["Finish the logo", "Order the samples"]);
  const ai = both[1];
  weeks = A.setWeekStepDone(weeks, "2026-12-03", ai.id, ai.steps[0].id, true, ctx()).weeks;
  assert.deepEqual(A.weekGoalsOf(weeks, "2026-12-03")[1].steps.map((s) => s.done), [true, false]);
  weeks = A.removeWeekGoal(weeks, "2026-12-03", list1[0].id, ctx()).weeks;
  assert.deepEqual(A.weekGoalsOf(weeks, "2026-12-03").map((g) => g.title), ["Order the samples"]);
});

test("weekly goals: a new goal can be linked to a SMART goal or a plan item, with steps", () => {
  const r = A.addWeekGoal([], "2026-12-03", "Choose a manufacturer", ctx({ goalId: "g_long", parentId: "n_m1", steps: ["Email three", "  ", "Compare quotes"] }));
  assert.equal(r.ok, true);
  const g = A.weekGoalsOf(r.weeks, "2026-12-03")[0];
  assert.deepEqual([g.goalId, g.parentId, g.steps.map((s) => s.text), g.steps.map((s) => s.done)], ["g_long", "n_m1", ["Email three", "Compare quotes"], [false, false]], "blank steps are dropped");
  const none = A.addWeekGoal([], "2026-12-03", "Call the bank", ctx({ goalId: 7, parentId: null }));
  const n = A.weekGoalsOf(none.weeks, "2026-12-03")[0];
  assert.deepEqual([n.goalId, n.parentId], ["", ""], "anything that is not an id means independent");
});

test("weekly goals: editing changes only what is named and keeps the ticks on steps whose words are unchanged", () => {
  let weeks = A.addWeekGoal([], "2026-12-03", "Choose a manufacturer", ctx({ steps: ["Email three", "Compare quotes"] })).weeks;
  const g0 = A.weekGoalsOf(weeks, "2026-12-03")[0];
  weeks = A.setWeekStepDone(weeks, "2026-12-03", g0.id, g0.steps[0].id, true, ctx()).weeks;
  const link = A.editWeekGoal(weeks, "2026-12-03", g0.id, { goalId: "g_long" }, ctx());
  assert.equal(link.ok, true);
  let g = A.weekGoalsOf(link.weeks, "2026-12-03")[0];
  assert.deepEqual([g.title, g.goalId, g.steps.map((s) => s.done)], ["Choose a manufacturer", "g_long", [true, false]], "linking leaves the title and steps alone");
  const steps = A.editWeekGoal(link.weeks, "2026-12-03", g0.id, { steps: ["Email three", "Visit one", "compare   QUOTES"] }, ctx());
  g = A.weekGoalsOf(steps.weeks, "2026-12-03")[0];
  assert.deepEqual(g.steps.map((s) => [s.text, s.done]), [["Email three", true], ["Visit one", false], ["Compare quotes", false]], "a step with the same words keeps its tick, wherever it moved");
  const unlink = A.editWeekGoal(steps.weeks, "2026-12-03", g0.id, { goalId: "", parentId: "" }, ctx());
  g = A.weekGoalsOf(unlink.weeks, "2026-12-03")[0];
  assert.deepEqual([g.goalId, g.parentId], ["", ""], "it can go back to independent");
});

test("weekly goals: editing is refused cleanly for blank or repeated titles, a missing goal, and too many steps", () => {
  const mk = ctx();                                            // one id counter, so the two goals do not share an id
  let weeks = A.addWeekGoal([], "2026-12-03", "One", mk).weeks;
  weeks = A.addWeekGoal(weeks, "2026-12-03", "Two", mk).weeks;
  const [one, two] = A.weekGoalsOf(weeks, "2026-12-03");
  assert.match(A.editWeekGoal(weeks, "2026-12-03", one.id, { title: "  " }, ctx()).error, /Write the goal/);
  assert.match(A.editWeekGoal(weeks, "2026-12-03", one.id, { title: " TWO " }, ctx()).error, /already have that goal/);
  assert.equal(A.editWeekGoal(weeks, "2026-12-03", one.id, { title: "ONE" }, ctx()).ok, true, "its own title in other letters is fine");
  assert.match(A.editWeekGoal(weeks, "2026-12-03", "wg_missing", { title: "x" }, ctx()).error, /isn't there any more/);
  assert.match(A.editWeekGoal(weeks, "2026-12-03", two.id, { addStep: "  " }, ctx()).error, /Write the step/);
  const many = A.editWeekGoal(weeks, "2026-12-03", two.id, { steps: Array.from({ length: 15 }, (_, i) => "Step " + i) }, ctx());
  assert.equal(A.weekGoalsOf(many.weeks, "2026-12-03")[1].steps.length, 12, "a goal holds twelve steps");
  assert.match(A.editWeekGoal(many.weeks, "2026-12-03", two.id, { addStep: "One more" }, ctx()).error, /twelve/);
  const after = A.editWeekGoal(weeks, "2026-12-03", one.id, { addStep: "A step" }, ctx());
  const stepId = A.weekGoalsOf(after.weeks, "2026-12-03")[0].steps[0].id;
  assert.deepEqual(A.weekGoalsOf(A.editWeekGoal(after.weeks, "2026-12-03", one.id, { removeStep: stepId }, ctx()).weeks, "2026-12-03")[0].steps, [], "a step can be removed");
});

test("a plan may repeat a task on later days: only tasks from before the plan count as the two-week duplicate", () => {
  const rep = [goalOp(), taskOp({ ref: "t1", text: "Check where you are", date: "2026-12-04", time: undefined }), taskOp({ ref: "t2", text: "Check where you are", date: "2026-12-11", time: undefined })];
  const one = A.apply(rep, all(rep), empty(), ctx());
  assert.equal(one.state.tasks.length, 2, "both weeks' checks are made");
  assert.ok(!one.skipped.length, "nothing is called a duplicate");
  const first = A.apply(rep.slice(0, 2), [0, 1], empty(), ctx()).state;
  const later = A.apply([goalOp({ ref: "g1" }), taskOp({ ref: "t9", text: "Check where you are", date: "2026-12-08", time: undefined })], [0, 1], first, ctx({ runId: "run_2" }));
  assert.ok(later.skipped.some((s) => /already have this task/.test(s.reason)), "a task from an earlier plan, within two weeks, is still a duplicate");
});

test("a habit you already have is shown as already there and switched off", () => {
  const ops = [goalOp(), { op: "habit.create", ref: "h1", name: "Look at Reach $100k revenue", goal: "g1", durationMin: 5, why: "w", sensitive: false }];
  const fresh = A.preview(ops, Object.assign(empty(), { habits: [] }), ctx());
  assert.equal(fresh[1].status, "new");
  const again = A.preview(ops, Object.assign(empty(), { habits: [{ id: "hb1", name: "look at reach $100k revenue" }] }), ctx());
  assert.equal(again[1].status, "duplicate");
  assert.equal(again[1].checked, false);
  const archived = A.preview(ops, Object.assign(empty(), { habits: [{ id: "hb1", name: "Look at Reach $100k revenue", archivedAt: 5 }] }), ctx());
  assert.equal(archived[1].status, "new", "an archived habit does not count");
});

/* ---------------- SMART goal plans: checkpoints, priorities, dependencies ---------------- */

const GL2 = require("../../js/goals-logic.js");
const smartGoalState = () => ({ goals: [{ id: "g9", name: "Launch my brand", targetDate: "2028-12-05", trackMode: "metrics", metrics: [], milestones: [{ id: "c1", text: "Samples approved", due: "2027-02-01", requirement: "3 approved" }, { id: "c2", text: "First run", due: "2027-05-01" }], createdAt: 1 }], tasks: [], nodes: [], links: [], weeks: [], days: [], habits: [] });

test("milestone.create adds a checkpoint to the goal, in the order given, with its requirement, priority and what it comes after", () => {
  const ops = [
    { op: "milestone.create", ref: "k1", goal: "g9", text: "Store live", due: "2027-06-01", requirement: "A test order is taken", priority: "high", dependsOn: ["c2"], why: "w", sensitive: false },
    { op: "milestone.create", ref: "k2", goal: "g9", text: "First 50 orders", due: "2027-09-01", requirement: "50 shipped", dependsOn: ["k1"], assumed: true, why: "w", sensitive: false }];
  const prev = A.preview(ops, smartGoalState(), ctx());
  assert.deepEqual(prev.map((r) => [r.kind, r.status, r.checked]), [["Checkpoint", "new", true], ["Checkpoint", "new", false]], "an assumption is switched off until you switch it on");
  assert.match(prev[1].warning, /assumption/i);
  const r = A.apply(ops, [0, 1], smartGoalState(), ctx());
  const g = r.state.goals[0], [a, b] = g.milestones.slice(2);
  assert.deepEqual([g.milestones.length, a.text, a.requirement, a.priority, a.dependsOn, a.basis], [4, "Store live", "A test order is taken", "high", ["c2"], "ai"]);
  assert.deepEqual([b.dependsOn, b.basis], [[a.id], "assumed"], "a later checkpoint can come after one made in the same answer");
  assert.equal(r.counts.checkpoints, 2);
  const again = A.apply(ops, [0, 1], r.state, ctx({ runId: "run_2" }));
  assert.equal(again.state.goals[0].milestones.length, 4, "the same answer twice adds nothing");
  assert.ok(again.skipped.some((s) => /already have this checkpoint/.test(s.reason)));
  const undone = A.undo(r.state, r.undo, ctx());
  assert.equal(undone.state.goals[0].milestones.length, 2, "undo takes the checkpoints back");
  assert.equal(A.apply([{ op: "milestone.create", ref: "k", goal: "nope", text: "x", requirement: "y", why: "w" }], [0], smartGoalState(), ctx()).skipped.length, 1);
});

test("plan items carry a priority, what they come after and the checkpoints they work toward, and are as far along as those checkpoints", () => {
  const PLm = require("../../js/plan-logic.js");
  const ops = [
    { op: "node.create", ref: "y1", nodeType: "objective", title: "2027: Samples", goal: "g9", year: 2027, due: "2027-12-31", priority: "high", checkpoints: ["c1"], criteria: "3 approved", why: "w", sensitive: false },
    { op: "node.create", ref: "y2", nodeType: "objective", title: "2028: Run", goal: "g9", year: 2028, priority: "medium", dependsOn: ["y1"], checkpoints: ["c2"], why: "w", sensitive: false },
    { op: "weekgoal.create", ref: "w1", weekStart: "2026-12-07", title: "Work toward Samples", goal: "g9", criteria: "3 approved", due: "2026-12-13", priority: "high", why: "w", sensitive: false },
    { op: "task.create", ref: "t1", text: "Checkpoint: Samples approved", date: "2027-02-01", goal: "g9", checkpoint: "c1", parent: "w1", why: "w", sensitive: false }];
  const r = A.apply(ops, [0, 1, 2, 3], smartGoalState(), ctx());
  const [y1, y2] = PLm.liveNodes(r.state.nodes);
  assert.deepEqual([y1.priority, y1.measure, y1.checkpointIds, y1.smartGoalId], ["high", "checkpoint", ["c1"], "g9"]);
  assert.deepEqual([y2.dependsOn, y2.priority], [[y1.id], "medium"]);
  const wg = r.state.weeks[0].goals[0];
  assert.deepEqual([wg.criteria, wg.due, wg.priority], ["3 approved", "2026-12-13", "high"]);
  const t = r.state.tasks[0], g = r.state.goals[0];
  assert.deepEqual([t.kind, g.milestones[0].taskId], ["deadline", t.id], "the checkpoint now has its task: finishing the task reaches it");
  assert.equal(g.milestones[1].taskId, undefined);
  const model = PLm.model({ nodes: r.state.nodes, tasks: r.state.tasks, goals: r.state.goals, links: r.state.links, settings: {}, today: "2026-12-05" });
  assert.equal(model.progress(y1.id).pct, 0);
  const done = PLm.model({ nodes: r.state.nodes, tasks: r.state.tasks.map((x) => Object.assign({}, x, { completed: true })), goals: r.state.goals, links: r.state.links, settings: {}, today: "2026-12-05" });
  assert.equal(done.progress(y1.id).pct, 100, "finishing the checkpoint's task finishes the yearly objective that works toward it");
  assert.equal(done.progress(y2.id).pct, 0);
  assert.match(done.progress(y1.id).note, /1 of 1 checkpoint reached/);
  assert.equal(PLm.editNode(r.state.nodes, y1.id, { title: "2027: Samples approved" }, {}).node.measure, "checkpoint", "editing the words keeps it measured by its checkpoints");
  assert.equal(GL2.progress(g, r.state.tasks.map((x) => Object.assign({}, x, { completed: true }))).done, 1);
  const undone = A.undo(r.state, r.undo, ctx());
  assert.equal(undone.state.goals[0].milestones[0].taskId, undefined, "undo unlinks the checkpoint from the task that was taken back");
});
