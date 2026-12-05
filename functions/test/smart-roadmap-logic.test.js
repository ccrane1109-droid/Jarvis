"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../../js/smart-roadmap-logic.js");
const SG = require("../../js/smart-goal-logic.js");
const GL = require("../../js/goals-logic.js");
const S = require("../../js/ai-schemas.js");

const TODAY = "2026-12-05";            // a Saturday
function make(over) {
  const fw = SG.blank(TODAY);
  fw.basics = { name: "Launch my clothing brand", category: "business", startDate: TODAY, targetDate: "2028-12-05", priority: "high", duration: "", situation: "" };
  fw.specific = { what: "Launch a brand", success: "A live store", outcomes: [] };
  fw.measurable = { how: "Sales", startingPoint: "", metrics: [{ key: "a", name: "Sales", kind: "money", unit: "$", start: 0, target: 50000 }] };
  fw.achievable = { resources: [], skills: [], obstacles: [], realistic: "x" }; fw.relevant = { why: "y" };
  fw.timebound = { reviewEvery: "weekly", checkpoints: [
    { key: "k1", text: "Samples approved", due: "2027-02-01", requirement: "3 samples approved", steps: ["Email the supplier", "Review the samples"] },
    { key: "k2", text: "First production run", due: "2027-05-01", requirement: "200 units delivered", dependsOn: ["k1"], priority: "high" },
    { key: "k3", text: "Store live", due: "2028-03-01", requirement: "A test order is taken", dependsOn: ["k2"] }] };
  Object.assign(fw, over || {}); fw.statement = SG.statement(fw);
  let n = 0;
  return SG.save([], fw, { now: 1, makeId: (p) => p + "_" + (++n) }, "").goal;
}
const empty = { nodes: [], weeks: [], tasks: [] };
const kinds = (ops) => ops.map((o) => o.op === "node.create" ? o.nodeType : o.op.split(".")[0]);

test("window: the current periods always, the next one only when it is close", () => {
  const g = make();
  const w = R.window(g, TODAY);
  assert.deepEqual(w.quarters.map((q) => q.key), ["2026-Q4"], "Q1 starts in 27 days: not yet");
  assert.deepEqual(w.months.map((m) => m.key), ["2026-12"], "January starts in 27 days: not yet");
  assert.deepEqual(w.weeks.map((k) => k.start), ["2026-11-30", "2026-12-07"], "the week that starts in 2 days is offered");
  assert.deepEqual(w.years.slice(0, 3), [2026, 2027, 2028]);
  const later = R.window(g, "2026-12-15");
  assert.deepEqual(later.quarters.map((q) => q.key), ["2026-Q4", "2027-Q1"], "within 21 days of the next quarter");
  assert.deepEqual(later.months.map((m) => m.key), ["2026-12"], "17 days to January: still not");
  assert.deepEqual(R.window(g, "2026-12-25").months.map((m) => m.key), ["2026-12", "2027-01"], "within 10 days of the next month");
  assert.deepEqual(R.window(Object.assign({}, g, { startDate: "2027-06-01", targetDate: "2028-06-01" }), TODAY).quarters[0].key, "2027-Q2", "a goal that has not started is planned from its start");
});

