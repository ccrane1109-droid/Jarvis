"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const K = require("../../js/checkin-logic.js");

const TODAY = "2026-12-09";
const full = (o) => K.clean(Object.assign({
  school: { rating: "okay" }, feeling: { mental: "good", physical: "fine" }, stress: 5, urge: { level: "none" }, triggers: [], reset: { choice: "walk" },
  priorities: [{ text: "Math homework" }, { text: "Read chapter 4" }, { text: "Pack for tomorrow" }] }, o || {}));

test("the answers are cleaned: unknown words are empty, text is cut, the stress is a whole number 1 to 10, at most 3 priorities and 5 triggers, no repeats", () => {
  const a = K.clean({ school: { rating: "fantastic", note: "x".repeat(900) }, feeling: { mental: "calm", physical: "banana" }, stress: "7.4", urge: { level: "some", for: "boredom" },
    triggers: ["Group chat", "group chat", " ", "Snacks", "a", "b", "c", "d"], reset: { choice: "walk" }, priorities: ["One", { text: "one" }, { text: "Two", taskId: "t2" }, "Three", "Four"] });
  assert.equal(a.school.rating, "", "an unknown word is empty");
  assert.equal(a.school.note.length, 300);
  assert.deepEqual([a.feeling.mental, a.feeling.physical], ["calm", ""]);
  assert.equal(a.stress, 7);
  assert.deepEqual([a.urge.level, a.urge.for], ["some", "boredom"]);
  assert.deepEqual(a.triggers, ["Group chat", "Snacks", "a", "b", "c"], "no repeats, no empties, at most 5");
  assert.deepEqual(a.priorities.map((p) => p.text), ["One", "Two", "Three"]);
  assert.equal(a.priorities[1].taskId, "t2");
  ["0", 0, 11, "", null, undefined, "abc", NaN].forEach((v) => assert.equal(K.clean({ stress: v }).stress, null, String(v) + " is not a stress number"));
  assert.deepEqual(K.clean(null), K.blank());
  assert.deepEqual(K.clean("nonsense"), K.blank());
});

test("the pause step only appears when there is an urge, and the question numbers skip it", () => {
  assert.deepEqual(K.stepsFor(full()), ["school", "feeling", "stress", "urge", "triggers", "reset", "priorities"]);
  assert.deepEqual(K.stepsFor(full({ urge: { level: "some" } })), ["school", "feeling", "stress", "urge", "pause", "triggers", "reset", "priorities"]);
  assert.deepEqual(K.stepsFor(full({ urge: { level: "strong" } })).indexOf("pause"), 4);
  assert.deepEqual(["school", "feeling", "stress", "urge", "triggers", "reset", "priorities"].map((s) => K.numberOf(s, full({ urge: { level: "strong" } }))), [1, 2, 3, 4, 5, 6, 7], "seven questions, with or without the pause");
  assert.equal(K.numberOf("pause", full({ urge: { level: "some" } })), 0);
});

test("each step needs only the one thing it is about, and says so kindly", () => {
  const e = K.blank();
  assert.equal(K.validate(e, "school").ok, false);
  assert.equal(K.validate(Object.assign({}, e, { school: { rating: "rough" } }), "school").ok, true);
  assert.match(K.validate({ feeling: { mental: "calm" } }, "feeling").error, /body/);
  assert.match(K.validate({ feeling: { physical: "fine" } }, "feeling").error, /mind/);
  assert.equal(K.validate({ feeling: { mental: "calm", physical: "fine" } }, "feeling").ok, true);
  assert.equal(K.validate({ stress: 3 }, "stress").ok, true);
  assert.equal(K.validate({}, "stress").ok, false);
  assert.equal(K.validate({}, "urge").ok, false);
  assert.equal(K.validate({}, "triggers").ok, true, "triggers are optional: nothing in particular is an answer");
  assert.equal(K.validate({}, "reset").ok, false);
  assert.equal(K.validate({ reset: { choice: "other" } }, "reset").ok, true);
  assert.equal(K.validate({}, "priorities").ok, false);
  assert.equal(K.validate({ priorities: ["One thing"] }, "priorities").ok, true, "one clear priority is a fine plan");
  assert.equal(K.validate({}, "pause").ok, false);
  assert.equal(K.validate({ pause: { decision: "wait" } }, "pause").ok, true);
  assert.equal(K.validate({ pause: { decision: "choose" } }, "pause").ok, false, "choosing needs words");
  assert.equal(K.validate({ pause: { decision: "choose", text: "to take a walk first" } }, "pause").ok, true);
  assert.equal(K.validate({ pause: { decision: "nope" } }, "pause").ok, false);
});

