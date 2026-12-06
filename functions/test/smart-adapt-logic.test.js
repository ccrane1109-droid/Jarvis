"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const A = require("../../js/smart-adapt-logic.js");
const GL = require("../../js/goals-logic.js");

const TODAY = "2026-12-05";             // a Saturday
const NOW = Date.parse("2026-12-05T15:00:00Z");
const ctx = { now: NOW, today: TODAY, makeId: (p) => p + "_new" };
const goal = (o) => Object.assign({ id: "g", name: "Launch the brand", trackMode: "milestones", priority: "medium", createdAt: Date.parse("2026-09-01T12:00:00Z"), startDate: "2026-09-01", targetDate: "2027-09-01",
  milestones: [{ id: "c1", text: "Samples approved", due: "2026-11-20", requirement: "3 approved" }, { id: "c2", text: "First run", due: "2027-01-20", dependsOn: ["c1"] }, { id: "c3", text: "Store live", due: "2027-03-20", dependsOn: ["c2"] }] }, o || {});
const empty = { nodes: [], weeks: [], tasks: [] };
const ids = (l) => l.map((s) => s.id.split(":")[0]);
const one = (l, kind) => l.filter((s) => s.kind === kind)[0];

test("a goal that is going to plan has nothing to suggest, and reading changes nothing", () => {
  const g = goal({ milestones: [{ id: "c1", text: "A", due: "2027-02-01" }, { id: "c2", text: "B", due: "2027-05-01", dependsOn: ["c1"] }] }), before = JSON.stringify(g);
  assert.deepEqual(A.suggest(g, empty, TODAY), []);
  A.suggest(goal(), empty, TODAY);
  assert.equal(JSON.stringify(g), before);
});

test("overdue: a new date is asked for, a week from today is filled in and flagged as an assumption", () => {
  const s = one(A.suggest(goal(), empty, TODAY), "overdue");
  assert.equal(s.tone, "warn");
  assert.equal(s.fields[0].value, "2026-12-12");
  assert.match(s.assumed, /assumption/i);
  assert.match(s.why, /due Nov 20/);
  assert.ok(s.effects.some((e) => /First run/.test(e)), "what comes after is shown before approving");
});

test("overdue: approving moves it, pushes what follows only as far as needed keeping the gap, and records why", () => {
  const goals = [goal()], r = A.apply(goals, "g", one(A.suggest(goals[0], empty, TODAY), "overdue").id, { due: "2027-01-10" }, empty, TODAY, ctx);
  assert.ok(r.ok);
  const due = (id) => r.goal.milestones.filter((m) => m.id === id)[0].due;
  assert.equal(due("c1"), "2027-01-10");
  assert.equal(due("c2"), "2027-03-12", "c2 kept its 61-day gap after c1");
  assert.equal(due("c3"), "2027-05-10", "c3 comes after c2, so it moved too, keeping its own 59-day gap");
  const small = A.apply(goals, "g", one(A.suggest(goals[0], empty, TODAY), "overdue").id, { due: "2026-12-12" }, empty, TODAY, ctx);
  assert.equal(small.goal.milestones.filter((m) => m.id === "c2")[0].due, "2027-02-11", "a small slip pushes c2 only as far as the gap needs");
  assert.equal(small.goal.milestones.filter((m) => m.id === "c3")[0].due, "2027-04-11");
  assert.match(r.goal.history.slice(-1)[0].text, /Adjusted with your approval/);
  assert.equal(r.goal.history.slice(-1)[0].kind, "adjust");
  assert.ok(r.goal.dismissed.length === 1, "an approved suggestion is not offered again");
  assert.equal(one(A.suggest(r.goal, empty, TODAY), "overdue"), undefined);
  assert.equal(goals[0].milestones[0].due, "2026-11-20", "the saved goal was not touched; the page saves the result");
});

