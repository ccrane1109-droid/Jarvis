"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const SC = require("../../js/schedule-core-logic.js");

const D = "2026-11-30";
let n = 0;
function it(source, o) {
  const s = o.start, e = o.end;
  const id = o.id || ("x" + (++n));
  return Object.assign({
    key: SC.occurrenceKey(source, id, D), id: id, source: source, title: o.title || id, date: D, endDate: D, allDay: false, completed: false,
    point: e === undefined, startMin: s, endMin: e === undefined ? s + 30 : e, conflict: false, conflictWith: []
  }, o.extra || {});
}

test("occurrenceKey: a habit occurrence, a task, a block and an event each have one identifier", () => {
  assert.equal(SC.occurrenceKey("habit", "h1", D), "habit:h1@" + D);
  assert.equal(SC.occurrenceKey("task", "t1", D), "task:t1");
  assert.equal(SC.occurrenceKey("plan", "b1", D), "block:b1@" + D);
  assert.equal(SC.occurrenceKey("event", "e1", D), "e1@" + D);
  assert.notEqual(SC.occurrenceKey("habit", "h1", D), SC.occurrenceKey("habit", "h1", "2026-12-01"));
});

test("a habit with a length overlaps by interval, like an event", () => {
  const run = it("habit", { id: "run", title: "Run", start: 420, end: 480 });         // 7:00 to 8:00
  const call = it("plan", { id: "call", title: "Call", start: 450, end: 510 });       // 7:30 to 8:30
  const lunch = it("plan", { id: "lunch", title: "Lunch", start: 720, end: 780 });
  SC.markConflicts([run, call, lunch]);
  assert.equal(run.conflict, true); assert.deepEqual(run.conflictWith, ["Call"]);
  assert.equal(call.conflict, true); assert.deepEqual(call.conflictWith, ["Run"]);
  assert.equal(lunch.conflict, false);
});

test("a habit or a task with no length is only tested at its start", () => {
  const block = it("plan", { id: "b", title: "Deep work", start: 540, end: 600 });     // 9:00 to 10:00
  const inside = it("habit", { id: "h", title: "Stretch", start: 570 });               // 9:30, no length
  const after = it("habit", { id: "h2", title: "Water", start: 600 });                 // 10:00 sharp: block has ended
  const task = it("task", { id: "t", title: "Email", start: 540 });                    // 9:00 start
  SC.markConflicts([block, inside, after, task]);
  assert.equal(inside.conflict, true);
  assert.equal(after.conflict, false);
  assert.equal(task.conflict, true);
  assert.deepEqual(block.conflictWith.sort(), ["Email", "Stretch"]);
});

test("two points at the same minute overlap; different minutes do not; a done habit is out of it", () => {
  const a = it("habit", { id: "a", title: "A", start: 480 }), b = it("task", { id: "b", title: "B", start: 480 }), c = it("task", { id: "c", title: "C", start: 481 });
  SC.markConflicts([a, b, c]);
  assert.equal(a.conflict, true); assert.equal(b.conflict, true); assert.equal(c.conflict, false);
  const d = it("habit", { id: "d", title: "D", start: 600, extra: { completed: true } }), e = it("task", { id: "e", title: "E", start: 600 });
  SC.markConflicts([d, e]);
  assert.equal(d.conflict, false); assert.equal(e.conflict, false);
});

test("a skipped habit day does not occupy time", () => {
  const h = it("habit", { id: "s", title: "Skipped", start: 600, end: 660, extra: { skipped: true } }), t = it("plan", { id: "p", title: "Block", start: 610, end: 640 });
  SC.markConflicts([h, t]);
  assert.equal(h.conflict, false); assert.equal(t.conflict, false);
});

test("findPairs counts each overlapping pair once", () => {
  const a = it("plan", { id: "a", start: 600, end: 660 }), b = it("habit", { id: "b", start: 630, end: 690 }), c = it("habit", { id: "c", start: 640 });
  assert.equal(SC.findPairs([a, b, c]).length, 3);       // a-b, a-c, b-c
});

test("untimedHabits lists the habits that are due without a time, once, and not those that have a timed item", () => {
  const detail = { date: D, groups: {
    morning: [{ id: "h1", name: "Run", time: "07:00", done: false, state: "pending" }],
    afternoon: [], evening: [],
    anytime: [{ id: "h2", name: "Read", time: "", done: false, state: "pending", editable: true }, { id: "h3", name: "Water", time: "", done: true, state: "done", editable: true }, { id: "h4", name: "Assigned", time: "", done: false, state: "pending" }]
  }, flexible: [{ id: "h5", name: "Gym", time: "", done: false, state: "unscheduled", week: { done: 1, target: 3 } }], paused: [] };
  const list = SC.untimedHabits(detail, { h4: true }, D);
  assert.deepEqual(list.map(function (r) { return r.id; }), ["h2", "h5", "h3"]);       // not done first, flexible after those due, done last
  const water = list.filter(function (r) { return r.id === "h3"; })[0];
  assert.equal(water.completed, true); assert.equal(water.untimed, true); assert.equal(water.key, "habit:h3@" + D);
  assert.equal(list.filter(function (r) { return r.id === "h5"; })[0].flexible, true);
  assert.deepEqual(SC.untimedHabits(null, {}, D), []);
});

test("counts: a habit is counted once, flexible and skipped ones are not due", () => {
  const items = [
    it("habit", { id: "h1", start: 420, extra: { completed: true } }), it("habit", { id: "h2", start: 480 }),
    it("habit", { id: "h6", start: 500, extra: { skipped: true } }),
    it("task", { id: "t1", start: 540 }), it("task", { id: "t2", start: 600, extra: { completed: true } }),
    it("plan", { id: "b1", start: 700, end: 760 }), it("event", { id: "e1", start: 800, end: 860 })
  ];
  const un = [{ id: "h3", completed: true, source: "habit", key: "habit:h3@" + D }, { id: "h4", completed: false, source: "habit", key: "habit:h4@" + D }, { id: "h5", flexible: true, completed: false, source: "habit", key: "habit:h5@" + D }];
  const c = SC.counts(items, D, un);
  assert.deepEqual(c.habits, { total: 4, done: 2, timed: 2, untimed: 2, flexible: 1 });
  assert.deepEqual(c.tasks, { total: 2, done: 1 });
  assert.equal(c.blocks, 1); assert.equal(c.events, 1);
  assert.equal(c.total, 2 + 2 + 1 + 1 + 2);              // 2 timed habits + 2 tasks + 1 block + 1 event + 2 untimed habits
  assert.equal(c.done, 1 + 1 + 1);                        // h1, t2, h3
  assert.equal(SC.habitsLine(c), "2 of 4 habits done");
  assert.equal(SC.habitsLine({ habits: { total: 0 } }), "");
});