test("plan: the whole hierarchy from the checkpoints, with a requirement, deadline, priority, parent and what each comes after", () => {
  const g = make(), r = R.plan(g, empty, TODAY, { days: [1, 2, 3, 4, 5] });
  assert.ok(r.ok, r.error);
  assert.deepEqual(kinds(r.ops).filter((k, i, a) => a.indexOf(k) === i), ["objective", "priority", "milestone", "weekgoal", "task"]);
  const by = {}; r.ops.forEach((o) => { by[o.ref] = o; });
  const [y27, y28] = r.ops.filter((o) => o.nodeType === "objective");
  assert.deepEqual([y27.year, y27.due, y27.priority], [2027, "2027-12-31", "high"]);
  assert.match(y27.title, /^2027: Samples approved and First production run/);
  assert.match(y27.criteria, /Samples approved: 3 samples approved; First production run: 200 units delivered/);
  assert.deepEqual(y28.dependsOn, [y27.ref], "2028's work comes after 2027's");
  assert.equal(y28.due, "2028-12-05", "the last year ends on the target date");
  const q = r.ops.find((o) => o.nodeType === "priority"), m = r.ops.find((o) => o.nodeType === "milestone");
  assert.deepEqual([q.year, q.quarter, q.due], [2026, 4, "2026-12-31"]);
  assert.match(q.title, /^Q4 2026: start Samples approved/, "nothing is due this quarter, so it says it is the next one to start");
  assert.equal(q.parent, undefined, "2026 has no checkpoint, so there is no 2026 objective to be under");
  assert.equal(m.parent, q.ref);
  assert.equal(m.month, "2026-12");
  assert.ok(q.checkpoints.length === 1 && m.checkpoints.length === 1);
  const wk = r.ops.filter((o) => o.op === "weekgoal.create");
  assert.deepEqual(wk.map((w) => w.weekStart), ["2026-12-07"], "the current week has no planner day left, so it is skipped");
  assert.equal(wk[0].parent, m.ref);
  assert.equal(wk[0].criteria, "3 samples approved");
  assert.deepEqual(wk[0].steps, ["Email the supplier", "Review the samples"], "the steps are the person's own");
  const tasks = r.ops.filter((o) => o.op === "task.create");
  assert.deepEqual(tasks.map((t) => [t.text, t.date]), [["Email the supplier", "2026-12-07"], ["Review the samples", "2026-12-08"], ["Record where you are on Sales", "2026-12-08"]]);
  assert.ok(tasks.every((t) => t.goal === g.id && t.parent === wk[0].ref));
  assert.ok(tasks.every((t) => t.date >= TODAY));
});

test("plan: the ops pass the shared checks the review screen and the server use", () => {
  const g = make(), r = R.plan(g, empty, TODAY, {});
  const v = S.validateResult("breakdown", { summary: r.summary, questions: r.questions, notes: r.notes, roadmap: r.roadmap, ops: r.ops }, { today: TODAY, ids: [g.id].concat(g.milestones.map((m) => m.id)) });
  assert.ok(v.ok, JSON.stringify(v.errors));
  assert.equal(v.result.dropped.length, 0, JSON.stringify(v.result.dropped));
  assert.equal(v.result.ops.length, r.ops.length);
  const y28 = v.result.ops.filter((o) => o.nodeType === "objective")[1];
  assert.ok(y28.dependsOn && y28.dependsOn.length === 1 && y28.checkpoints.length === 1, "dependencies and checkpoints survive the check");
});