test("overdue: a date in the past, or none, is refused and nothing changes", () => {
  const goals = [goal()], id = one(A.suggest(goals[0], empty, TODAY), "overdue").id;
  assert.equal(A.apply(goals, "g", id, { due: "2026-12-01" }, empty, TODAY, ctx).ok, false);
  assert.equal(A.apply(goals, "g", id, { due: "" }, empty, TODAY, ctx).ok, false);
  assert.equal(A.apply(goals, "g", "overdue:nope", { due: "2027-01-01" }, empty, TODAY, ctx).ok, false);
});

test("moving a checkpoint moves its own task (unless locked), so the link and the Calendar stay together", () => {
  const g = goal({ milestones: [{ id: "c1", text: "Samples approved", due: "2026-11-20", taskId: "t1" }] });
  const tasks = [{ id: "t1", text: "Checkpoint: Samples approved", date: "2026-11-20", goalId: "g", milestoneId: "c1", kind: "deadline", completed: false }, { id: "t2", text: "Other", date: "2026-11-20", goalId: "g", completed: false }];
  const r = A.apply([g], "g", "overdue:c1:2026-11-20", { due: "2026-12-15" }, { nodes: [], weeks: [], tasks: tasks }, TODAY, ctx);
  assert.ok(r.ok);
  assert.deepEqual(r.state.tasks.map((t) => [t.id, t.date]), [["t1", "2026-12-15"], ["t2", "2026-11-20"]], "only the checkpoint's task moved, and it kept its goal and checkpoint ids");
  assert.equal(r.state.tasks[0].milestoneId, "c1");
  const locked = A.apply([g], "g", "overdue:c1:2026-11-20", { due: "2026-12-15" }, { nodes: [], weeks: [], tasks: [Object.assign({}, tasks[0], { locked: true })] }, TODAY, ctx);
  assert.equal(locked.state.tasks, undefined, "a locked task is left alone");
  assert.match(locked.summary, /locked/);
});

test("early: finishing a checkpoint ahead offers to bring the next one forward, never before today or before what it waits for", () => {
  const g = goal({ milestones: [{ id: "c1", text: "Samples approved", due: "2026-12-30", done: true, doneAt: Date.parse("2026-12-01T12:00:00Z") }, { id: "c2", text: "First run", due: "2027-01-20", dependsOn: ["c1"] }] });
  const s = one(A.suggest(g, empty, TODAY), "early");
  assert.match(s.title, /29 days early/);
  assert.equal(s.fields[0].value, "2026-12-22", "29 days saved");
  const r = A.apply([g], "g", s.id, { d_c2: "2026-12-22" }, empty, TODAY, ctx);
  assert.equal(r.goal.milestones[1].due, "2026-12-22");
  assert.equal(A.apply([g], "g", s.id, { d_c2: "2026-12-01" }, empty, TODAY, ctx).ok, false, "not before today");
  const two = goal({ milestones: [{ id: "c1", text: "A", due: "2027-01-31", done: true, doneAt: Date.parse("2026-12-01T12:00:00Z") }, { id: "c2", text: "B", due: "2027-02-10", due0: 1, dependsOn: ["c1"] }, { id: "c3", text: "C", due: "2027-03-01", dependsOn: ["c1", "x"] }, { id: "x", text: "X", due: "2027-02-20" }] });
  const f = one(A.suggest(two, empty, TODAY), "early").fields;
  assert.equal(f.filter((x) => x.name === "d_c3")[0].value, "2027-02-20", "it can't come before something else it waits for");
  assert.equal(A.suggest(goal({ milestones: [{ id: "c1", text: "A", due: "2026-12-10", done: true, doneAt: Date.parse("2026-12-04T12:00:00Z") }, { id: "c2", text: "B", due: "2027-03-01", dependsOn: ["c1"] }] }), empty, TODAY).length, 0, "a day or two early is not worth a suggestion");
});

