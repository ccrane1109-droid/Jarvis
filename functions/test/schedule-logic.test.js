"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../../js/calendar-logic.js");
const S = require("../../js/schedule-logic.js");

const NY = "America/New_York", TODAY = "2026-11-04", NOW = 10 * 60 + 20;   // Wednesday, 10:20
let n = 0;
const ctx = () => ({ now: 1000, zone: NY, defaultDuration: 60, makeId: () => "e" + (++n) });
function mk(list) {
  let events = [];
  list.forEach((o) => { const r = C.add(events, Object.assign({ date: TODAY, time: "10:00", endTime: "11:00", category: "work" }, o), ctx()); assert.equal(r.ok, true, r.error); events = r.events; });
  return events;
}
const items = (events, tasks, goals) => C.expand(events, "2026-06-01", "2026-12-31", NY).concat(C.taskItems(tasks || [], "2026-06-01", "2026-12-31"), S.goalItems(goals, "2026-06-01", "2026-12-31"));
const sum = (it, extra) => S.summarize(it, Object.assign({ today: TODAY, nowMin: NOW, weekStart: 1 }, extra || {}));
const titles = (l) => l.map((i) => i.title);

test("goal target dates become calendar items, and only dates somebody entered", () => {
  const goals = [{ id: "pg1", name: "Run a 5k", targetDate: "2026-11-25", completed: false }, { id: "pg2", name: "Nope", targetDate: "bad" }, { id: "pg3", name: "Done goal", targetDate: "2026-11-20", completed: true },
    { id: "pg4", name: "No date", targetDate: "" }, { id: "pg5", name: "", targetDate: "2026-11-21" }, { name: "No id", targetDate: "2026-11-22" }, null];
  const out = S.goalItems(goals, "2026-10-01", "2026-12-31");
  assert.deepEqual(titles(out).sort(), ["Goal: Done goal", "Goal: Run a 5k"]);
  const g1 = out.find((i) => i.id === "pg1");
  assert.deepEqual([g1.source, g1.kind, g1.category, g1.priority, g1.allDay, g1.point, g1.date, g1.readOnly, g1.completed, g1.key], ["goal", "milestone", "personal", "medium", true, true, "2026-11-25", true, false, "goal:pg1"]);
  assert.equal(out.find((i) => i.id === "pg3").completed, true, "a completed goal is done, so never overdue");
  assert.deepEqual(S.goalItems(goals, "2026-11-10", "2026-11-12"), [], "only dates inside the range");
  assert.deepEqual(S.goalItems(null, "2026-10-01", "2026-12-31"), []);
  assert.deepEqual(S.goalItems(undefined, "2026-10-01", "2026-12-31"), []);
  assert.equal(typeof S.businessItems, "undefined", "nothing about the removed Business section is left");
});

test("today: events, all-day items and tasks, in order, with what has passed marked", () => {
  const ev = mk([
    { title: "Standup", time: "09:30", endTime: "10:00" },
    { title: "Design review", time: "10:00", endTime: "11:00" },
    { title: "Film", time: "14:00", endTime: "16:00" },
    { title: "Trade show", allDay: true, date: "2026-11-03", endDate: "2026-11-05" },
    { title: "Tomorrow thing", date: "2026-11-05" }
  ]);
  const s = sum(items(ev, [{ id: "k1", date: TODAY, text: "Email supplier", time: "", priority: "high" }]));
  assert.deepEqual(titles(s.today), ["Trade show", "Email supplier", "Standup", "Design review", "Film"]);
  assert.equal(s.today[0].allDay && s.today[1].allDay, true, "all-day items come first");
  const by = {}; s.today.forEach((i) => { by[i.title] = i; });
  assert.equal(by.Standup.passed, true, "9:30-10:00 is over at 10:20");
  assert.equal(by["Design review"].passed, false, "10:00-11:00 is on now");
  assert.equal(by.Film.passed, false);
  assert.equal(s.counts.eventsToday, 4, "events, not tasks (the trade show spans today)");
  assert.equal(s.counts.openToday, 1);
});

test("next up: the event on now, else the next one today, else nothing", () => {
  const ev = mk([{ title: "Standup", time: "09:30", endTime: "10:00" }, { title: "Design review", time: "10:00", endTime: "11:00" }, { title: "Film", time: "14:00", endTime: "16:00" }]);
  let s = sum(items(ev));
  assert.deepEqual([s.nextUp.item.title, s.nextUp.state], ["Design review", "now"]);
  s = sum(items(ev), { nowMin: 11 * 60 + 5 });
  assert.deepEqual([s.nextUp.item.title, s.nextUp.state], ["Film", "next"]);
  s = sum(items(ev), { nowMin: 17 * 60 });
  assert.equal(s.nextUp, null, "nothing left today");
  const ticked = mk([{ title: "Call", kind: "task", time: "12:00" }]);
  assert.equal(sum(items(ticked)).nextUp, null, "a task is not an event: it is never 'next up'");
});

