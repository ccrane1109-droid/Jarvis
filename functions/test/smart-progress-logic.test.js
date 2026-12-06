"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../../js/smart-progress-logic.js");
const GL = require("../../js/goals-logic.js");

const TODAY = "2026-12-05";
const goal = (o) => Object.assign({ id: "g", name: "Reach $50k", trackMode: "metrics", createdAt: Date.parse("2026-09-01T12:00:00Z"), startDate: "2026-09-01", targetDate: "2028-09-01",
  metrics: [{ id: "m1", name: "Sales", kind: "money", start: 0, current: 5000, target: 50000 }],
  milestones: [{ id: "c1", text: "Samples approved", due: "2026-11-01", requirement: "3 approved" }, { id: "c2", text: "First run", due: "2027-02-01", dependsOn: ["c1"] }, { id: "c3", text: "Store live", due: "2027-03-01", dependsOn: ["c1"] }] }, o || {});

test("checkpoints: in the order they have to happen, with what is true of each today", () => {
  const cps = P.checkpoints(goal(), [], TODAY);
  assert.deepEqual(cps.map((c) => c.id), ["c1", "c2", "c3"]);
  const [c1, c2] = cps;
  assert.deepEqual([c1.overdue, c1.ready, c1.daysUntil], [true, true, -34]);
  assert.deepEqual([c2.ready, c2.blockedBy.map((b) => b.id)], [false, ["c1"]]);
  const done = P.checkpoints(goal({ milestones: goal().milestones.map((m) => (m.id === "c1" ? Object.assign({}, m, { done: true }) : m)) }), [], TODAY);
  assert.deepEqual(done.map((c) => [c.id, c.ready]), [["c1", false], ["c2", true], ["c3", true]], "finishing one frees the ones that came after it");
  const early = goal({ milestones: [{ id: "a", text: "A", due: "2027-05-01", dependsOn: ["b"] }, { id: "b", text: "B", due: "2027-08-01" }] });
  assert.deepEqual(P.checkpoints(early, [], TODAY).map((c) => c.id), ["b", "a"], "a dependency comes first even when its date is later");
});

test("a checkpoint with a linked task is done when the task is: finishing the task updates the goal", () => {
  const g = goal({ milestones: [{ id: "c1", text: "Samples approved", due: "2026-12-20", taskId: "t1" }] });
  assert.equal(P.checkpoints(g, [{ id: "t1", completed: false }], TODAY)[0].done, false);
  assert.equal(P.checkpoints(g, [{ id: "t1", completed: true }], TODAY)[0].done, true);
  const open = GL.progress(g, [{ id: "t1", completed: false }]).pct, finished = GL.progress(g, [{ id: "t1", completed: true }]).pct;
  assert.ok(finished > open, "the goal's progress follows the task through its checkpoint");
  const lots = Array.from({ length: 50 }, (_, i) => ({ id: "x" + i, goalId: "g", completed: true }));
  assert.equal(GL.progress(g, lots.concat([{ id: "t1", completed: false }])).pct, open, "fifty finished tasks that are not checkpoints add nothing");
});

test("timeLeft says how long and how much of the time has gone", () => {
  assert.deepEqual([P.timeLeft(goal(), TODAY).text, Math.round(P.timeLeft(goal(), TODAY).share * 100)], ["21 months left", 13]);
  assert.equal(P.timeLeft(goal({ targetDate: "2026-12-12" }), TODAY).text, "7 days left");
  assert.equal(P.timeLeft(goal({ targetDate: "2026-12-05" }), TODAY).text, "Due today");
  assert.deepEqual([P.timeLeft(goal({ targetDate: "2026-12-01" }), TODAY).over, P.timeLeft(goal({ targetDate: "2026-12-01" }), TODAY).text], [true, "4 days past the target date"]);
  assert.equal(P.timeLeft(goal({ targetDate: "" }), TODAY).text, "No target date");
  assert.equal(P.timeLeft(goal({ startDate: "2027-01-01" }), TODAY).started, false);
});

test("status: behind when a checkpoint is overdue, and it says which and why", () => {
  const s = P.status(goal(), [], TODAY);
  assert.equal(s.state, "behind");
  assert.match(s.reasons[0], /“Samples approved” was due Nov 1 and is not done/);
  assert.ok(s.gap < 0);
});

test("status: on track when progress matches the time and the checkpoints", () => {
  const g = goal({ metrics: [{ id: "m1", name: "Sales", kind: "money", start: 0, current: 6500, target: 50000 }], milestones: [{ id: "c1", text: "Samples", due: "2026-11-01", done: true }, { id: "c2", text: "Run", due: "2027-02-01" }], updatedAt: 1, history: [{ at: Date.parse("2026-12-01T12:00:00Z"), date: "2026-12-01", pct: 20, kind: "metric" }] });
  const s = P.status(g, [], TODAY);
  assert.equal(s.state, "ontrack", JSON.stringify(s));
});

