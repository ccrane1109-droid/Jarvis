"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const S = require("../../js/ai-schemas.js");

const TODAY = "2026-12-03";

function good(extra) {
  return Object.assign({ summary: "Here is a plan.", questions: [], notes: [], ops: [] }, extra || {});
}
function goalOp(over) {
  return Object.assign({
    op: "goal.create", ref: "g1", name: "Reach $100k revenue", description: null, category: "business", priority: "high", due: "2028-12-01", trackMode: "numeric",
    unit: "$", startValue: null, targetValue: 100000, specific: "Reach $100k in sales", measurable: "Monthly sales total", achievable: "Grow in steps", relevant: "Supports the 5-year vision",
    startingPoint: null, obstacles: ["Time"], resources: ["Inventory"], milestones: [{ text: "First $1k", due: "2027-03-01" }], why: "It turns the vision into a number."
  }, over || {});
}
function nodeOp(over) {
  return Object.assign({ op: "node.create", ref: "n1", nodeType: "objective", title: "Year 1 objective", criteria: null, successMetric: null, parent: null, goal: "g1", year: 2027, quarter: null, month: null, due: null, weight: 3, why: "Year one." }, over || {});
}
function taskOp(over) {
  return Object.assign({ op: "task.create", ref: "t1", text: "Order samples", date: "2026-12-04", time: "16:00", durationMin: 30, priority: "high", category: null, goal: "g1", parent: null, why: "First step." }, over || {});
}

test("the server's copy of the schema file is identical to the app's", () => {
  const a = fs.readFileSync(path.join(__dirname, "../../js/ai-schemas.js"), "utf8");
  const b = fs.readFileSync(path.join(__dirname, "../lib/ai-schemas.js"), "utf8");
  assert.equal(a, b, "copy js/ai-schemas.js to functions/lib/ai-schemas.js");
});

test("every schema obeys the structured-output rules: closed objects, all fields required, no length or range keywords", () => {
  const banned = ["minLength", "maxLength", "minimum", "maximum", "multipleOf", "minItems", "maxItems", "pattern", "$ref"];
  Object.keys(S.TASKS).forEach((task) => {
    const schema = S.buildSchema(task);
    (function walk(node, where) {
      if (Array.isArray(node)) return node.forEach((x, i) => walk(x, where + "[" + i + "]"));
      if (node === null || typeof node !== "object") return;
      banned.forEach((k) => assert.ok(!(k in node) || (node.properties && k in node.properties), where + " uses " + k));
      if (node.type === "object" && node.properties) {
        assert.equal(node.additionalProperties, false, where + " is not closed");
        assert.deepEqual(node.required.slice().sort(), Object.keys(node.properties).sort(), where + " has an optional field");
      }
      Object.keys(node).forEach((k) => walk(node[k], where + "." + k));
    })(schema, task);
  });
});

test("every kind of request only offers the changes it is allowed to make", () => {
  assert.deepEqual(S.TASKS.smart_goal.ops, ["goal.create"]);
  assert.ok(!S.TASKS.daily.ops.includes("goal.update") && !S.TASKS.daily.ops.includes("node.update"), "a daily plan may not move deadlines");
  assert.ok(S.TASKS.reschedule.ops.includes("task.archive"));
  const ops = S.buildSchema("daily").properties.ops.items.anyOf.map((o) => o.properties.op.enum[0]);
  assert.deepEqual(ops.sort(), S.TASKS.daily.ops.slice().sort());
  assert.equal(S.buildSchema("nope"), null);
});

test("a good goal is accepted and cleaned", () => {
  const r = S.validateResult("smart_goal", good({ ops: [goalOp({ name: "  Reach   $100k  revenue " })] }), { today: TODAY, ids: [] });
  assert.equal(r.ok, true);
  assert.equal(r.result.ops.length, 1);
  assert.equal(r.result.ops[0].name, "Reach $100k revenue");
  assert.equal(r.result.ops[0].startValue, undefined, "an unknown starting number stays unknown");
  assert.equal(r.result.ops[0].startingPoint, undefined);
  assert.equal(r.result.ops[0].sensitive, false);
});