test("overdue: things with a date that passed and were not ticked, not events, not ticked ones", () => {
  const ev = mk([
    { title: "Old task", kind: "task", date: "2026-11-01", time: "" },
    { title: "Old but done", kind: "task", date: "2026-11-01", time: "", completed: true },
    { title: "Old milestone", kind: "milestone", date: "2026-10-30", time: "" },
    { title: "Past event", date: "2026-11-02" },
    { title: "Earlier today", kind: "task", time: "08:00" },
    { title: "Later today", kind: "task", time: "15:00" },
    { title: "Ancient", kind: "task", date: "2026-07-01", time: "" }
  ]);
  const tasks = [{ id: "k1", date: "2026-11-02", text: "Yesterday-ish task", priority: "medium", kind: "deadline" }, { id: "k2", date: "2026-11-02", text: "Ticked", completed: true, kind: "deadline" }];
  const s = sum(items(ev, tasks));
  assert.deepEqual(titles(s.overdue), ["Old milestone", "Old task", "Yesterday-ish task", "Earlier today"]);
  assert.equal(s.counts.overdue, 4);
  assert.equal(S.isOverdue({ point: true, completed: false, date: TODAY, allDay: true }, TODAY, NOW), false, "an all-day task due today is not late yet");
});

test("next task: the soonest unticked task, never one that is overdue", () => {
  const ev = mk([{ title: "Low one", kind: "task", date: "2026-11-06", time: "", priority: "low" }, { title: "High one", kind: "task", date: "2026-11-06", time: "", priority: "high" }, { title: "Late", kind: "task", date: "2026-11-01", time: "" }]);
  let s = sum(items(ev));
  assert.equal(s.nextTask.title, "High one", "same day: the higher priority first");
  s = sum(items(ev, [{ id: "k1", date: TODAY, text: "Today's task", priority: "low" }]));
  assert.equal(s.nextTask.title, "Today's task", "a task for today comes before later days");
  assert.equal(sum(items([])).nextTask, null);
});

test("deadlines: the next 14 days, soonest first, not today's, not ticked", () => {
  const ev = mk([
    { title: "Printer due", kind: "task", date: "2026-11-06", time: "" },
    { title: "Launch day", kind: "milestone", date: "2026-11-18", time: "" },
    { title: "Too far", kind: "milestone", date: "2026-11-19", time: "" },
    { title: "Done", kind: "task", date: "2026-11-07", time: "", completed: true },
    { title: "Today's", kind: "task", date: TODAY, time: "" }
  ]);
  const s = sum(items(ev, [{ id: "t1", date: "2026-11-05", text: "Pay supplier", time: "", priority: "high", completed: false }]));
  assert.deepEqual(titles(s.deadlines), ["Pay supplier", "Printer due", "Launch day"]);
  assert.equal(S.whenLabel("2026-11-05", TODAY), "Tomorrow");
  assert.equal(S.whenLabel("2026-11-18", TODAY), "In 14 days");
  assert.equal(S.whenLabel(TODAY, TODAY), "Today");
  assert.equal(S.whenLabel("2026-11-01", TODAY), "3 days ago");
});

test("weekly priorities: high-priority things still to come this week", () => {
  const ev = mk([
    { title: "Big call", time: "15:00", endTime: "16:00", priority: "high" },
    { title: "Over already", time: "08:00", endTime: "09:00", priority: "high" },
    { title: "Friday launch", kind: "milestone", date: "2026-11-06", time: "", priority: "high" },
    { title: "Next week", date: "2026-11-10", priority: "high" },
    { title: "Normal", date: "2026-11-05" },
    { title: "Done", kind: "task", date: "2026-11-05", time: "", priority: "high", completed: true }
  ]);
  const s = sum(items(ev));
  assert.deepEqual(titles(s.priorities), ["Big call", "Friday launch"]);
  assert.equal(sum(items(ev), { weekStart: 0 }).priorities.length, 2);
});

test("a ticked item is never late, and an empty schedule is just empty", () => {
  const s = sum(items([]));
  assert.deepEqual([s.today, s.nextUp, s.nextTask, s.overdue, s.deadlines, s.priorities], [[], null, null, [], [], []]);
  assert.deepEqual(s.counts, { today: 0, eventsToday: 0, openToday: 0, habitsToday: 0, habitsDoneToday: 0, overdue: 0, deadlines: 0, priorities: 0 });
  assert.equal(S.summarize(null, { today: TODAY, nowMin: 0 }).counts.today, 0);
});