test("target: a passed target date asks for a new one (empty when nothing suggests it); checkpoints past it offer the last one", () => {
  const passed = goal({ targetDate: "2026-12-01", milestones: [{ id: "c1", text: "A", due: "2026-11-01", done: true }] });
  const s = one(A.suggest(passed, empty, TODAY), "target");
  assert.equal(s.fields[0].value, "", "no date is invented");
  const past = goal({ targetDate: "2027-02-01", milestones: [{ id: "c1", text: "A", due: "2027-01-01" }, { id: "c2", text: "B", due: "2027-04-15", dependsOn: ["c1"] }] });
  const t = one(A.suggest(past, empty, TODAY), "target");
  assert.equal(t.fields[0].value, "2027-04-15");
  assert.match(t.why, /dated after/);
  const r = A.apply([past], "g", t.id, { targetDate: "2027-04-15" }, empty, TODAY, ctx);
  assert.equal(r.goal.targetDate, "2027-04-15");
  assert.equal(r.goal.milestones.length, 2, "the checkpoints are not touched");
  assert.equal(A.apply([past], "g", t.id, { targetDate: "" }, empty, TODAY, ctx).ok, false);
});

test("obstacle: it becomes a checkpoint with a date you give, and the checkpoint it blocks comes after it", () => {
  const g = goal({ milestones: [{ id: "c1", text: "A", due: "2027-02-01" }], obstacles: [{ id: "o1", at: NOW, text: "Supplier minimum order is too high", resolved: false }] });
  const s = one(A.suggest(g, empty, TODAY), "obstacle");
  assert.equal(s.fields[0].value, "2027-02-01");
  assert.match(s.assumed, /assumption/i);
  assert.equal(s.fields[1].value, "c1");
  const r = A.apply([g], "g", s.id, { due: "2027-01-10", blocks: "c1" }, empty, TODAY, ctx);
  assert.ok(r.ok);
  const added = r.goal.milestones.filter((m) => m.id === "milestone_new")[0];
  assert.deepEqual([added.text, added.due], ["Clear: Supplier minimum order is too high", "2027-01-10"]);
  assert.deepEqual(r.goal.milestones.filter((m) => m.id === "c1")[0].dependsOn, ["milestone_new"]);
  assert.equal(r.goal.obstacles[0].resolved, false, "the obstacle stays open until you say it is resolved");
  assert.equal(one(A.suggest(r.goal, empty, TODAY), "obstacle"), undefined);
  assert.equal(A.suggest(goal({ obstacles: [{ id: "o1", text: "Done now", resolved: true }], milestones: [{ id: "c1", text: "A", due: "2027-02-01" }] }), empty, TODAY).some((x) => x.kind === "obstacle"), false);
});

test("priority: only open, unlocked plan items that still carry the old priority change", () => {
  const g = goal({ milestones: [{ id: "c1", text: "A", due: "2027-02-01" }], priority: "high", priorityShift: { from: "medium", to: "high", at: 111 } });
  const st = { nodes: [{ id: "n1", smartGoalId: "g", type: "priority", priority: "medium" }, { id: "n2", smartGoalId: "g", type: "milestone", priority: "medium", locked: true }, { id: "n3", smartGoalId: "g", type: "milestone", priority: "high" }, { id: "n4", smartGoalId: "other", priority: "low" }, { id: "n5", smartGoalId: "g", type: "milestone", doneAt: "2026-12-01" }],
    weeks: [{ id: "wk_1", weekStart: "2026-12-07", goals: [{ id: "w1", goalId: "g", title: "x", priority: "medium" }, { id: "w2", goalId: "g", title: "y", done: true }] }],
    tasks: [{ id: "t1", goalId: "g", text: "a", priority: "medium", date: TODAY }, { id: "t2", goalId: "g", text: "b", priority: "low", date: TODAY, completed: true }, { id: "t3", goalId: "g", text: "c", date: TODAY, locked: true }, { id: "t4", text: "d", priority: "low" }] };
  const s = one(A.suggest(g, st, TODAY), "priority");
  assert.match(s.effects[0], /1 yearly, quarterly or monthly goal, 1 weekly goal, 1 task/);
  assert.match(s.effects[1], /2 locked items stay/);
  const r = A.apply([g], "g", s.id, {}, st, TODAY, ctx);
  assert.deepEqual(r.state.nodes.map((n) => [n.id, n.priority]), [["n1", "high"], ["n2", "medium"], ["n3", "high"], ["n4", "low"], ["n5", undefined]]);
  assert.equal(r.state.weeks[0].goals[0].priority, "high");
  assert.equal(r.state.tasks.filter((t) => t.id === "t1")[0].priority, "high");
  assert.equal(r.state.tasks.filter((t) => t.id === "t2")[0].priority, "low", "a finished task keeps what it had");
  assert.equal(r.state.tasks.filter((t) => t.id === "t4")[0].priority, "low", "another goal's task is not touched");
  assert.equal(A.suggest(r.goal, { nodes: r.state.nodes, weeks: r.state.weeks, tasks: r.state.tasks }, TODAY).some((x) => x.kind === "priority"), false);
  assert.equal(A.suggest(goal({ priority: "high", priorityShift: { from: "medium", to: "high", at: 1 } }), empty, TODAY).some((x) => x.kind === "priority"), false, "no plan items, nothing to suggest");
  const sg = GL.setPriority([goal()], "g", "high", { now: 5 }).goal;
  assert.deepEqual(sg.priorityShift, { from: "medium", to: "high", at: 5 }, "changing the priority leaves a marker the suggestion reads");
  assert.equal(GL.setPriority([sg], "g", "high", { now: 6 }).goal.priorityShift.at, 5, "setting the same priority again is not a change");
});

