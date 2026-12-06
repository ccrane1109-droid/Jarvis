"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const SG = require("../../js/smart-goal-logic.js");
const GL = require("../../js/goals-logic.js");

const TODAY = "2026-12-05";
function filled(over) {
  const fw = SG.blank(TODAY);
  fw.basics = Object.assign(fw.basics, { name: "Launch and grow my clothing brand", category: "business", targetDate: "2028-12-05", priority: "high", situation: "No product yet; $1,200 saved" });
  fw.specific = { what: "Launch my clothing brand and sell the first collection online", success: "A live store with 300 orders", outcomes: ["A finished first collection", "A store that takes orders"] };
  fw.measurable = { how: "Total sales and orders shipped", startingPoint: "No product, $1,200 saved", metrics: [
    { key: "m1", name: "Sales", kind: "money", unit: "$", start: 0, target: 50000 }, { key: "m2", name: "Orders", kind: "number", unit: "orders", start: 0, target: 300 }] };
  fw.achievable = { resources: ["$1,200 saved", "A sewing machine"], skills: ["Pattern making"], obstacles: ["School exams in May"], realistic: "I already made three samples" };
  fw.relevant = { why: "I want to build something of my own", alignment: "It is the first step toward running a business full time", impact: "Income I control" };
  fw.timebound = { reviewEvery: "weekly", checkpoints: [
    { key: "k1", text: "Samples approved", due: "2027-02-01", requirement: "3 samples approved by the manufacturer" },
    { key: "k2", text: "First production run", due: "2027-05-01", requirement: "200 units delivered", dependsOn: ["k1"] },
    { key: "k3", text: "Store live", due: "2027-06-01", requirement: "Store takes a test order", dependsOn: ["k1"] }] };
  return Object.assign(fw, over || {});
}

test("categories: the eight standard ones, and your own", () => {
  assert.deepEqual(GL.CATEGORIES.map((c) => c[1]), ["Business", "Finances", "Education", "Faith", "Health", "Skills", "Personal Development", "Lifestyle"]);
  assert.equal(SG.validate(filled({ basics: Object.assign(filled().basics, { category: "Travel" }) }), "basics", TODAY).ok, true, "a custom category is accepted");
});

test("duration: words, quick picks and the target date stay in step", () => {
  assert.equal(SG.durationLabel("2026-12-05", "2028-12-05"), "2 years");
  assert.equal(SG.durationLabel("2026-12-05", "2027-12-05"), "1 year");
  assert.equal(SG.durationLabel("2026-12-05", "2027-06-05"), "6 months");
  assert.equal(SG.durationLabel("2026-12-05", "2027-01-30"), "8 weeks");
  assert.equal(SG.durationLabel("2026-12-05", "2026-12-01"), "");
  assert.equal(SG.targetFromDuration("2026-12-05", "3y"), "2029-12-05");
  assert.equal(SG.targetFromDuration("2028-02-29", "1y"), "2029-02-28", "a leap day lands on the last day of the month");
  assert.equal(SG.durationKey("2026-12-05", "2031-12-05"), "5y");
  assert.equal(SG.durationKey("2026-12-05", "2027-03-01"), "custom");
});

test("the guide has every question you asked for, on the right page", () => {
  const q = (step) => SG.GUIDE[step].fields.map((f) => f.q);
  assert.deepEqual(q("specific"), ["What exactly do I want to accomplish?", "What does success look like?", "What are the main outcomes?"]);
  assert.deepEqual(q("measurable"), ["How will I measure success?", "What is my current starting point?"]);
  assert.deepEqual(q("achievable"), ["What resources do I currently have?", "What skills do I need to develop?", "What obstacles could prevent me from succeeding?", "What makes this goal realistic?"]);
  assert.deepEqual(q("relevant"), ["Why is this goal important to me?", "How does it align with my long-term vision?", "What impact will accomplishing it have on my life?"]);
  assert.deepEqual(q("timebound"), ["When must the goal be completed?", "What are the major checkpoints along the way?", "When should progress be reviewed?"]);
  SG.SMART_STEPS.forEach((s) => assert.ok(SG.GUIDE[s].fields.every((f) => f.example), s + ": every question has an example"));
});