test("status: ahead by ten points or more with nothing overdue", () => {
  const g = goal({ metrics: [{ id: "m1", name: "Sales", kind: "money", start: 0, current: 30000, target: 50000 }], milestones: [{ id: "c1", text: "Samples", due: "2026-11-01", done: true }, { id: "c2", text: "Run", due: "2027-02-01", done: true }], history: [{ at: Date.parse("2026-12-03T12:00:00Z"), date: "2026-12-03", pct: 70, kind: "metric" }] });
  assert.equal(P.status(g, [], TODAY).state, "ahead");
});

test("status: needs review when the date has passed, a start number is missing, or nothing was recorded for a month; done wins; a new goal is too early to judge", () => {
  assert.equal(P.status(goal({ targetDate: "2026-12-01" }), [], TODAY).state, "review");
  const needs = goal({ metrics: [{ id: "m1", name: "Followers", kind: "number", target: 1000 }], milestones: [], history: [{ at: Date.parse("2026-12-01T12:00:00Z"), date: "2026-12-01", pct: 0 }] });
  const n = P.status(needs, [], TODAY);
  assert.equal(n.state, "review");
  assert.match(n.reasons[0], /starting number is missing/);
  const stale = goal({ metrics: [{ id: "m1", name: "Sales", kind: "money", start: 0, current: 6500, target: 50000 }], milestones: [], history: [{ at: Date.parse("2026-10-01T12:00:00Z"), date: "2026-10-01", pct: 13 }] });
  assert.equal(P.status(stale, [], TODAY).state, "review");
  assert.match(P.status(stale, [], TODAY).reasons[0], /30 days/);
  assert.equal(P.status(goal({ completed: true }), [], TODAY).state, "done");
  const fresh = goal({ startDate: "2026-12-01", createdAt: Date.parse("2026-12-01T12:00:00Z"), metrics: [{ id: "m1", name: "Sales", kind: "money", start: 0, current: 0, target: 50000 }], milestones: [] });
  const f = P.status(fresh, [], TODAY);
  assert.equal(f.state, "ontrack");
  assert.match(f.reasons[0], /too early/);
  assert.equal(P.status(goal({ startDate: "2027-01-01" }), [], TODAY).state, "notstarted");
  const allDone = goal({ metrics: [{ id: "m1", name: "Sales", kind: "money", start: 0, current: 50000, target: 50000 }], milestones: [{ id: "c1", text: "A", done: true }] });
  assert.equal(P.status(allDone, [], TODAY).state, "done");
});

test("nextActions: what to do, most important first, with the reason", () => {
  const a = P.nextActions(goal(), [], TODAY);
  assert.deepEqual(a.map((x) => x.kind), ["overdue", "unblock"]);
  assert.match(a[0].text, /Finish “Samples approved”/);
  assert.match(a[0].why, /Done when: 3 approved/);
  const free = goal({ milestones: goal().milestones.map((m) => (m.id === "c1" ? Object.assign({}, m, { done: true }) : m)) });
  const b = P.nextActions(free, [], TODAY);
  assert.equal(b[0].kind, "checkpoint");
  assert.match(b[0].text, /Work toward “First run”/);
  assert.match(b[0].why, /Due Feb 1/);
  const needs = P.nextActions(goal({ metrics: [{ id: "m1", name: "Followers", kind: "number", target: 1000 }] }), [], TODAY);
  assert.equal(needs[0].kind, "start");
  assert.deepEqual(P.nextActions(goal({ completed: true }), [], TODAY), []);
  assert.equal(P.nextActions(goal({ metrics: [], milestones: [] }), [], TODAY)[0].kind, "setup");
});

test("notes and obstacles are recorded in the history and never lose each other", () => {
  let goals = [goal()];
  const n = P.addNote(goals, "g", "  Supplier replied  ", { now: Date.UTC(2026, 11, 5, 12) }, []);
  assert.ok(n.ok); assert.equal(n.goal.notes[0].text, "Supplier replied");
  const o = P.addObstacle(n.goals, "g", "Exams in May", { now: Date.UTC(2026, 11, 6, 12) }, []);
  assert.deepEqual([o.goal.notes.length, o.goal.obstacles.length, o.goal.history.length], [1, 1, 2]);
  const r = P.resolveObstacle(o.goals, "g", o.goal.obstacles[0].id, true, { now: Date.UTC(2026, 11, 7, 12) }, []);
  assert.equal(r.goal.obstacles[0].resolved, true);
  assert.match(r.goal.history[2].text, /^Resolved: Exams in May/);
  assert.equal(P.addNote(goals, "g", "   ", {}, []).ok, false);
  assert.equal(P.addObstacle(goals, "nope", "x", {}, []).ok, false);
  assert.equal(P.removeNote(n.goals, "g", n.goal.notes[0].id, {}).goal.notes.length, 0);
});

