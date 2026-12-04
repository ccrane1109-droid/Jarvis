"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../../js/goal-planner-logic.js");
const S = require("../../js/ai-schemas.js");

const TODAY = "2026-12-03";            // a Thursday
const revenue = (o) => Object.assign({ id: "g1", name: "Reach $100k in revenue", targetDate: "2028-12-01", trackMode: "numeric", hasNumericTarget: true, startValue: 2000, currentValue: 12000, targetValue: 100000, unit: "$", priority: "high", createdAt: Date.parse("2026-11-01T12:00:00Z") }, o || {});
const kinds = (r) => r.ops.reduce((m, o) => { m[o.op] = (m[o.op] || 0) + 1; return m; }, {});

test("a long-term number goal becomes quarterly goals, monthly goals, weekly goals, daily tasks, a habit and deadlines", () => {
  const r = P.generate(revenue(), { today: TODAY });
  assert.equal(r.ok, true);
  assert.deepEqual(kinds(r), { "node.create": 7, "weekgoal.create": 2, "task.create": 7, "habit.create": 1 });
  const q = r.ops.filter((o) => o.op === "node.create" && o.nodeType === "priority"), m = r.ops.filter((o) => o.op === "node.create" && o.nodeType === "milestone");
  assert.deepEqual(q.map((o) => [o.year, o.quarter, o.due]), [[2026, 4, "2026-12-31"], [2027, 1, "2027-03-31"], [2027, 2, "2027-06-30"], [2027, 3, "2027-09-30"]], "four quarters, each with its own deadline");
  assert.deepEqual(m.map((o) => [o.month, o.due, o.parent]), [["2026-12", "2026-12-31", "q0"], ["2027-01", "2027-01-31", "q1"], ["2027-02", "2027-02-28", "q1"]], "three months, each under its quarter, each with a deadline");
  assert.ok(r.ops.every((o) => o.op !== "node.create" || (o.goal === "g1" && o.due)), "every plan item names its goal and has a deadline");
});

test("the figures are a straight line from where you are now to the target, in round numbers", () => {
  const r = P.generate(revenue(), { today: TODAY });
  const figs = r.ops.filter((o) => o.op === "node.create" && o.nodeType === "priority").map((o) => o.successMetric);
  assert.deepEqual(figs, ["$15,000 by Dec 31, 2026", "$26,000 by Mar 31, 2027", "$37,000 by Jun 30, 2027", "$48,000 by Sep 30, 2027"]);
  const last = P.generate(revenue({ targetDate: "2027-05-15" }), { today: TODAY });
  const lastQ = last.ops.filter((o) => o.op === "node.create" && o.nodeType === "priority").pop();
  assert.match(lastQ.title, /reach \$100,000/, "the quarter that holds the goal's date reaches the target");
  assert.equal(lastQ.due, "2027-05-15", "and its deadline is the goal's date");
  assert.equal(P.nice(22560.34, 100000), 23000);
  assert.equal(P.nice(0.4, 1), 0.4);
});

test("a goal that falls (a lower number is the target) is planned the same way, downward", () => {
  const r = P.generate({ id: "g9", name: "Lose weight", targetDate: "2027-06-30", trackMode: "numeric", hasNumericTarget: true, startValue: 200, currentValue: 190, targetValue: 170, unit: "lb" }, { today: TODAY });
  const q = r.ops.filter((o) => o.op === "node.create" && o.nodeType === "priority");
  assert.ok(q[0].successMetric.startsWith("188") || q[0].successMetric.startsWith("187") || q[0].successMetric.startsWith("186") || q[0].successMetric.startsWith("185"), q[0].successMetric);
  assert.match(r.ops.find((o) => o.op === "weekgoal.create").title, /Take off about/);
});

test("daily tasks: focused sessions on the planned days (deep work) and a short check (light work), none before today", () => {
  const r = P.generate(revenue(), { today: TODAY, sessionsPerWeek: 3, sessionMin: 90 });
  const t = r.ops.filter((o) => o.op === "task.create");
  assert.ok(t.every((x) => x.date >= TODAY), "nothing in the past");
  const sessions = t.filter((x) => /^Focused session/.test(x.text)), checks = t.filter((x) => /^Check where you are/.test(x.text));
  assert.ok(sessions.every((x) => x.energy === "deep" && x.durationMin === 90 && x.priority === "high"), "deep work, 90 minutes, high priority because the goal is");
  assert.ok(checks.every((x) => x.energy === "light" && x.durationMin === 10), "the check is light work, 10 minutes");
  assert.deepEqual(sessions.filter((x) => x.date >= "2026-12-07" && x.date <= "2026-12-13").map((x) => x.date), ["2026-12-07", "2026-12-09", "2026-12-11"], "three sessions in a week land on Monday, Wednesday and Friday");
  assert.ok(t.every((x) => x.goal === "g1" && /^w\d$/.test(x.parent || "w0")), "each task names its goal and its weekly goal");
});