test("missed tasks: moved to the next planner days with room (free minutes), two a day at most, link kept, deadline tasks left to their checkpoint", () => {
  const g = goal({ milestones: [{ id: "c1", text: "A", due: "2027-02-01" }] });
  const mk = (id, date, o) => Object.assign({ id: id, text: "Work " + id, date: date, goalId: "g", weekGoalId: "w1", completed: false, durationMin: 60 }, o || {});
  const tasks = [mk("a", "2026-11-30"), mk("b", "2026-12-01"), mk("c", "2026-12-02"), mk("d", "2026-12-03", { kind: "deadline", milestoneId: "c1" }), mk("e", "2026-12-03", { locked: true }), mk("f", "2026-12-03", { completed: true })];
  const st = { nodes: [], weeks: [], tasks: tasks };
  const free = { "2026-12-07": 30, "2026-12-08": 120, "2026-12-09": 480 };         // Mon has room for nothing, Tue for one, Wed for all
  const s = one(A.suggest(g, st, TODAY, { free: free }), "missed");
  assert.match(s.title, /3 tasks are past their day/);
  assert.ok(s.effects.some((e) => /1 locked task stays/.test(e)));
  assert.match(s.why, /around your calendar, school, work and rest/);
  const r = A.apply([g], "g", s.id, {}, st, TODAY, ctx, { free: free });
  assert.deepEqual(r.state.tasks.filter((t) => ["a", "b", "c"].indexOf(t.id) !== -1).map((t) => [t.id, t.date]), [["a", "2026-12-08"], ["b", "2026-12-09"], ["c", "2026-12-09"]]);
  assert.equal(r.state.tasks.filter((t) => t.id === "a")[0].weekGoalId, "w1", "the link to the weekly goal is kept");
  assert.equal(r.state.tasks.filter((t) => t.id === "d")[0].date, "2026-12-03", "a checkpoint's deadline task is not moved by this");
  assert.equal(r.state.tasks.filter((t) => t.id === "e")[0].date, "2026-12-03", "a locked task stays");
  assert.equal(A.suggest(r.goal, { nodes: [], weeks: [], tasks: r.state.tasks }, TODAY, { free: free }).some((x) => x.kind === "missed"), false);
  const noRoom = A.suggest(g, st, TODAY, { free: { "2026-12-07": 0 } });
  assert.equal(noRoom.some((x) => x.kind === "missed"), true, "a day without a free minute is skipped, later days are used");
  const none = A.suggest(g, { nodes: [], weeks: [], tasks: [mk("z", "2026-12-01")] }, TODAY, { free: Object.fromEntries(Array.from({ length: 14 }, (_, i) => [GL.addDays(TODAY, i), 0])) });
  assert.equal(none.some((x) => x.kind === "missed"), false, "no day with room: nothing is offered, nothing is invented");
});