test("what the answers say: heavy days and urges are noticed", () => {
  assert.deepEqual(K.flags(full()), { band: "medium", urge: false, strongUrge: false, lowEnergy: false, heavy: false, reachOut: false });
  assert.equal(K.flags(full({ stress: 8 })).heavy, true);
  assert.equal(K.flags(full({ stress: 8 })).reachOut, false);
  assert.equal(K.flags(full({ stress: 9 })).reachOut, true);
  assert.equal(K.flags(full({ feeling: { mental: "overwhelmed", physical: "fine" } })).reachOut, true);
  assert.equal(K.flags(full({ feeling: { mental: "good", physical: "unwell" } })).heavy, true);
  assert.equal(K.flags(full({ school: { rating: "awful" } })).heavy, true);
  assert.equal(K.flags(full({ feeling: { mental: "good", physical: "tired" } })).lowEnergy, true);
  assert.equal(K.flags(full({ urge: { level: "strong" } })).strongUrge, true);
  assert.deepEqual([K.band(1), K.band(4), K.band(5), K.band(7), K.band(8), K.band(10), K.band(null)], ["low", "low", "medium", "medium", "high", "high", ""]);
});

test("the wording back is kind and never a score; the pause shows the person's own 10-10-10 and never invents one", () => {
  assert.match(K.acknowledge("school", full({ school: { rating: "awful" } })), /do not have to fix all of it/);
  assert.match(K.acknowledge("stress", full({ stress: 9 })), /Be gentle/);
  assert.match(K.acknowledge("stress", full({ stress: 2 })), /Low stress/);
  assert.match(K.acknowledge("urge", full({ urge: { level: "some" } })), /signal, not a verdict/);
  assert.match(K.acknowledge("urge", full()), /keep it that way/);
  ["school", "feeling", "stress", "urge", "triggers"].forEach((s) => assert.doesNotMatch(K.acknowledge(s, full({ stress: 9, urge: { level: "strong" }, school: { rating: "awful" } })), /fail|lazy|weak|should have|disappoint/i, s + " has no shaming words"));
  const none = K.pauseScript("");
  assert.deepEqual([none.hasMethod, none.method], [false, ""]);
  assert.match(none.lines.join(" "), /Write your 10-10-10 below once/);
  const mine = K.pauseScript("  10 deep breaths, 10 minutes away, then decide  ");
  assert.deepEqual([mine.hasMethod, mine.method], [true, "10 deep breaths, 10 minutes away, then decide"]);
  assert.match(mine.lines.join(" "), /Run your 10-10-10 now/);
  assert.doesNotMatch(none.lines.concat(mine.lines).join(" "), /minutes? from now|10 months|10 years/, "what 10-10-10 means is never assumed");
});

