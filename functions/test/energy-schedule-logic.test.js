"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../../js/energy-schedule-logic.js");

const H = (h, m) => h * 60 + (m || 0);
const t = (id, energy, o) => Object.assign({ id, text: id, energy, priority: "medium", order: 0 }, o || {});
const day = (o) => Object.assign({ window: { start: H(7), end: H(21) }, busy: [], protected: [], breakMin: 10 }, o || {});
const at = (r, id) => r.placements.filter((p) => p.id === id)[0];

test("the three kinds, with their names", () => {
  assert.deepEqual(E.ENERGY.map((e) => e.id), ["deep", "moderate", "light"]);
  assert.deepEqual(E.ENERGY.map((e) => e.label), ["Deep work", "Moderate work", "Light work"]);
  assert.deepEqual(E.ENERGY.map((e) => e.hint), ["High concentration", "Medium concentration", "Low concentration"]);
  assert.equal(E.isEnergy("deep"), true);
  assert.equal(E.isEnergy("hard"), false);
  assert.deepEqual([E.rank("deep"), E.rank("moderate"), E.rank("light"), E.rank(undefined)], [0, 1, 2, 1], "no energy sorts as moderate");
});

test("deep work takes the earliest free time, then moderate, then light, whatever order they were listed in", () => {
  const r = E.schedule(day({ tasks: [t("email", "light", { minutes: 30 }), t("plan", "moderate", { minutes: 45 }), t("write", "deep", { minutes: 90 })] }));
  assert.equal(r.unplaced.length, 0);
  assert.equal(at(r, "write").time, "07:00", "deep work first thing in the free day");
  assert.ok(at(r, "plan").start >= at(r, "write").end, "moderate after the deep work");
  assert.ok(at(r, "email").start >= at(r, "plan").end, "light after the moderate work");
});

test("light work is kept for the later part of the day when there is room", () => {
  const r = E.schedule(day({ tasks: [t("admin", "light", { minutes: 30 })] }));
  assert.equal(r.placements[0].time, "14:00", "the middle of 7 AM to 9 PM, not the first free minute");
  assert.match(r.placements[0].why, /later in the day/);
  const early = E.schedule(day({ tasks: [t("admin", "light", { minutes: 30 })], busy: [[H(13, 30), H(21)]] }));
  assert.equal(early.placements[0].time, "07:00", "when nothing later is free it takes the earliest stretch that fits");
  assert.match(early.placements[0].why, /earliest stretch that fits/);
});

test("nothing goes on top of events, timed tasks, time blocks or planned habits, and each commitment keeps a break around it", () => {
  const items = [
    { source: "event", date: "2026-12-03", startMin: H(9), endMin: H(11), point: false },
    { source: "task", date: "2026-12-03", startMin: H(13), endMin: H(13) },                    // a timed task with no length counts as 30 minutes
    { source: "habit", date: "2026-12-03", startMin: H(16), endMin: H(16, 5) },
    { source: "plan", date: "2026-12-03", startMin: H(18), endMin: H(19) },
    { source: "event", date: "2026-12-03", startMin: H(8), endMin: H(8, 30), completed: true } // done: no longer takes time
  ];
  const busy = E.busyFromItems(items, "2026-12-03");
  assert.deepEqual(busy, [[H(9), H(11)], [H(13), H(13, 30)], [H(16), H(16, 5)], [H(18), H(19)]]);
  const r = E.schedule(day({ busy, tasks: [t("a", "deep", { minutes: 120 }), t("b", "deep", { minutes: 60 }), t("c", "moderate", { minutes: 60 })] }));
  r.placements.forEach((p) => {
    busy.forEach((iv) => assert.ok(p.end + 10 <= iv[0] || p.start >= iv[1] + 10, p.id + " keeps a 10-minute break from " + JSON.stringify(iv)));
  });
  assert.equal(at(r, "a").time, "13:45", "the first stretch long enough for two hours: the 7:00-8:50 and 11:15-12:50 gaps are too short, the next one starts after the 1 PM task and its break");
  assert.equal(at(r, "b").time, "07:00", "an hour fits before the 9 AM event (with its break), so the second deep task takes that earlier stretch");
  assert.ok(at(r, "c").start >= at(r, "b").end, "and the moderate task waits for the first deep session of the day");
  assert.equal(at(r, "c").time, "11:15", "then takes the earliest stretch that fits after it");
});