test("plan never invents: no checkpoints means no plan, a checkpoint with no requirement or date is asked about, and no figures are made up", () => {
  const none = make({ timebound: { reviewEvery: "weekly", checkpoints: [] } });
  const r = R.plan(none, empty, TODAY, {});
  assert.deepEqual([r.ok, r.needs], [false, "checkpoints"]);
  assert.match(r.error, /can't tell what has to happen first/);
  const loose = make({ timebound: { reviewEvery: "weekly", checkpoints: [{ key: "k", text: "Build the store", due: "2027-03-01" }] } });
  const q = R.plan(loose, empty, TODAY, {});
  assert.ok(q.ok);
  assert.ok(q.questions.some((x) => /How will you know “Build the store” is done/.test(x)));
  const quarter = q.ops.find((o) => o.nodeType === "priority");
  assert.match(quarter.criteria, /Reach “Build the store” by Mar 1/, "without a requirement it only says to reach it");
  assert.ok(q.notes.some((n) => /does not split your target evenly or guess figures/.test(n)), "numbers are not split or guessed");
  assert.ok(!q.ops.some((o) => /\$\d/.test(String(o.title) + String(o.successMetric))), "no dollar figure appears in any plan item");
  assert.match(q.notes[0], /Rule-based plan .* not an AI/);
  assert.equal(R.plan(Object.assign({}, make(), { startDate: "2020-01-01", targetDate: "2021-01-01" }), empty, TODAY, {}).needs, "date");
  assert.equal(R.plan(Object.assign({}, make(), { milestones: make().milestones.map((m) => Object.assign({}, m, { done: true })) }), empty, TODAY, {}).needs, "checkpoints", "all done: nothing left to plan");
});

test("dependencies: a checkpoint that comes after another is not worked on until that one is done", () => {
  const g = make();
  const cps = g.milestones;
  const state = Object.assign({}, empty);
  // far in the future the first quarter that holds both: the second only appears with the first
  const r = R.plan(g, state, "2027-01-20", { only: ["quarter"] });
  assert.ok(r.ok, r.error);
  const q = r.ops.find((o) => o.nodeType === "priority");
  assert.match(q.title, /Q1 2027: Samples approved/, "the first checkpoint is due in this quarter");
  assert.ok(!/First production run/.test(q.title), "the one that comes after it (due in May) is not in Q1");
  const afterFirst = make(); afterFirst.milestones[0].done = true;
  const r2 = R.plan(afterFirst, empty, "2027-04-20", { only: ["quarter"] });
  assert.match(r2.ops.find((o) => o.nodeType === "priority").title, /Q2 2027: First production run/);
  const blocked = make(); blocked.milestones[0].due = "2028-01-01";   // the first is late, the second is due soon
  const r3 = R.plan(blocked, empty, "2027-04-20", { only: ["quarter"] });
  assert.ok(r3.ok);
  assert.ok(!/First production run/.test(r3.ops.find((o) => o.nodeType === "priority").title) || /Samples approved/.test(r3.ops.find((o) => o.nodeType === "priority").title), "it never works on a checkpoint while the one before it is open and absent");
});

test("rolling: what is missing and what is offered; planning something once removes it from the offers", () => {
  const g = make();
  const o1 = R.offers(g, empty, TODAY).map((x) => x.level + ":" + x.key);
  assert.deepEqual(o1, ["quarter:2026-Q4", "month:2026-12", "week:2026-11-30", "week:2026-12-07"]);
  const state = { nodes: [{ id: "q", type: "priority", year: 2026, quarter: 4, smartGoalId: g.id, status: "active" }, { id: "m", type: "milestone", month: "2026-12", smartGoalId: g.id, status: "active" }], weeks: [{ weekStart: "2026-12-07", goals: [{ id: "w1", goalId: g.id, title: "x" }] }], tasks: [] };
  assert.deepEqual(R.offers(g, state, TODAY).map((x) => x.level + ":" + x.key), ["week:2026-11-30"]);
  assert.deepEqual(R.offers(g, state, "2026-12-26").map((x) => x.level + ":" + x.key), ["quarter:2027-Q1", "month:2027-01", "week:2026-12-21", "week:2026-12-28"], "the next quarter and month are offered as they approach, the old weeks are still missing");
  assert.deepEqual(R.offers(Object.assign({}, g, { completed: true }), empty, TODAY), []);
  const plannedYears = { nodes: [{ id: "y", type: "objective", year: 2027, smartGoalId: g.id, status: "active" }, { id: "y2", type: "objective", year: 2028, smartGoalId: g.id, status: "active" }], weeks: [], tasks: [] };
  assert.equal(R.missing(g, plannedYears, TODAY).years.length, 0);
  assert.equal(R.missing(g, empty, TODAY).years.length, 2);
  const dropped = { nodes: [{ id: "q", type: "priority", year: 2026, quarter: 4, smartGoalId: g.id, status: "dropped" }], weeks: [], tasks: [] };
  assert.equal(R.missing(g, dropped, TODAY).quarters.length, 1, "a dropped goal does not count as a plan");
});

test("the day a checkpoint is due becomes a task that ticks the checkpoint off", () => {
  const g = make();
  g.milestones[0].due = "2026-12-20";
  const r = R.plan(g, empty, "2026-12-08", { days: [1, 2, 3, 4, 5], only: ["week", "month", "quarter"] });
  const t = r.ops.find((o) => o.op === "task.create" && o.checkpoint);
  assert.ok(t);
  assert.deepEqual([t.text, t.date, t.checkpoint], ["Checkpoint: Samples approved", "2026-12-20", g.milestones[0].id]);
  const linked = make(); linked.milestones[0].due = "2026-12-20"; linked.milestones[0].taskId = "t_existing";
  assert.ok(!R.plan(linked, { nodes: [], weeks: [], tasks: [{ id: "t_existing", text: "x", date: "2026-12-20" }] }, "2026-12-08", { days: [1, 2, 3, 4, 5] }).ops.some((o) => o.checkpoint), "a checkpoint that already has its task does not get a second one");
  const overdue = make(); overdue.milestones[0].due = "2026-12-01";
  const od = R.plan(overdue, empty, "2026-12-08", { days: [1, 2, 3, 4, 5] }).ops.find((o) => o.checkpoint);
  assert.equal(od.date, "2026-12-08", "an overdue checkpoint's task is today, not the past");
});

test("tasks go on days that have room: availability, the planner days, one a day, and not on top of each other", () => {
  const g = make({ timebound: { reviewEvery: "weekly", checkpoints: [{ key: "k", text: "Build the store", due: "2027-03-01", requirement: "Store live" }] } });
  const free = { "2026-12-07": 30, "2026-12-08": 240, "2026-12-09": 90, "2026-12-10": 400, "2026-12-11": 70 };
  const r = R.plan(g, empty, TODAY, { days: [1, 2, 3, 4, 5], free: free, sessionsPerWeek: 2, sessionMin: 60 });
  const sessions = r.ops.filter((o) => o.op === "task.create" && /Work session/.test(o.text));
  assert.deepEqual(sessions.map((t) => t.date), ["2026-12-08", "2026-12-10"], "the two roomiest days, in date order; Monday (30 min) and Friday (70 min, under 75 needed) are left out");
  assert.ok(sessions.every((t) => t.energy === "deep" && t.durationMin === 60));
  assert.ok(r.notes.some((n) => /treated as deep work/.test(n)));
  const noRoom = R.plan(g, empty, TODAY, { days: [1, 2, 3, 4, 5], free: { "2026-12-07": 10, "2026-12-08": 10, "2026-12-09": 10, "2026-12-10": 10, "2026-12-11": 10 } });
  assert.ok(!noRoom.ops.some((o) => o.op === "task.create"));
  assert.ok(noRoom.notes.some((n) => /no day has room/.test(n)));
  const weekend = R.plan(g, empty, TODAY, { days: [0, 6], sessionsPerWeek: 3 });
  assert.ok(weekend.ops.filter((o) => o.op === "task.create" && /Work session/.test(o.text)).every((t) => ["0", "6"].includes(String(new Date(t.date + "T12:00:00Z").getUTCDay()))), "only the days the planner is for");
  const again = R.plan(g, { nodes: [], weeks: [], tasks: [{ id: "x", goalId: g.id, text: "Work session: Build the store", date: "2026-12-08", completed: false }] }, TODAY, { days: [1, 2, 3, 4, 5], free: free });
  assert.ok(again.ok);
});

test("tree: the plan as the dashboard shows it, level by level", () => {
  const g = make();
  const state = {
    nodes: [{ id: "y27", type: "objective", year: 2027, smartGoalId: g.id, title: "2027" }, { id: "q1", type: "priority", year: 2027, quarter: 1, parentId: "y27", smartGoalId: g.id, title: "Q1" }, { id: "m1", type: "milestone", month: "2027-01", parentId: "q1", smartGoalId: g.id, title: "Jan" },
      { id: "other", type: "priority", year: 2027, quarter: 2, smartGoalId: "someone-else", title: "Not mine" }],
    weeks: [{ weekStart: "2027-01-04", goals: [{ id: "w1", goalId: g.id, parentId: "m1", title: "Week 1" }, { id: "w2", goalId: g.id, parentId: "", title: "Loose week" }] }],
    tasks: [{ id: "t1", goalId: g.id, weekGoalId: "w1", text: "A" }]
  };
  const t = R.tree(g, state, TODAY);
  assert.equal(t.years.length, 1);
  assert.deepEqual(t.years[0].quarters.map((q) => q.node.id), ["q1"]);
  assert.deepEqual(t.years[0].quarters[0].months[0].weeks.map((w) => [w.goal.id, w.tasks.map((x) => x.id)]), [["w1", ["t1"]]]);
  assert.deepEqual(t.loose.map((l) => l.goal.id), ["w2"], "a weekly goal that is under no monthly goal is listed on its own");
});