test("the briefing line says what is true and nothing else", () => {
  const ev = mk([{ title: "Design review", time: "10:00", endTime: "11:00" }, { title: "Late task", kind: "task", date: "2026-11-01", time: "" }, { title: "Launch", kind: "milestone", date: "2026-11-06", time: "" }]);
  const s = sum(items(ev));
  assert.equal(S.briefingLine(s, TODAY, C.timeLabel), "1 event today · on now: Design review at 10:00 AM · 1 overdue · next deadline: Launch (in 2 days)");
  assert.equal(S.briefingLine(sum(items([])), TODAY, C.timeLabel), "no events today");
});

test("today hour by hour: the day's window, what is folded away, and where each item sits", () => {
  const ev = mk([
    { title: "Standup", time: "09:30", endTime: "10:00" },
    { title: "Design review", time: "10:00", endTime: "12:30" },
    { title: "Film", time: "14:00", endTime: "16:00" },
    { title: "Trade show", allDay: true, date: "2026-11-03", endDate: "2026-11-05" },
    { title: "Night shoot", time: "23:15", endTime: "23:45" }
  ]);
  const today = sum(items(ev, [{ id: "k1", date: TODAY, text: "Call Sam", time: "11:00" }, { id: "k2", date: TODAY, text: "Email supplier", time: "" }])).today;
  const d = S.daySlots(today, { today: TODAY, nowHour: 10 });
  assert.deepEqual(d.allDay.map((i) => i.title), ["Trade show", "Email supplier"], "untimed items are their own group");
  assert.deepEqual([d.slots[0].hour, d.slots[d.slots.length - 1].hour], [9, 23], "from the hour just gone to the last item (a 11:15 PM item stretches the 10 PM end)");
  const by = (h) => d.slots.find((s) => s.hour === h);
  assert.deepEqual(by(9).items.map((i) => i.title), ["Standup"]);
  assert.deepEqual(by(10).items.map((i) => i.title), ["Design review"], "a long event sits in the hour it starts");
  assert.equal(by(11).items.map((i) => i.title).join(), "Call Sam", "a task with a time sits in its hour");
  assert.equal(by(12).items.length, 0, "the hour a long event runs into is just free");
  assert.equal(by(10).isNow, true);
  assert.equal(by(9).isNow, false);
  assert.deepEqual(d.earlier, { hours: 3, items: 0 }, "6, 7 and 8 AM are folded away, with nothing in them");
  assert.equal(d.canCollapse, false);
  const open = S.daySlots(today, { today: TODAY, nowHour: 10, showEarlier: true });
  assert.equal(open.slots[0].hour, 6);
  assert.equal(open.earlier, null);
  assert.equal(open.canCollapse, true, "once expanded it can be folded again");
  // something earlier today is counted in the fold
  const early = sum(items(mk([{ title: "Breakfast", time: "07:00", endTime: "07:30" }]))).today;
  assert.deepEqual(S.daySlots(early, { today: TODAY, nowHour: 15 }).earlier, { hours: 8, items: 1 });
  // early morning and late night stretch the window to include the hour it is now
  assert.equal(S.daySlots([], { today: TODAY, nowHour: 3 }).slots[0].hour, 3);
  assert.equal(S.daySlots([], { today: TODAY, nowHour: 3 }).earlier, null);
  assert.deepEqual([S.daySlots([], { today: TODAY, nowHour: 12 }).slots.length], [12], "an empty day still shows its hours (11 AM to 10 PM) so you can add to them");
  assert.deepEqual(S.daySlots(null, { today: TODAY, nowHour: 12 }).allDay, []);
});

test("an item that began on an earlier day sits at midnight today", () => {
  const ev = mk([{ title: "Overnight", date: "2026-11-03", time: "22:00", endDate: "2026-11-04", endTime: "02:00" }]);
  const today = sum(items(ev)).today;
  assert.equal(today.length, 1);
  const d = S.daySlots(today, { today: TODAY, nowHour: 8, showEarlier: true });
  assert.equal(d.slots.find((s) => s.hour === 0).items[0].title, "Overnight");
});