test("essential questions mean nothing is proposed yet", () => {
  const r = S.validateResult("smart_goal", good({ questions: ["By when?"], ops: [goalOp()] }), { today: TODAY });
  assert.equal(r.ok, true);
  assert.deepEqual(r.result.questions, ["By when?"]);
  assert.deepEqual(r.result.ops, []);
});

test("an answer with no summary, or that isn't an object, is refused", () => {
  assert.equal(S.validateResult("daily", { summary: "", ops: [] }, { today: TODAY }).ok, false);
  assert.equal(S.validateResult("daily", "text", { today: TODAY }).ok, false);
  assert.equal(S.validateResult("unknown", good(), { today: TODAY }).ok, false);
});

test("a task that points at a parent that is not there is dropped, not guessed", () => {
  const r = S.validateResult("weekly", good({ priorities: ["x"], ops: [taskOp({ goal: "g9" }), taskOp({ ref: "t2", goal: "goal_real" })] }), { today: TODAY, ids: ["goal_real"] });
  assert.equal(r.ok, true);
  assert.equal(r.result.ops.length, 1);
  assert.equal(r.result.ops[0].ref, "t2");
  assert.match(r.result.dropped[0].reason, /not there/);
});

test("planning requests need every created item to be connected to a goal", () => {
  const r = S.validateResult("weekly", good({ priorities: [], ops: [taskOp({ goal: null, parent: null }), taskOp({ ref: "t2", goal: null, parent: "goal_real" })] }), { today: TODAY, ids: ["goal_real"] });
  assert.equal(r.result.ops.length, 1, "only the one with a parent survives");
  assert.match(r.result.dropped[0].reason, /not connected/);
  // a daily plan may hold a task that belongs to no goal
  const d = S.validateResult("daily", good({ ops: [taskOp({ goal: null, parent: null })] }), { today: TODAY });
  assert.equal(d.result.ops.length, 1);
});

test("a hierarchy can be built inside one answer with refs", () => {
  const r = S.validateResult("breakdown", good({ roadmap: [{ label: "Year 1", period: "2027", outcome: "Launch" }], ops: [
    goalOp && nodeOp({ ref: "n1", nodeType: "objective", year: 2027, goal: "goal_real" }),
    nodeOp({ ref: "n2", nodeType: "priority", year: 2027, quarter: 1, parent: "n1", goal: "goal_real" }),
    nodeOp({ ref: "n3", nodeType: "milestone", month: "2027-01", parent: "n2", goal: "goal_real" }),
    { op: "weekgoal.create", ref: "w1", weekStart: "2026-12-07", title: "Pick a manufacturer", parent: "n3", goal: "goal_real", steps: ["Email three"], why: "x" },
    taskOp({ ref: "t1", goal: "goal_real", parent: "w1" })
  ] }), { today: TODAY, ids: ["goal_real"] });
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(r.result.ops.length, 5);
  assert.equal(r.result.roadmap.length, 1);
});

test("plan items need the fields their level needs", () => {
  const r = S.validateResult("breakdown", good({ roadmap: [], ops: [nodeOp({ year: null }), nodeOp({ ref: "n2", nodeType: "priority", quarter: null }), nodeOp({ ref: "n3", nodeType: "milestone", month: null })] }), { today: TODAY, ids: ["g1"] });
  assert.equal(r.ok, false, "nothing usable");
});

test("dates in the past or far in the future are dropped", () => {
  const r = S.validateResult("daily", good({ ops: [taskOp({ date: "2026-12-01" }), taskOp({ ref: "t2", date: "2029-01-01" }), taskOp({ ref: "t3", date: TODAY })] }), { today: TODAY, ids: ["g1"] });
  assert.deepEqual(r.result.ops.map((o) => o.ref), ["t3"]);
  assert.equal(r.result.dropped.length, 2);
});

test("a kind of change that a request may not make is dropped", () => {
  const r = S.validateResult("daily", good({ ops: [{ op: "goal.update", id: "g1", due: "2027-01-01", name: null, why: "x" }, taskOp()] }), { today: TODAY, ids: ["g1"] });
  assert.deepEqual(r.result.ops.map((o) => o.op), ["task.create"]);
});