test("an ordinary afternoon: a reset, then each priority with a meaningful break between, then a wrap-up; nothing past three priorities", () => {
  const p = K.buildPlan(full());
  assert.deepEqual(p.items.map((i) => i.id), ["reset", "p1", "b1", "p2", "b2", "p3", "wrap"]);
  assert.deepEqual(p.items.map((i) => i.minutes), [10, 25, 5, 25, 5, 25, 5], "a medium stress asks for a 10-minute reset; focus 25, break 5");
  assert.equal(p.items[0].title, "Reset: Walk or get outside");
  assert.deepEqual(p.items.filter((i) => i.type === "work").map((i) => [i.title, i.must]), [["Math homework", true], ["Read chapter 4", true], ["Pack for tomorrow", true]]);
  assert.equal(p.lighter, false);
  assert.equal(p.totalMin, 100);
  assert.equal(p.label, "Made by rules from your answers. It is not an AI.");
  assert.ok(p.guardrails.some((g) => /meaningful break restores you and has an end time/.test(g)), "meaningful break is told apart from wasting time");
  assert.equal(K.buildPlan(full({ priorities: [{ text: "Only this" }] })).items.map((i) => i.id).join(), "reset,p1,wrap", "one priority: no breaks to put between");
});

test("a heavy day is a lighter plan: a longer reset, shorter focus, one must, the rest only with energy; a tired body gets rest", () => {
  const h = K.buildPlan(full({ stress: 9, reset: { choice: "water" } }));
  assert.equal(h.lighter, true);
  assert.equal(h.items[0].minutes, 20, "a longer reset at high stress");
  assert.deepEqual(h.items.filter((i) => i.type === "work").map((i) => [i.minutes, i.must]), [[20, true], [20, false], [20, false]]);
  assert.ok(h.notes.some((n) => /lighter afternoon on purpose/.test(n)));
  assert.equal(h.items.find((i) => i.id === "b1").minutes, 10);
  const t = K.buildPlan(full({ feeling: { mental: "good", physical: "tired" } }));
  assert.deepEqual(t.items.map((i) => i.id).slice(0, 3), ["reset", "rest", "p1"], "a tired body: rest is in the plan");
  assert.equal(K.buildPlan(full({ feeling: { mental: "good", physical: "tired" }, reset: { choice: "rest" } })).items.filter((i) => i.type === "rest").length, 0, "a rest is not added twice");
  assert.equal(K.buildPlan(full({ stress: 9, feeling: { mental: "good", physical: "tired" } })).items.filter((i) => i.type === "rest").length, 0, "on a heavy day the reset is the longer rest");
  assert.equal(K.buildPlan(full({ reset: { choice: "other", text: "Play guitar" } })).items[0].title, "Reset: Play guitar");
  assert.equal(K.buildPlan(full({ stress: 2, reset: { choice: "rest" } })).items[0].minutes, 15, "a rest takes at least 15 minutes");
});

test("free time from the calendar: later priorities become 'if time allows', the first never does; times are laid out from the start time", () => {
  const p = K.buildPlan(full(), { freeMin: 50, startMin: 15 * 60 + 30 });
  assert.deepEqual(p.items.filter((i) => i.type === "work").map((i) => [i.id, !!i.bonus, i.must]), [["p1", false, true], ["p2", true, false], ["p3", true, false]]);
  assert.ok(p.notes.some((n) => /about 50 minutes free/.test(n)));
  assert.deepEqual([p.items[0].start, p.items[0].end, p.items[1].start, p.items[1].end], [930, 940, 940, 965]);
  const ok = K.buildPlan(full(), { freeMin: 300 });
  assert.equal(ok.items.some((i) => i.bonus), false);
  assert.equal(ok.notes.length, 0);
  assert.equal(K.buildPlan(full(), { freeMin: 0 }).items.find((i) => i.id === "p1").bonus, undefined, "the first priority is never dropped");
  assert.equal(K.buildPlan(full()).startMin, null);
});