test("a task you scheduled for a day is never overdue; only a deadline task is, and an older task counts as a deadline only when tied to Strategy", () => {
  const tasks = [
    { id: "p1", date: "2026-11-02", text: "Planned in the Day Planner", kind: "scheduled" },
    { id: "p2", date: "2026-11-03", text: "Planned, with a time", time: "09:00", kind: "scheduled" },
    { id: "d1", date: "2026-11-02", text: "Send the invoice", kind: "deadline" },
    { id: "o1", date: "2026-11-02", text: "Saved before kinds existed" },
    { id: "o2", date: "2026-11-02", text: "Older, tied to a Strategy item" },
    { id: "d2", date: "2026-11-02", text: "Deadline, done", kind: "deadline", completed: true }
  ];
  const linked = (id) => id === "o2";
  const it = C.taskItems(tasks, "2026-06-01", "2026-12-31", { linked });
  assert.deepEqual(it.map((i) => [i.id, i.scheduled]), [["p1", true], ["p2", true], ["d1", false], ["o1", true], ["o2", false], ["d2", false]]);
  assert.deepEqual(titles(sum(it).overdue), ["Older, tied to a Strategy item", "Send the invoice"]);
  assert.equal(sum(it).counts.overdue, 2);
  // with no Strategy links known, the older task is a scheduled activity as well
  assert.deepEqual(titles(sum(C.taskItems(tasks, "2026-06-01", "2026-12-31")).overdue), ["Send the invoice"]);
  // a scheduled task stays on its own day, and is still an item there, so the calendar keeps showing it
  assert.deepEqual(it.filter((i) => i.date === "2026-11-02").map((i) => i.id).sort(), ["d1", "d2", "o1", "o2", "p1"]);
  // the item of a deadline task made today at an earlier hour is late as before; a scheduled one is not
  const today = C.taskItems([{ id: "a", date: TODAY, time: "08:00", text: "Deadline earlier", kind: "deadline" }, { id: "b", date: TODAY, time: "08:00", text: "Scheduled earlier", kind: "scheduled" }], TODAY, TODAY);
  assert.deepEqual(titles(sum(today).overdue), ["Deadline earlier"]);
  assert.equal(S.isOverdue({ point: true, completed: false, date: "2026-11-01", allDay: true, scheduled: true }, TODAY, NOW), false);
  assert.equal(S.isOverdue({ point: true, completed: false, date: "2026-11-01", allDay: true }, TODAY, NOW), true, "an item that does not say it is scheduled (an event of the Task kind) is judged as before");
});

// A habit occurrence the way schedule-service.js draws it (habit-plan-logic.js items()).
const habit = (o) => Object.assign({ key: "habit:h1@" + TODAY, id: "h1", occDate: TODAY, source: "habit", title: "Stretch", kind: "habit", category: "other", priority: "medium", completed: false, point: true,
  allDay: false, date: TODAY, endDate: TODAY, time: "07:00", endTime: "07:30", startMin: 420, endMin: 450, readOnly: false, scheduled: true, conflict: false }, o || {});

test("habits are on today's schedule and in its counts, but are never overdue, the next task, a deadline or a priority", () => {
  const past = habit({ key: "habit:h1@2026-11-01", occDate: "2026-11-01", date: "2026-11-01", endDate: "2026-11-01" });          // a missed day
  const tomorrow = habit({ key: "habit:h1@2026-11-05", occDate: "2026-11-05", date: "2026-11-05", endDate: "2026-11-05" });
  const done = habit({ key: "habit:h2@" + TODAY, id: "h2", title: "Water", completed: true, startMin: 480, time: "08:00" });
  const ranged = habit({ key: "habit:h3@" + TODAY, id: "h3", title: "Run", point: false, startMin: 600, endMin: 660, time: "10:00", endTime: "11:00", duration: 60 });
  const ev = items(mk([{ title: "Team call", time: "11:00", endTime: "12:00" }]));
  const s = sum(ev.concat([habit(), past, tomorrow, done, ranged]));
  assert.deepEqual(titles(s.today).sort(), ["Run", "Stretch", "Team call", "Water"], "today's habits are in today's list");
  assert.deepEqual([s.overdue.length, s.deadlines.length, s.priorities.length, s.nextTask], [0, 0, 0, null], "a missed or future habit is not a task");
  assert.equal(s.nextUp.item.title, "Team call", "next up is an event or block, not a habit");
  assert.deepEqual([s.counts.eventsToday, s.counts.openToday, s.counts.habitsToday, s.counts.habitsDoneToday, s.counts.today], [1, 0, 3, 1, 4]);
  assert.equal(S.isOverdue(past, TODAY, NOW), false);
  assert.equal(S.briefingLine(s, TODAY, C.timeLabel).indexOf("overdue"), -1);
});

test("a skipped habit day is on the schedule but is not counted", () => {
  const s = sum([habit({ skipped: true }), habit({ key: "habit:h2@" + TODAY, id: "h2", title: "Read", startMin: 500, time: "08:20" })]);
  assert.equal(s.counts.habitsToday, 1);
});