test("sync: a task left on an old checkpoint date follows the checkpoint", () => {
  const g = goal({ milestones: [{ id: "c1", text: "A", due: "2027-02-10", taskId: "t1" }] });
  const st = { nodes: [], weeks: [], tasks: [{ id: "t1", text: "Checkpoint: A", date: "2027-02-01", goalId: "g", milestoneId: "c1", kind: "deadline", completed: false }] };
  const s = one(A.suggest(g, st, TODAY), "sync");
  assert.match(s.effects[0], /Feb 1 → Feb 10/);
  assert.equal(A.apply([g], "g", s.id, {}, st, TODAY, ctx).state.tasks[0].date, "2027-02-10");
});

test("review: an adjustment asked for in a review needs the checkpoint and the date from you", () => {
  const g = goal({ milestones: [{ id: "c1", text: "A", due: "2027-02-01" }, { id: "c2", text: "B", due: "2027-03-01", dependsOn: ["c1"] }], reviews: [{ id: "r1", kind: "weekly", period: "2026-W48", at: NOW, adjust: true, answers: { adjust: "Yes, the supplier is slower than I thought" } }] });
  const s = one(A.suggest(g, empty, TODAY), "review");
  assert.match(s.why, /supplier is slower/);
  assert.deepEqual(s.fields.map((f) => [f.name, f.value]), [["checkpoint", ""], ["due", ""]], "nothing is chosen for you");
  assert.equal(A.apply([g], "g", s.id, { checkpoint: "", due: "2027-02-20" }, empty, TODAY, ctx).ok, false);
  const r = A.apply([g], "g", s.id, { checkpoint: "c1", due: "2027-02-20" }, empty, TODAY, ctx);
  assert.deepEqual(r.goal.milestones.map((m) => m.due), ["2027-02-20", "2027-03-20"], "B keeps its 28-day gap after A");
  const none = goal({ milestones: [], reviews: g.reviews });
  const o = one(A.suggest(none, empty, TODAY), "review");
  assert.equal(o.open, "timebound", "with no checkpoint there is nothing to move: it opens the steps");
  assert.deepEqual(A.apply([none], "g", o.id, {}, empty, TODAY, ctx).open, "timebound");
});

test("pace: well behind with nothing overdue gets no automatic change, only a pointer to the steps", () => {
  const g = goal({ trackMode: "metrics", metrics: [{ id: "m1", name: "Sales", kind: "money", start: 0, current: 100, target: 50000 }], targetDate: "2027-03-01", milestones: [] });
  const s = one(A.suggest(g, empty, TODAY), "pace");
  assert.equal(s.tone, "warn");
  assert.equal(s.open, "timebound");
  assert.equal(s.fields.length, 0);
  assert.deepEqual(A.apply([g], "g", s.id, {}, empty, TODAY, ctx).goal, g, "nothing about the goal changed");
});

test("done: when everything is reached the goal can be marked complete", () => {
  const g = goal({ milestones: [{ id: "c1", text: "A", due: "2027-02-01", done: true }] });
  const s = one(A.suggest(g, empty, TODAY), "done");
  const r = A.apply([g], "g", s.id, {}, empty, TODAY, ctx);
  assert.equal(r.goal.completed, true);
  assert.deepEqual(A.suggest(r.goal, empty, TODAY), [], "a completed goal has no suggestions");
});