test("triggers and urges become plain if-then lines in the person's own words", () => {
  const p = K.buildPlan(full({ triggers: ["Group chat", "Being alone in my room"], urge: { level: "strong" }, reset: { choice: "walk" } }));
  assert.ok(p.guardrails.includes("Trigger: Group chat. If it shows up, I do my reset first (walk or get outside)."));
  assert.ok(p.guardrails.some((g) => /Being alone in my room/.test(g)));
  assert.ok(p.guardrails.some((g) => /pause and run my 10-10-10 before I decide anything/.test(g)));
  assert.equal(K.buildPlan(full()).guardrails.length, 1, "no triggers and no urge: only the break guidance");
});

test("records: one check-in a day (doing it again replaces it), the plan is kept as made, nothing is saved half-finished", () => {
  const a = full(), plan = K.buildPlan(a);
  assert.equal(K.save([], TODAY, K.blank(), plan).ok, false, "an unfinished check-in is not saved");
  assert.equal(K.save([], "nope", a, plan).ok, false);
  const r1 = K.save([], TODAY, a, plan, { now: 1000 });
  assert.ok(r1.ok);
  assert.deepEqual([r1.record.id, r1.record.kind, r1.record.date, r1.record.createdAt, r1.record.updatedAt], ["ci_" + TODAY, "checkin", TODAY, 1000, 1000]);
  assert.equal(K.forDate(r1.records, TODAY).plan.items.length, 7);
  const again = K.save(r1.records, TODAY, full({ stress: 8 }), null, { now: 2000 });
  assert.equal(again.records.length, 1, "the same day replaces");
  assert.deepEqual([again.record.createdAt, again.record.updatedAt, again.record.answers.stress, again.record.plan.lighter], [1000, 2000, 8, true]);
  const other = K.save(again.records, "2026-12-08", a, plan, { now: 3000 });
  assert.deepEqual(K.liveCheckins(other.records).map((r) => r.date), [TODAY, "2026-12-08"], "newest first");
  assert.deepEqual(K.liveCheckins([{ id: "x", kind: "settings" }, { id: "y" }, null, 5, { id: "ci_2026-12-01", kind: "checkin", date: "2026-12-01" }]), [], "records that are not whole check-ins are ignored (and left alone by the store)");
});

test("ticking plan items, linking tasks, deleting and bringing back", () => {
  const plan = K.buildPlan(full());
  let recs = K.save([], TODAY, full(), plan, { now: 1000 }).records;
  const done = K.setDone(recs, TODAY, "p1", true, { now: 1100 });
  assert.deepEqual(K.forDate(done.records, TODAY).doneIds, ["p1"]);
  assert.deepEqual(K.forDate(K.setDone(done.records, TODAY, "p1", false, { now: 1200 }).records, TODAY).doneIds, []);
  assert.equal(K.setDone(recs, "2026-01-01", "p1", true).ok, false, "no check-in that day");
  const linked = K.linkTasks(recs, TODAY, { p1: "t_a", p3: "t_c" }, { now: 1300 }).record;
  assert.deepEqual(linked.answers.priorities.map((p) => p.taskId), ["t_a", "", "t_c"]);
  assert.deepEqual(linked.plan.items.filter((i) => i.type === "work").map((i) => i.taskId || ""), ["t_a", "", "t_c"]);
  const gone = K.remove(recs, "ci_" + TODAY, { now: 1400 });
  assert.equal(K.forDate(gone.records, TODAY), null);
  assert.equal(gone.records.length, 1, "kept as a tombstone so the deletion reaches the other device");
  assert.equal(gone.record.deletedAt, 1400);
  const back = K.restore(gone.records, "ci_" + TODAY, { now: 1500 });
  assert.ok(K.forDate(back.records, TODAY));
  assert.equal(back.record.deletedAt, undefined);
  assert.ok(back.record.updatedAt > gone.record.updatedAt, "the undo is newer than the delete");
  assert.equal(K.remove(gone.records, "ci_" + TODAY).ok, false, "already gone");
});