test("the options are cleaned and change the plan", () => {
  assert.deepEqual(P.options({ sessionsPerWeek: 99, sessionMin: 7, quarters: 0, weeks: 9, days: [6, 6, 9, "x"] }), { sessionsPerWeek: 7, sessionMin: 15, quarters: 1, months: 3, weeks: 4, days: [6] });
  const small = P.generate(revenue(), { today: TODAY, quarters: 2, months: 1, weeks: 1, sessionsPerWeek: 1 });
  assert.deepEqual(kinds(small), { "node.create": 3, "weekgoal.create": 1, "task.create": 2, "habit.create": 1 }, "one session on a day still open this week (Thursday or Friday) and the check");
  const weekend = P.generate(revenue(), { today: "2026-12-05" });      // a Saturday: this week is over, the plan starts next Monday
  assert.equal(weekend.ops.find((o) => o.op === "weekgoal.create").weekStart, "2026-12-07");
});

test("a milestone goal puts its milestones in the quarter and month they fall due", () => {
  const g = { id: "g2", name: "Launch Drop 001", targetDate: "2027-03-15", milestones: [{ id: "a", text: "Sample approved", due: "2026-12-20" }, { id: "b", text: "Photos done", due: "2027-01-30" }, { id: "c", text: "Site live", due: "2027-03-01" }, { id: "d", text: "Already done", due: "2026-12-10", done: true }] };
  const r = P.generate(g, { today: TODAY });
  const titles = r.ops.filter((o) => o.op === "node.create").map((o) => o.title);
  assert.ok(titles.includes("Q4 2026: finish “Sample approved”"), titles.join(" | "));
  assert.ok(titles.includes("Q1 2027: finish “Photos done” and “Site live”"));
  assert.ok(!titles.some((x) => /Already done/.test(x)), "a finished milestone is not planned again");
  assert.ok(r.ops.some((o) => o.op === "task.create" && /^Finish milestone: Sample approved/.test(o.text) && o.date === "2026-12-17"), "a milestone due soon gets a task three days before");
});