test("reviews: the last finished month and quarter are due once, and a saved review clears them", () => {
  const due = P.reviewsDue(goal(), TODAY);
  assert.deepEqual(due.map((d) => [d.kind, d.period]), [["monthly", "2026-11"]], "Q3 held only 29 days of the goal, so no quarterly yet");
  const later = P.reviewsDue(goal({ startDate: "2026-06-01" }), TODAY);
  assert.deepEqual(later.map((d) => d.kind), ["monthly", "quarterly"]);
  const r = P.addReview([goal()], "g", { kind: "monthly", period: "2026-11", answers: { progress: "Orders started", blocked: "", next: "Store", adjust: "No" } }, { now: Date.UTC(2026, 11, 5, 12), today: TODAY }, []);
  assert.ok(r.ok);
  assert.deepEqual(P.reviewsDue(r.goal, TODAY), []);
  assert.equal(r.goal.reviews[0].snapshot.pct, GL.progress(goal(), []).pct);
  assert.equal(r.goal.reviews[0].adjust, false);
  const yes = P.addReview([goal()], "g", { kind: "weekly", period: "2026-W49", answers: { adjust: "Yes, move the launch" } }, { now: 5 }, []);
  assert.equal(yes.goal.reviews[0].adjust, true, "an answer that starts with yes marks the review as needing an adjustment");
  assert.equal(P.addReview([goal()], "g", { kind: "monthly", period: "2026-11", answers: {} }, {}, []).ok, false);
  assert.equal(P.addReview([goal()], "g", { kind: "daily", period: "x", answers: { progress: "x" } }, {}, []).ok, false);
  assert.equal(P.reviewsDue(goal({ completed: true }), TODAY).length, 0);
  assert.deepEqual(P.REVIEW_QUESTIONS.weekly.map((q) => q[1]), ["What progress did I make toward my SMART goals?", "What prevented me from progressing?", "What should I prioritize next week?", "Do any goals or deadlines need adjusting?"]);
});

test("movedSince reads the history", () => {
  const g = goal({ history: [{ at: 1, date: "2026-11-20", pct: 5 }, { at: 2, date: "2026-12-02", pct: 12 }] });
  assert.deepEqual(P.movedSince(g, "2026-11-30"), { from: 5, to: 12, delta: 7 });
  assert.equal(P.movedSince(goal(), "2026-11-30"), null);
});

test("weekly review: the four answers are kept with each SMART goal that had started; only the goals ticked are marked as needing an adjustment", () => {
  const a = goal({ id: "a", framework: { v: 1 } }), b = goal({ id: "b", framework: { v: 1 } }), plain = goal({ id: "p" }), later = goal({ id: "l", framework: { v: 1 }, startDate: "2027-03-01" }), done = goal({ id: "d", framework: { v: 1 }, completed: true });
  delete plain.framework;
  const all = [a, b, plain, later, done];
  assert.deepEqual(P.weeklyGoals(all, "2026-11-30").map((g) => g.id), ["a", "b"], "SMART goals that have started and are not complete; not a plain goal");
  const r = P.applyWeekly(all, "2026-11-30", { progress: "Samples came back", blocked: "Exams", next: "Finish the order", adjust: "Yes, the first run" }, ["b"], { now: 5, today: TODAY }, []);
  assert.equal(r.count, 2);
  const by = (id) => r.goals.filter((g) => g.id === id)[0];
  assert.deepEqual(by("a").reviews.map((x) => [x.kind, x.period, x.adjust]), [["weekly", "2026-11-30", false]], "not ticked: not flagged, even though the answer starts with yes");
  assert.deepEqual(by("b").reviews.map((x) => [x.kind, x.period, x.adjust]), [["weekly", "2026-11-30", true]]);
  assert.equal(by("a").reviews[0].answers.progress, "Samples came back");
  assert.equal(typeof by("a").reviews[0].snapshot.pct, "number", "where it stood at the time is kept");
  assert.equal(by("p").reviews, undefined);
  assert.equal(by("l").reviews, undefined, "a goal that has not started is not reviewed");
  const again = P.applyWeekly(r.goals, "2026-11-30", { progress: "Edited" }, [], { now: 6, today: TODAY }, []);
  assert.deepEqual([again.goals.filter((g) => g.id === "a")[0].reviews.length, again.goals.filter((g) => g.id === "b")[0].reviews[0].adjust], [1, false], "saving the same week again replaces its entry");
  assert.equal(P.applyWeekly(all, "2026-11-30", { progress: "" }, [], { now: 5 }, []).count, 0, "nothing written, nothing recorded");
});