test("changes to deadlines and statuses are flagged sensitive", () => {
  const r = S.validateResult("reschedule", good({ ops: [
    { op: "goal.update", id: "g1", due: "2029-01-01", name: null, why: "Behind." },
    { op: "node.update", id: "n1", due: null, status: "paused", title: null, why: "Paused." },
    { op: "task.update", id: "task1", date: "2026-12-05", time: null, durationMin: null, priority: null, text: null, why: "Moved." }
  ] }), { today: TODAY, ids: ["g1", "n1", "task1"] });
  assert.deepEqual(r.result.ops.map((o) => o.sensitive), [true, true, false]);
});

test("an update that changes nothing is dropped", () => {
  const r = S.validateResult("reschedule", good({ ops: [{ op: "task.update", id: "task1", date: null, time: null, durationMin: null, priority: null, text: null, why: "x" }, { op: "task.archive", id: "task1", why: "No longer relevant." }] }), { today: TODAY, ids: ["task1"] });
  assert.deepEqual(r.result.ops.map((o) => o.op), ["task.archive"]);
});

test("the day's top three keeps only things that exist, at most three", () => {
  const r = S.validateResult("daily", good({ ops: [taskOp({ ref: "t1" }), { op: "day.top3", date: TODAY, items: ["t1", "ghost", "task1", "task2", "task3"], why: "Most important." }] }), { today: TODAY, ids: ["g1", "task1", "task2", "task3"] });
  const top = r.result.ops.find((o) => o.op === "day.top3");
  assert.deepEqual(top.items, ["t1", "task1", "task2"], "ghost dropped, then cut to three");
});

test("a label used twice is dropped", () => {
  const r = S.validateResult("weekly", good({ priorities: [], ops: [taskOp(), taskOp({ text: "Other" })] }), { today: TODAY, ids: ["g1"] });
  assert.equal(r.result.ops.length, 1);
});

test("too many changes are cut off and reported", () => {
  const ops = []; for (let i = 0; i < 80; i++) ops.push(taskOp({ ref: "t" + i, text: "Task " + i, date: "2026-12-04" }));
  const r = S.validateResult("breakdown", good({ roadmap: [], ops: ops }), { today: TODAY, ids: ["g1"] });
  assert.equal(r.result.ops.length, S.TASKS.breakdown.maxOps);
  assert.equal(r.result.dropped.length, 80 - S.TASKS.breakdown.maxOps);
});

test("progress assessments for goals that don't exist are dropped", () => {
  const r = S.validateResult("progress", good({ assessments: [
    { goalId: "g1", status: "on_track", reason: "Ahead of the date.", nextSteps: ["Keep going"] },
    { goalId: "gX", status: "behind", reason: "?", nextSteps: [] }
  ], ops: [] }), { today: TODAY, ids: ["g1"] });
  assert.equal(r.result.assessments.length, 1);
  assert.equal(r.result.assessments[0].goalId, "g1");
});

test("an assessment with a status outside the allowed set is not accepted into the list", () => {
  const r = S.validateResult("progress", good({ assessments: [{ goalId: "g1", status: "winning", reason: "r", nextSteps: [] }], ops: [] }), { today: TODAY, ids: ["g1"] });
  assert.equal(r.result.assessments.length, 0);
});

test("collectIds finds the ids in a context, and nothing else", () => {
  const ids = S.collectIds({ goals: [{ id: "g1", name: "x", milestones: [{ id: "m1" }] }], tasks: { open: [{ id: "t1" }] }, note: "id: nope", id: "root" });
  assert.deepEqual(ids.sort(), ["g1", "m1", "root", "t1"]);
});

test("text fields are single-line and cut to their limit", () => {
  const r = S.validateResult("smart_goal", good({ summary: "A\n\nB   C", ops: [goalOp({ name: "x".repeat(200) })] }), { today: TODAY });
  assert.equal(r.result.summary, "A B C");
  assert.equal(r.result.ops[0].name.length, 80);
});