test("missing information is said, not guessed", () => {
  assert.match(P.generate(revenue({ targetDate: "" }), { today: TODAY }).error, /target date/);
  assert.match(P.generate(revenue({ targetDate: "2026-11-01" }), { today: TODAY }).error, /already passed/);
  assert.match(P.generate({ name: "x", targetDate: "2027-01-01" }, { today: TODAY }).error, /no name/);
  const noStart = P.generate(revenue({ startValue: undefined, currentValue: undefined }), { today: TODAY });
  assert.ok(noStart.notes.some((n) => /starting number isn't set/.test(n)), "a number goal with no starting number says it counts from 0");
  const none = P.generate({ id: "g5", name: "Be calm", targetDate: "2027-06-01" }, { today: TODAY });
  assert.ok(none.notes.some((n) => /no number, milestones or percentage/.test(n)));
  assert.ok(P.generate(revenue(), { today: TODAY }).notes.some((n) => /comes from your dates and numbers/.test(n)), "and says where the plan comes from");
});

test("every change it proposes passes the same checks as the AI's, so the review screen and Apply accept it", () => {
  for (const g of [revenue(), { id: "g2", name: "Launch", targetDate: "2027-03-15", milestones: [{ id: "a", text: "Sample", due: "2026-12-20" }] }, { id: "g3", name: "Calm", targetDate: "2027-06-01", trackMode: "manual", manualProgressPct: 10 }]) {
    const r = P.generate(g, { today: TODAY });
    const v = S.validateResult("breakdown", { summary: r.summary, questions: [], notes: r.notes, roadmap: r.roadmap, ops: r.ops }, { today: TODAY, ids: [g.id] });
    assert.equal(v.ok, true, JSON.stringify(v.errors));
    assert.deepEqual(v.result.dropped, [], g.name + " dropped: " + JSON.stringify(v.result.dropped));
    assert.equal(v.result.ops.length, r.ops.length);
  }
});

test("drift: ahead, level or behind the share of time that has passed, and nothing said too early", () => {
  const g = revenue({ createdAt: Date.parse("2026-06-01T12:00:00Z"), targetDate: "2027-06-01" });         // a year, half gone by 2026-12-01
  assert.deepEqual(P.drift(g, "2026-12-01", 20).state, "behind");
  assert.deepEqual(P.drift(g, "2026-12-01", 50).state, "level");
  assert.deepEqual(P.drift(g, "2026-12-01", 75).state, "ahead");
  assert.match(P.drift(g, "2026-12-01", 20).text, /behind/);
  assert.equal(P.drift(g, "2026-06-05", 0).state, "unknown", "four days in is too early to say");
  assert.equal(P.drift(g, "2026-12-01", null).state, "unknown");
  assert.equal(P.drift({ id: "x" }, "2026-12-01", 10).state, "unknown");
});

test("replan: lines the new figures up with what JARVIS made, leaves what you made and what is locked or finished alone", () => {
  const first = P.generate(revenue({ currentValue: 12000 }), { today: TODAY });
  // pretend the first plan was applied: ids, provenance, a lock, one you made yourself
  const nodes = first.ops.filter((o) => o.op === "node.create").map((o, i) => ({ id: "n" + i, type: o.nodeType, title: o.title, successMetric: o.successMetric, due: o.due, year: o.year, quarter: o.quarter, month: o.month, smartGoalId: "g1", ai: { run: "r1", op: o.ref, at: 1, src: "rules" }, status: "active" }));
  nodes[1].locked = true;                                      // Q1 2027 is locked
  nodes[2].ai = undefined;                                     // Q2 2027 was made by you
  const weeks = [{ id: "wk_2026-11-30", weekStart: "2026-11-30", goals: [{ id: "w0", title: "old", goalId: "g1", ai: { run: "r1", op: "w0" }, steps: [] }] }];
  const r = P.replan(revenue({ currentValue: 20000 }), { nodes, weeks, tasks: [] }, { today: TODAY });
  assert.equal(r.ok, true);
  const retarget = r.ops.filter((o) => o.op === "node.retarget");
  assert.ok(retarget.length >= 3, "the figures changed, so the plan items are retargeted");
  assert.ok(retarget.every((o) => o.title && o.due), "with new wording and the same kind of deadline");
  assert.ok(!retarget.some((o) => o.id === "n2"), "the one you made yourself is not touched");
  assert.deepEqual(r.kept.map((k) => k.why), ["locked"], "the locked one is listed as left alone");
  assert.ok(retarget.some((o) => o.id === "n1" && /Locked/.test(o.why)), "and appears as a locked row so you can see it");
  assert.ok(r.ops.some((o) => o.op === "weekgoal.update" && o.id === "w0"), "the week's goal JARVIS made is reworded");
  const v = S.validateResult("replan", { summary: r.summary, questions: [], notes: r.notes, ops: r.ops }, { today: TODAY, ids: ["g1"].concat(nodes.map((n) => n.id), ["w0"]) });
  assert.equal(v.ok, true, JSON.stringify(v.errors));
  assert.deepEqual(v.result.dropped, [], JSON.stringify(v.result.dropped));
  const same = P.replan(revenue({ currentValue: 12000 }), { nodes, weeks, tasks: [] }, { today: TODAY });
  assert.equal(same.ops.filter((o) => o.op === "node.retarget" && !/Locked/.test(o.why)).length, 0, "nothing changes when nothing moved");
});

test("replan keeps what you changed: a planner-made item that reads differently from how it was left is not retargeted", () => {
  const A = require("../../js/ai-apply-logic.js");
  const goal = { id: "g1", name: "Reach $50,000 in sales", targetDate: "2027-12-03", trackMode: "numeric", hasNumericTarget: true, startValue: 0, currentValue: 5000, targetValue: 50000, unit: "$", createdAt: Date.parse("2026-11-01T12:00:00Z") };
  const today = "2026-12-03", opts = { today, days: [1, 2, 3, 4, 5] };
  const first = P.generate(goal, opts);
  assert.ok(first.ok);
  let n = 0;
  const ctx = { now: Date.UTC(2026, 11, 3, 15), today, runId: "run_1", src: "rules", makeId: (p) => p + "_n" + (++n) };
  const st0 = { goals: [goal], tasks: [], nodes: [], links: [], weeks: [], days: [], habits: [] };
  const done = A.apply(first.ops, first.ops.map((_, i) => i), st0, ctx);
  assert.ok(done.state.nodes.length > 0);
  assert.ok(done.state.nodes.every((x) => typeof x.ai.sig === "string" && x.ai.sig.length > 0), "the planner remembers how it left each item");
  // you re-word one quarterly goal and move one monthly deadline
  const q = done.state.nodes.find((x) => x.type === "priority"), m = done.state.nodes.find((x) => x.type === "milestone");
  const nodes = done.state.nodes.map((x) => (x.id === q.id ? Object.assign({}, x, { title: "My own wording" }) : x.id === m.id ? Object.assign({}, x, { due: "2026-12-20" }) : x));
  const wk = done.state.weeks.map((w) => Object.assign({}, w, { goals: w.goals.map((g, i) => (i === 0 ? Object.assign({}, g, { title: "Week goal in my words" }) : g)) }));
  const moved = Object.assign({}, goal, { currentValue: 14000 });
  const re = P.replan(moved, { nodes, weeks: wk, tasks: done.state.tasks }, opts);
  assert.ok(re.ok);
  const retargets = re.ops.filter((o) => o.op === "node.retarget").map((o) => o.id);
  assert.ok(!retargets.includes(q.id), "the re-worded quarterly goal is not retargeted");
  assert.ok(!retargets.includes(m.id), "the monthly goal with a deadline you moved is not retargeted");
  assert.ok(!re.ops.some((o) => o.op === "weekgoal.update" && o.id === wk[0].goals[0].id), "the re-worded weekly goal is not updated");
  assert.ok(re.kept.filter((k) => k.why === "edited").length >= 3, "and each is listed as kept because you changed it");
  assert.ok(retargets.length > 0, "items you did not touch are still re-aimed from where you are now");
});