test("your 10-10-10 is one record in your words; empty until you write it", () => {
  assert.equal(K.method([]), "");
  const s = K.setMethod([], "  Wait 10 minutes.\nThink about 10 hours from now.  ", { now: 10 });
  assert.equal(K.method(s.records), "Wait 10 minutes.\nThink about 10 hours from now.");
  const s2 = K.setMethod(s.records, "My new words", { now: 5 });
  assert.equal(s2.records.length, 1);
  assert.equal(K.method(s2.records), "My new words");
  assert.ok(s2.record.updatedAt > s.record.updatedAt, "an edit is always newer, even on a slow clock, so it wins when two devices merge");
  assert.equal(K.method(K.setMethod(s2.records, "", {}).records), "", "it can be cleared");
  assert.equal(K.liveCheckins(s2.records).length, 0, "the settings record is not a check-in");
});

test("done is ticked by hand or by the linked task; yesterday's recap is plain and kind", () => {
  const plan = K.buildPlan(full());
  let recs = K.save([], "2026-12-08", full(), plan, { now: 1 }).records;
  recs = K.linkTasks(recs, "2026-12-08", { p1: "t1" }, { now: 2 }).records;
  const tasks = [{ id: "t1", text: "Math homework", completed: true }, { id: "t2", text: "x", completed: false }];
  let r = K.recap(recs, TODAY, tasks);
  assert.deepEqual([r.date, r.total, r.done], ["2026-12-08", 3, 1]);
  assert.equal(r.line, "You finished 1 of 3. That is real progress.");
  recs = K.setDone(recs, "2026-12-08", "p2", true, { now: 3 }).records;
  recs = K.setDone(recs, "2026-12-08", "p3", true, { now: 4 }).records;
  assert.equal(K.recap(recs, TODAY, tasks).line, "You finished all 3 priorities. Nice work.");
  assert.match(K.recap(recs, TODAY, [{ id: "t1", completed: false }]).line, /^You finished 2 of 3/);
  const none = K.recap(K.save([], "2026-12-08", full(), plan, { now: 1 }).records, TODAY, []);
  assert.match(none.line, /information, not a failure/);
  assert.doesNotMatch(none.line, /lazy|should have|you failed/i);
  assert.equal(K.recap(recs, "2026-12-08", tasks), null, "today's own check-in is not yesterday's");
  assert.equal(K.recap([], TODAY, []), null);
  assert.equal(K.itemDone(null, null, []), false);
});

test("the summary counts days you checked in, never a streak; triggers you name often come back as one-tap choices", () => {
  const plan = K.buildPlan(full());
  let recs = [];
  ["2026-12-09", "2026-12-07", "2026-12-04", "2026-12-01", "2026-11-20"].forEach((d, i) => { recs = K.save(recs, d, full({ stress: 3 + i, triggers: i < 3 ? ["Group chat", "Snacks"] : ["Group chat"] }), plan, { now: 100 + i }).records; });
  const s = K.summary(recs, TODAY, []);
  assert.equal(s.daysOf7, 3, "3 of the last 7 days (Dec 3 to Dec 9)");
  assert.deepEqual(s.shown.map((x) => [x.date, x.stress]), [["2026-12-09", 3], ["2026-12-07", 4], ["2026-12-04", 5], ["2026-12-01", 6], ["2026-11-20", 7]]);
  assert.deepEqual(K.triggerSuggestions(recs, 2), ["Group chat", "Snacks"]);
  assert.deepEqual(K.triggerSuggestions([], 6), []);
  assert.equal(K.summary(recs, TODAY, []).shown.length, 5);
});

test("the day's top three from the priorities", () => {
  assert.deepEqual(K.topChanges([{ text: "A", taskId: "t1" }, "B", { text: "C" }, { text: "D" }]), [{ index: 0, taskId: "t1", text: "A" }, { index: 1, taskId: "", text: "B" }, { index: 2, taskId: "", text: "C" }]);
  assert.deepEqual(K.topChanges([]), []);
});