test("sleep and other protected times are never used, including one that runs past midnight", () => {
  const prot = E.protectedOn([{ label: "Sleep", days: [0, 1, 2, 3, 4, 5, 6], start: "22:30", end: "06:30" }, { label: "Dinner", days: [4], start: "18:00", end: "19:00" }], 4);
  assert.deepEqual(prot, [[H(22, 30), 1440], [0, H(6, 30)], [H(18), H(19)]], "Thursday (4): the evening part of tonight, the morning part of last night, and dinner");
  assert.deepEqual(E.protectedOn([{ start: "18:00", end: "19:00", days: [4] }], 3), [], "dinner is only on Thursdays");
  const r = E.schedule(day({ window: { start: H(5), end: H(23) }, protected: prot, tasks: [t("a", "deep", { minutes: 60 }), t("z", "light", { minutes: 30 })] }));
  assert.ok(at(r, "a").start >= H(6, 30), "not in last night's sleep");
  r.placements.forEach((p) => assert.ok(p.end <= H(22, 30) && (p.end <= H(18) || p.start >= H(19)), p.id + " avoids sleep and dinner"));
});

test("tasks stay inside the planner hours and after now", () => {
  const r = E.schedule(day({ window: { start: H(9), end: H(12) }, now: H(10, 20), tasks: [t("a", "deep", { minutes: 60 })] }));
  assert.equal(at(r, "a").time, "10:30", "today, nothing starts before the next quarter hour");
  const none = E.schedule(day({ window: { start: H(9), end: H(12) }, now: H(11, 30), tasks: [t("a", "deep", { minutes: 60 })] }));
  assert.equal(none.placements.length, 0);
  assert.match(none.unplaced[0].reason, /No free stretch of 1 h/);
});

test("a task that does not fit anywhere is left out and says why; the others still get their times", () => {
  const r = E.schedule(day({ window: { start: H(9), end: H(11) }, tasks: [t("big", "deep", { minutes: 240 }), t("small", "deep", { minutes: 30 })] }));
  assert.deepEqual(r.unplaced.map((u) => u.id), ["big"]);
  assert.equal(at(r, "small").time, "09:00");
});

test("a task with no energy is treated as moderate and says so; a missing estimate uses a stated default", () => {
  const r = E.schedule(day({ tasks: [t("x", undefined)] }));
  const p = r.placements[0];
  assert.deepEqual([p.energy, p.assumedEnergy, p.assumedMinutes, p.minutes], ["moderate", true, true, 45]);
  assert.match(p.why, /No energy set, so it is treated as moderate work/);
  assert.match(p.why, /no estimate, so 45 minutes is assumed/);
  const known = E.schedule(day({ tasks: [t("y", "deep", { minutes: 50 })] })).placements[0];
  assert.deepEqual([known.assumedEnergy, known.assumedMinutes, known.minutes], [false, false, 60], "50 minutes is rounded up to a quarter hour");
});

test("within a kind, high priority goes first; locked tasks and tasks that already have a time are left alone", () => {
  const r = E.schedule(day({ tasks: [t("low", "deep", { priority: "low", minutes: 60 }), t("high", "deep", { priority: "high", minutes: 60 }), t("locked", "deep", { locked: true }), t("timed", "deep", { time: "09:00" })] }));
  assert.deepEqual(r.placements.map((p) => p.id), ["high", "low"]);
  assert.equal(at(r, "high").time, "07:00");
});

test("the break between tasks is the one you set, and 0 means back to back", () => {
  const two = (br) => E.schedule(day({ breakMin: br, tasks: [t("a", "deep", { minutes: 60 }), t("b", "deep", { minutes: 60 })] })).placements;
  assert.deepEqual(two(0).map((p) => p.time), ["07:00", "08:00"]);
  assert.deepEqual(two(15).map((p) => p.time), ["07:00", "08:15"]);
  assert.equal(E.clampBreak(999), 60);
  assert.equal(E.clampBreak("x"), 10);
  assert.equal(E.clampBreak(-5), 10);
});

test("free stretches are whole quarter hours and exclude breaks around commitments", () => {
  const s = E.freeSlots({ window: { start: H(9), end: H(12) }, busy: [[H(10), H(10, 30)]], breakMin: 10 });
  assert.deepEqual(s, [{ start: H(9), end: H(9, 50) }, { start: H(10, 45), end: H(12) }]);
});