test("dismiss: not offered again, nothing else changes; restore brings them back", () => {
  const g = goal(), id = one(A.suggest(g, empty, TODAY), "overdue").id, d = A.dismiss([g], "g", id, ctx);
  assert.ok(d.ok);
  assert.deepEqual(d.goal.milestones, g.milestones);
  assert.equal(one(A.suggest(d.goal, empty, TODAY), "overdue"), undefined);
  assert.ok(one(A.suggest(d.goal, empty, TODAY, { all: true }), "overdue"), "all: true still lists it");
  assert.equal(one(A.suggest(A.restore([d.goal], "g", ctx).goal, empty, TODAY), "overdue").id, id);
  const moved = A.apply([goal({ milestones: [{ id: "c1", text: "Samples approved", due: "2026-11-20" }] })], "g", id.replace(/c1:.*/, "c1:2026-11-20"), { due: "2026-12-15" }, empty, TODAY, ctx);
  assert.ok(moved.ok);
  const again = goal({ milestones: [{ id: "c1", text: "Samples approved", due: "2026-12-15" }] }), later = A.suggest(Object.assign({}, again, { dismissed: moved.goal.dismissed }), empty, "2026-12-20");
  assert.ok(one(later, "overdue"), "if it slips again it is a new suggestion (the id carries the date)");
});

test("every suggestion explains itself and approving changes nothing silently", () => {
  const g = goal({ obstacles: [{ id: "o1", text: "Blocked", resolved: false }], priority: "high", priorityShift: { from: "low", to: "high", at: 3 } });
  const st = { nodes: [{ id: "n1", smartGoalId: "g", type: "priority", priority: "low" }], weeks: [], tasks: [{ id: "t1", goalId: "g", text: "x", date: "2026-11-30", priority: "low" }] };
  const all = A.suggest(g, st, TODAY);
  assert.ok(all.length >= 4);
  all.forEach((s) => { assert.ok(s.why && s.why.length > 10, s.kind + " has a reason"); assert.ok(s.title, s.kind + " has a title"); assert.ok(s.applyLabel); });
  const before = JSON.stringify([g, st]);
  A.suggest(g, st, TODAY);
  A.apply([g], "g", one(all, "overdue").id, { due: "2026-12-20" }, st, TODAY, ctx);
  assert.equal(JSON.stringify([g, st]), before, "apply returns new lists; the inputs are never changed in place");
});

test("repace: a number that is behind gets the pace it needs, the pace it has had and an estimated new date (a guess to change); an absurd estimate is not offered", () => {
  const g = goal({ trackMode: "metrics", milestones: [], startDate: "2026-09-01", targetDate: "2027-03-01", metrics: [{ id: "m1", name: "Pushups", kind: "number", unit: "reps", start: 0, current: 400, target: 1000 }] });
  const s = one(A.suggest(g, empty, TODAY), "repace");
  assert.ok(s, "offered: " + ids(A.suggest(g, empty, TODAY)).join(","));
  assert.match(s.title, /“Pushups” is behind the pace/);
  assert.match(s.why, /400 reps in 95 days/);
  assert.match(s.why, /it needs about 48\.8 reps a week from now/);
  assert.equal(s.fields[0].value, "2027-04-27", "600 left at 4.2 a day is 143 days from today");
  assert.match(s.assumed, /assumes your pace stays the same/);
  const r = A.apply([g], "g", s.id, { targetDate: "2027-05-15" }, empty, TODAY, ctx);
  assert.equal(r.goal.targetDate, "2027-05-15");
  assert.deepEqual(r.goal.metrics, g.metrics, "only the date moved");
  assert.equal(A.apply([g], "g", s.id, { targetDate: "2026-12-01" }, empty, TODAY, ctx).ok, false);
  const flat = goal({ trackMode: "metrics", milestones: [], startDate: "2026-09-01", targetDate: "2027-03-01", metrics: [{ id: "m1", name: "Pushups", kind: "number", start: 0, current: 0, target: 1000 }] });
  assert.equal(one(A.suggest(flat, empty, TODAY), "repace"), undefined, "no movement: no projection");
  assert.ok(one(A.suggest(flat, empty, TODAY), "pace"), "it falls back to pointing at the steps");
  const ok = goal({ trackMode: "metrics", milestones: [], startDate: "2026-09-01", targetDate: "2027-03-01", metrics: [{ id: "m1", name: "Pushups", kind: "number", start: 0, current: 800, target: 1000 }] });
  assert.equal(one(A.suggest(ok, empty, TODAY), "repace"), undefined, "ahead of the pace: nothing to move");
});