test("step 1 needs a name, a category, dates in order, and says nothing is wrong with a good one", () => {
  const ok = SG.validate(filled(), "basics", TODAY);
  assert.deepEqual([ok.ok, ok.warnings.length], [true, 0]);
  const bad = SG.validate(SG.blank(TODAY), "basics", TODAY);
  assert.deepEqual(Object.keys(bad.errors).sort(), ["category", "name", "targetDate"]);
  const back = filled(); back.basics.targetDate = "2026-11-01";
  assert.match(SG.validate(back, "basics", TODAY).errors.targetDate, /after the starting date/);
  const past = filled(); past.basics.startDate = "2020-01-01"; past.basics.targetDate = "2026-01-01";
  assert.match(SG.validate(past, "basics", TODAY).errors.targetDate, /already passed/);
  const short = filled(); short.basics.targetDate = "2027-03-05";
  assert.equal(SG.validate(short, "basics", TODAY).ok, true);
  assert.match(SG.validate(short, "basics", TODAY).warnings[0], /shorter than a year/);
});

test("each SMART step asks for what it needs and nothing else", () => {
  const blank = SG.blank(TODAY);
  assert.deepEqual(Object.keys(SG.validate(blank, "specific").errors).sort(), ["success", "what"]);
  assert.deepEqual(Object.keys(SG.validate(blank, "measurable").errors), ["how"]);
  assert.deepEqual(Object.keys(SG.validate(blank, "achievable").errors), ["realistic"]);
  assert.deepEqual(Object.keys(SG.validate(blank, "relevant").errors), ["why"]);
  assert.equal(SG.validate(blank, "timebound").ok, true, "no checkpoints is allowed (it only warns)");
  assert.match(SG.validate(blank, "timebound").warnings[0], /No checkpoints/);
  ["specific", "measurable", "achievable", "relevant", "timebound", "statement"].forEach((s) => assert.equal(SG.validate(filled({ statement: "x" }), s, TODAY).ok, true, s + " passes when filled"));
  const m = filled(); m.measurable.metrics[0].target = ""; m.measurable.metrics[1].name = "";
  const r = SG.validate(m, "measurable");
  assert.deepEqual(Object.keys(r.errors).sort(), ["metric_0_target", "metric_1_name"]);
  const noStart = filled(); noStart.measurable.metrics[1].start = "";
  assert.match(SG.validate(noStart, "measurable").warnings.join(" "), /no starting number/);
  const same = filled(); same.measurable.metrics[0].start = 50000;
  assert.match(SG.validate(same, "measurable").errors.metric_0_target, /different/);
});

test("checkpoints: dates inside the goal, no loops, a warning when an order and its dates disagree", () => {
  const f = filled();
  f.timebound.checkpoints[0].due = "2029-01-01"; f.timebound.checkpoints[1].due = "2026-01-01";
  const r = SG.validate(f, "timebound", TODAY);
  assert.match(r.errors.cp_0_due, /after the target date/);
  assert.match(r.errors.cp_1_due, /before the goal starts/);
  const loop = filled(); loop.timebound.checkpoints[0].dependsOn = ["k2"];
  assert.match(SG.validate(loop, "timebound", TODAY).errors.checkpoints, /wait for each other/);
  assert.equal(SG.hasCycle(filled().timebound.checkpoints.map((c) => Object.assign({}, c, { dependsOn: c.dependsOn || [] }))), false);
  const early = filled(); early.timebound.checkpoints[1].due = "2027-01-01";
  assert.match(SG.validate(early, "timebound", TODAY).warnings.join(" "), /comes after “Samples approved”/ , "k2 depends on k1 which is due later");
  const none = filled(); none.timebound.checkpoints[1].requirement = "";
  assert.match(SG.validate(none, "timebound", TODAY).warnings.join(" "), /do not say how you will know/);
});

test("statement: the answers become one paragraph in the person's words, and nothing is invented", () => {
  const s = SG.statement(filled());
  assert.match(s, /^I will launch my clothing brand and sell the first collection online\./);
  assert.match(s, /Success means a live store with 300 orders\./);
  assert.match(s, /The main outcomes are: a finished first collection; a store that takes orders\./);
  assert.match(s, /I will measure it by Sales from \$0 to \$50,000; Orders from 0 to 300 orders \(total sales and orders shipped\)\./);
  assert.match(s, /I am starting from: no product, \$1,200 saved\./);
  assert.match(s, /I have \$1,200 saved and a sewing machine; I need to develop Pattern making; I will plan for School exams in May\./, "your own capitals are kept");
  assert.match(s, /It is realistic because I already made three samples\./);
  assert.match(s, /It matters to me because I want to build something of my own; it fits my long-term vision: it is the first step toward running a business full time\. The impact on my life: income I control\./);
  assert.match(s, /I will complete it by December 5, 2028, starting December 5, 2026\. Checkpoints: Samples approved by February 1, 2027; First production run by May 1, 2027; Store live by June 1, 2027\. I will review my progress every week\./);
  assert.ok(!/\bundefined\b|\bnull\b|\[object/.test(s));
  const empty = SG.statement(SG.blank(TODAY));
  assert.equal(empty, "", "nothing in, nothing out");
  const noStartMetric = filled(); noStartMetric.measurable.metrics[0].start = "";
  assert.match(SG.statement(noStartMetric), /Sales up to \$50,000/, "an unknown start is not written as 0");
});

test("followUps: asks what is missing and never answers it", () => {
  const ok = SG.followUps(filled());
  assert.deepEqual(ok, [], "a complete goal has nothing to ask");
  const f = filled(); f.measurable.metrics[1].start = ""; f.timebound.checkpoints = []; f.achievable.obstacles = []; f.measurable.metrics = f.measurable.metrics.filter((m) => m.kind !== "money");
  const q = SG.followUps(f).map((x) => x.id);
  assert.deepEqual(q, ["metric_0_start", "money_target", "checkpoints", "obstacles"]);
  const cp = filled(); cp.timebound.checkpoints[2].requirement = "";
  assert.deepEqual(SG.followUps(cp).map((x) => x.id), ["cp_2_requirement"]);
  assert.ok(SG.followUps(f).every((x) => /\?|JARVIS/.test(x.text)));
});

test("save: a new goal is complete and carries everything", () => {
  const fw = filled(); fw.statement = SG.statement(fw);
  let n = 0;
  const r = SG.save([], fw, { now: Date.UTC(2026, 11, 5, 15), makeId: (p) => p + "_" + (++n) }, "");
  assert.ok(r.ok, JSON.stringify(r.errors));
  const g = r.goal;
  assert.deepEqual([g.name, g.category, g.targetDate, g.startDate, g.priority, g.trackMode, g.longTerm], ["Launch and grow my clothing brand", "business", "2028-12-05", "2026-12-05", "high", "metrics", true]);
  assert.equal(g.metrics.length, 2);
  assert.deepEqual(g.metrics.map((m) => [m.name, m.kind, m.start, m.target]), [["Sales", "money", 0, 50000], ["Orders", "number", 0, 300]]);
  assert.equal(g.milestones.length, 3);
  const [c1, c2, c3] = g.milestones;
  assert.deepEqual([c1.text, c1.due, c1.requirement, c1.done], ["Samples approved", "2027-02-01", "3 samples approved by the manufacturer", false]);
  assert.deepEqual([c2.dependsOn, c3.dependsOn], [[c1.id], [c1.id]], "dependencies point at the real checkpoint ids");
  assert.equal(g.framework.statement, fw.statement);
  assert.ok(g.framework.approvedAt > 0);
  assert.match(g.smart.specific, /Launch my clothing brand/);
  assert.deepEqual(g.smart.obstacles, ["School exams in May"]);
  assert.equal(GL.progress(g, []).mode, "metrics");
  assert.equal(GL.progress(g, []).pct, Math.round((0 * 1 + 0 * 1 + 0 * 3) / 5), "a new goal starts at nothing");
});

test("save refuses an unfinished goal and says which step", () => {
  const fw = filled(); fw.relevant.why = ""; fw.statement = "x";
  const r = SG.save([], fw, {}, "");
  assert.equal(r.ok, false);
  assert.equal(r.firstBad, "relevant");
  assert.ok(r.errors.why);
  const nostmt = filled(); nostmt.statement = "";
  assert.equal(SG.save([], nostmt, {}, "").firstBad, "statement");
});

test("editing keeps what already happened: progress, ticks, linked tasks, history; removed rows go; new rows are added", () => {
  const fw = filled(); fw.statement = SG.statement(fw);
  let n = 0; const mk = (p) => p + "_" + (++n);
  const first = SG.save([], fw, { now: 1000, makeId: mk }, "");
  let goals = first.goals;
  // progress made since: metric moved, a checkpoint done and linked to a task, history written
  goals = GL.setMetric(goals, first.goal.id, first.goal.metrics[0].id, 12000, { now: 2000, today: "2026-12-10" }, []).goals;
  goals = GL.setMilestoneDone(goals, first.goal.id, first.goal.milestones[0].id, true, [], { now: 3000 }).goals;
  goals = GL.linkTask(goals, first.goal.id, first.goal.milestones[1].id, "task_9", { now: 3500 }).goals;
  const saved = goals[0];
  const edit = SG.fromGoal(saved, TODAY);
  assert.equal(edit.basics.name, "Launch and grow my clothing brand");
  assert.deepEqual(edit.measurable.metrics.map((m) => m.name), ["Sales", "Orders"]);
  assert.deepEqual(edit.timebound.checkpoints.map((c) => c.text), ["Samples approved", "First production run", "Store live"]);
  edit.basics.targetDate = "2029-01-05";                                    // the target moves
  edit.measurable.metrics[0].target = 60000;                                // a target changes
  edit.timebound.checkpoints[2].text = "Store live and taking orders";     // a checkpoint is re-worded
  edit.timebound.checkpoints.splice(1, 1);                                  // one is removed
  edit.timebound.checkpoints.push({ key: "new", text: "First 50 orders", due: "2027-09-01", requirement: "50 orders shipped", dependsOn: [edit.timebound.checkpoints[1].key] });
  edit.statement = SG.statement(edit);
  const r = SG.save(goals, edit, { now: 9000, makeId: mk }, saved.id);
  assert.ok(r.ok, JSON.stringify(r.errors));
  const g = r.goal;
  assert.equal(g.id, saved.id); assert.equal(g.createdAt, saved.createdAt);
  assert.equal(g.metrics[0].current, 12000, "progress on the metric is kept");
  assert.equal(g.metrics[0].history.length, 1);
  assert.equal(g.metrics[0].target, 60000);
  assert.equal(g.milestones.find((m) => m.id === saved.milestones[0].id).done, true, "a ticked checkpoint stays ticked");
  assert.equal(g.milestones.some((m) => m.id === saved.milestones[1].id), false, "a removed checkpoint is gone");
  assert.ok(g.milestones.find((m) => m.text === "Store live and taking orders"), "a re-worded one is the same checkpoint");
  assert.equal(g.milestones.find((m) => m.text === "First 50 orders").dependsOn[0], saved.milestones[2].id);
  assert.equal(g.history.length, saved.history.length, "the history is kept");
  assert.equal(r.changes.any, true);
  assert.deepEqual([r.changes.targetDate.from, r.changes.targetDate.to], ["2028-12-05", "2029-01-05"]);
  assert.equal(r.changes.removed.length, 1);
  assert.equal(r.changes.added.length, 1);
  assert.equal(r.changes.retitled.length, 1);
  assert.deepEqual(r.changes.metricTargets.map((m) => [m.from, m.to]), [[50000, 60000]]);
  assert.equal(goals[0].metrics[0].target, 50000, "the saved list is not changed in place");
});

test("an older goal opens in the steps with what it has, and nothing is made up", () => {
  const old = { id: "g", name: "Reach $100k", category: "business", targetDate: "2028-12-01", trackMode: "numeric", hasNumericTarget: true, startValue: 0, currentValue: 25000, targetValue: 100000, unit: "$", createdAt: Date.parse("2026-11-01T12:00:00Z"),
    smart: { specific: "Reach $100k in sales", measurable: "Monthly revenue", achievable: "Yes", relevant: "Gratiel", startingPoint: "$0", obstacles: ["Cash"], resources: ["Shopify"], needsStart: false }, milestones: [{ id: "m1", text: "First $1,000", due: "2027-03-01" }] };
  const fw = SG.fromGoal(old, TODAY);
  assert.deepEqual([fw.basics.name, fw.basics.startDate, fw.specific.what, fw.relevant.why, fw.achievable.obstacles], ["Reach $100k", "2026-11-01", "Reach $100k in sales", "Gratiel", ["Cash"]]);
  assert.deepEqual(fw.measurable.metrics.map((m) => [m.kind, m.start, m.target]), [["money", 0, 100000]]);
  assert.equal(fw.statement, "");
  const unknownStart = SG.fromGoal(Object.assign({}, old, { smart: Object.assign({}, old.smart, { needsStart: true }) }), TODAY);
  assert.equal(unknownStart.measurable.metrics[0].start, "", "a goal that never had a starting number does not get a 0");
});

test("clean never throws and never keeps stray fields", () => {
  assert.doesNotThrow(() => SG.clean(null));
  assert.doesNotThrow(() => SG.clean({ basics: 5, specific: [], measurable: { metrics: "x" } }));
  const c = SG.clean({ basics: { name: "  A   goal ", priority: "urgent", evil: 1 }, measurable: { metrics: [{ name: "x", kind: "bogus", target: "$1,500" }] } });
  assert.deepEqual([c.basics.name, c.basics.priority, c.measurable.metrics[0].kind, c.measurable.metrics[0].target], ["A goal", "medium", "number", 1500]);
  assert.equal("evil" in c.basics, false);
});

test("an older numeric goal read into the steps keeps where you are now, its checkpoints keep their ids, ticks and tasks", () => {
  const SGx = require("../../js/smart-goal-logic.js"), GLx = require("../../js/goals-logic.js");
  const old = { id: "g", name: "Reach $50,000 in sales", category: "business", targetDate: "2027-12-03", trackMode: "numeric", hasNumericTarget: true, startValue: 0, targetValue: 50000, currentValue: 5000, unit: "$", createdAt: Date.parse("2026-09-01T12:00:00Z"), priority: "high",
    milestones: [{ id: "ml1", text: "First $1,000", due: "2027-03-01", done: true, doneAt: 5 }, { id: "ml2", text: "First $10,000", due: "2027-09-01", taskId: "t1" }] };
  const fw = SGx.fromGoal(old, "2026-12-05");
  assert.deepEqual([fw.measurable.metrics[0].start, fw.measurable.metrics[0].target, fw.measurable.metrics[0].current, fw.measurable.metrics[0].kind], [0, 50000, 5000, "money"]);
  fw.specific.what = "Reach $50,000 in total sales"; fw.specific.success = "$50,000"; fw.measurable.how = "Total sales"; fw.achievable.resources = ["An audience"]; fw.relevant.why = "To live off it"; fw.statement = "I will reach $50,000."; fw.approvedAt = 1;
  const r = SGx.save([old], fw, { now: 10, makeId: (p) => p + "_new" }, "g");
  assert.ok(r.ok, JSON.stringify(r.errors));
  const m = GLx.metrics(r.goal)[0];
  assert.deepEqual([m.current, m.start, m.target], [5000, 0, 50000], "where you are now is kept, not reset to the start");
  assert.deepEqual(r.goal.milestones.map((x) => [x.id, x.done, x.taskId]), [["ml1", true, undefined], ["ml2", undefined, "t1"]]);
  assert.equal(r.goal.priority, "high");
});

test("a goal drafted by the AI becomes the answers of the steps, with nothing added and the unknowns left empty", () => {
  const SGx = require("../../js/smart-goal-logic.js");
  const op = { op: "goal.create", name: "Reach $100k in revenue", description: null, category: "business", priority: "high", due: "2028-12-01", trackMode: "numeric", unit: "$", startValue: null, targetValue: 100000,
    specific: "Reach $100,000 in total sales", measurable: "Total sales revenue", achievable: "Grow through four drops", relevant: "Funds the five-year vision", startingPoint: null, obstacles: ["Limited time"], resources: ["Inventory budget"],
    milestones: [{ text: "First $1,000", due: "2027-03-01" }, { text: "No date", due: null }] };
  const fw = SGx.fromAiGoal(op, "2026-12-06");
  assert.deepEqual([fw.basics.name, fw.basics.category, fw.basics.priority, fw.basics.targetDate, fw.basics.startDate], ["Reach $100k in revenue", "business", "high", "2028-12-01", "2026-12-06"]);
  assert.deepEqual([fw.specific.what, fw.specific.success, fw.measurable.how, fw.relevant.why], ["Reach $100,000 in total sales", "", "Total sales revenue", "Funds the five-year vision"], "no success statement was made up");
  assert.deepEqual(fw.measurable.metrics.map((m) => [m.name, m.kind, m.unit, m.start, m.target]), [["Reach $100k in revenue", "money", "$", "", 100000]], "no starting number was made up");
  assert.deepEqual(fw.timebound.checkpoints.map((c) => [c.text, c.due, c.requirement]), [["First $1,000", "2027-03-01", ""], ["No date", "", ""]], "no 'done when' was made up");
  const v = SGx.validateAll(fw, "2026-12-06");
  assert.equal(v.ok, false, "it can't be approved as it is: what is missing is asked for");
  assert.ok(SGx.followUps(fw).some((q) => q.id === "metric_0_start"), "the starting number is asked for");
});
