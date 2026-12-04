/* ==========================================================================
   JARVIS — Schedule service: the ONE place "what is on a day" is worked out.

   Before this file the Calendar built its own list of items (events, tasks, time blocks, goal dates and planned habits), Home read a
   second list that left habits out, and the Day planner (Habits > Plan) read only the task list. Three lists, three sets of rules, so
   the same day looked different on each screen, and a habit ticked in one place was not redrawn in another.

   Now all three read from here:

     JarvisSchedule.items(from, to, opts)   every item between two dates: events, tasks, time blocks, goal dates and habit occurrences,
                                            overlaps marked. opts: { keepLinked, habits: false to leave habits out }
     JarvisSchedule.day(date, opts)         one day: its items, the habits that are due but have no time, counts, free time, overlaps
     JarvisSchedule.counts(date)            how many things are on the day and how many are done (habits counted once)
     JarvisSchedule.untimedHabits(date)     the habits due that day with no time ("Habits without a time")
     JarvisSchedule.toggle(item)            tick or untick ANY item (one rule, used by every screen)
     JarvisSchedule.assignHabit(...)        give a habit a time on one day, or on every day it is due
     JarvisSchedule.moveHabit / clearHabit  reschedule one occurrence, or put it back
     JarvisSchedule.onChange(fn)            called once after anything that changes the schedule (tasks, habits, events, blocks, goals)

   Every item has one identifier for one occurrence: habit:<id>@<date>, task:<id>, block:<id>@<date>, <eventId>@<date>. Nothing is copied:
   items are drawn from the records their own screens own (jarvisHabits, jarvisTasks, jarvisPlanBlocks, the calendar's events), so
   ticking a habit writes that habit's day once and every screen reads it back. A habit occurrence is the habit's record for ONE date:
   ticking today's does not tick any other day, and moving one leaves the rest of the habit alone.

   The Calendar registers what only it holds (its events, its time zone, how to tick an event) with register().
   ========================================================================== */

(function () {
  "use strict";

  const C = window.JarvisCalendarLogic;
  const SC = window.JarvisScheduleCore;
  const SL = window.JarvisScheduleLogic;
  const HP = window.JarvisHabitPlan;
  const HS = window.JarvisHabitSchedule;
  if (!C || !SC) return;

  const EVENTS = ["jarvis-calendar-changed", "jarvis-tasks-changed", "jarvis-habits-changed", "jarvis-habits-day-changed", "jarvis-goals-changed"];

  let provider = null, wired = false, planWired = false, timer = null;
  const listeners = [];

  function core() { return window.JarvisCore; }
  function habitsApi() { return window.JarvisHabits && window.JarvisHabits.getTasks ? window.JarvisHabits : null; }
  // What the Calendar owns: { events() -> list, zone() -> IANA zone, today() -> date, toggleEvent(item) -> { ok, ... } }
  function register(p) { provider = p || null; }
  function zone() { return provider && provider.zone ? provider.zone() : C.viewZone(C.settings(null)); }
  function today() { return provider && provider.today ? provider.today() : C.todayIn(Date.now(), zone()); }
  function nowMin() { return C.minutesOf(C.instantToWall(Date.now(), zone()).time); }
  function events() { return provider && provider.events ? provider.events() : []; }
  function habitRecord(id) { const h = habitsApi(); return h && h.getHabits ? h.getHabits().filter(function (x) { return x && x.id === id; })[0] || null : null; }

  /* ---------------- the pieces ---------------- */

  // Time blocks (the plan's jarvisPlanBlocks). A block that holds a task stands in for that task's bare time.
  function planItems(from, to) {
    const P = window.JarvisPlanStore, PW = window.JarvisPlanWeekLogic, h = habitsApi();
    if (!P || !PW || !PW.calendarItems) return [];
    try { P.init(); return PW.calendarItems({ blocks: P.all("blocks"), ingredients: P.all("ingredients"), tasks: h ? h.getTasks() : [], editable: true }, from, to); } catch (e) { return []; }
  }
  // Which older tasks (no saved kind) are tied to a Strategy item and so keep their deadline; see task-kind-logic.js.
  function planLinked() {
    const P = window.JarvisPlanStore, TKm = window.JarvisTaskKind;
    try { if (P && TKm) { P.init(); return TKm.linkedTo(P.all("links")); } } catch (e) { /* Strategy can't be read: older tasks are then scheduled */ }
    return null;
  }
  // Goal deadlines and milestone dates. A milestone that has its own task is left out, because that task is already on the schedule.
  function goalItems(h, from, to) {
    const GLg = window.JarvisGoalsLogic, goals = h && h.getGoals ? h.getGoals() : [];
    const own = GLg && GLg.calendarItems && h ? GLg.calendarItems(goals, h.getTasks(), from, to) : (SL ? SL.goalItems(goals, from, to) : []);
    return own.concat(nodeDeadlines(from, to));
  }
  // Deadlines of quarterly and monthly goals (the plan items), so the Calendar, Planning and Home all see them.
  function nodeDeadlines(from, to) {
    const P = window.JarvisPlanStore, PX = window.JarvisPlannerLogic;
    if (!P || !PX || !PX.nodeDeadlineItems) return [];
    try { P.init(); return PX.nodeDeadlineItems(P.all("nodes"), from, to); } catch (e) { return []; }
  }
  // A Meal Prep session is ONE event; the task that carries its mealPrepId is not drawn as a second copy while that event is live.
  function visibleTasks(h) {
    const live = {};
    events().forEach(function (e) { if (e && !e.deletedAt && e.linked && e.linked.type === "mealprep") live[e.linked.id] = true; });
    return h.getTasks().filter(function (t) { return !(t && t.mealPrepId && live[t.mealPrepId]); });
  }
  // Habits with a time (a usual time, a time given to one day, or both), drawn from the habit records themselves.
  // An archived habit is not on the schedule, nor is a paused day; a skipped day stays (so it can be un-skipped) but takes no time.
  function habitItems(from, to) {
    const h = habitsApi();
    if (!h || !h.getHabits || !HP) return [];
    try {
      const all = h.getHabits(), byId = {};
      all.forEach(function (x) { if (x && x.id) byId[x.id] = x; });
      const live = HS ? all.filter(function (x) { return !HS.isArchived(x); }) : all;
      return HP.items(live, from, to, { today: today() }).filter(function (it) {
        const rec = byId[it.id];
        if (HS && rec) {
          if (HS.isPaused(rec, it.occDate) && !it.completed) return false;
          it.skipped = !it.completed && HS.isSkipped(rec, it.occDate);
        }
        it.habitId = it.id;
        return true;
      });
    } catch (e) { return []; }
  }

  /* ---------------- items ---------------- */

  function sortItems(a, b) { return (a.allDay ? 0 : 1) - (b.allDay ? 0 : 1) || (a.startMin || 0) - (b.startMin || 0) || (a.title < b.title ? -1 : a.title > b.title ? 1 : 0); }

  // Everything from..to (dates in the view zone), one list. opts: { keepLinked, habits: false }.
  function items(from, to, opts) {
    const o = opts || {}, h = habitsApi(), blocks = planItems(from, to), inBlock = {};
    blocks.forEach(function (it) { if (it.taskId) inBlock[it.taskId + "@" + it.date] = true; });
    const tasks = h ? C.taskItems(visibleTasks(h), from, to, { linked: planLinked() }).filter(function (it) { return !inBlock[it.id + "@" + it.date]; }) : [];
    let list = C.expand(events(), from, to, zone()).concat(tasks, goalItems(h, from, to), blocks, o.habits === false ? [] : habitItems(from, to));
    // a task that stands for a habit on its day is the same occurrence as that habit: drawn once (planning-core-logic.js)
    if (window.JarvisPlanningCore && h && !o.keepLinked) { const byId = {}; h.getTasks().forEach(function (t) { if (t && t.habitId) byId[t.id] = t; }); list = window.JarvisPlanningCore.unifyItems(list, byId); }
    return SC.markConflicts(list);
  }

  function dayWindow() {
    const P = window.JarvisCalPlanner;
    try { const w = P && P.dayWindow ? P.dayWindow() : null; if (w && w.end > w.start) return w; } catch (e) { /* the default window is used */ }
    return { start: 360, end: 1320 };
  }

  // The habits due that day with no time, as schedule items (see schedule-core-logic.js).
  function untimedHabits(date) {
    const h = habitsApi();
    if (!h || !h.getTodayDetail) return [];
    const ids = {};
    habitItems(date, date).forEach(function (it) { ids[it.id] = true; });
    try { return SC.untimedHabits(h.getTodayDetail(date), ids, date); } catch (e) { return []; }
  }

  // One day: { date, items (everything that touches it, in time order), allDay, timed, untimed (habits without a time), counts, timeline, freeMin, busyMin }
  function day(date, opts) {
    const o = opts || {};
    const list = items(date, date, { habits: o.habits, keepLinked: o.keepLinked }).filter(function (it) { return SC.inDay(it, date); }).sort(sortItems);
    const un = o.habits === false ? [] : untimedHabits(date);
    const D = window.JarvisDayPlannerLogic;
    let tl = null;
    if (D && D.timeline) {
      try { tl = D.timeline({ date: date, items: list.filter(function (it) { return !it.skipped; }), window: o.window || dayWindow(), nowMin: nowMin(), today: today() }); } catch (e) { tl = null; }
    }
    return {
      date: date, items: list, allDay: list.filter(function (it) { return it.allDay; }), timed: list.filter(function (it) { return SC.isTimed(it); }),
      untimed: un, counts: SC.counts(list, date, un), timeline: tl, freeMin: tl ? tl.freeMin : null, busyMin: tl ? tl.busyMin : null
    };
  }

  function counts(date, opts) {
    const o = opts || {}, list = items(date, date, { habits: o.habits, keepLinked: o.keepLinked });
    return SC.counts(list, date, o.habits === false ? [] : untimedHabits(date));
  }

  /* ---------------- ticking: one rule for every screen ---------------- */

  function flipTask(id) {
    const h = habitsApi(); if (!h) return { ok: false, error: "Tasks aren't available right now." };
    h.commitTasks(h.getTasks().map(function (t) { return t.id === id ? Object.assign({}, t, { completed: !t.completed }) : t; }));
    return { ok: true };
  }
  function flipBlock(it) {
    const P = window.JarvisPlanStore, PW = window.JarvisPlanWeekLogic;
    if (it.taskId) return flipTask(it.taskId);
    if (!P || !PW) return { ok: false, error: "That couldn't be saved." };
    const r = PW.setBlockDone(P.all("blocks"), it.id, it.occDate, !it.completed, {});
    return !r.ok || !P.replace("blocks", r.blocks) ? { ok: false, error: "That couldn't be saved." } : { ok: true };
  }

  // Tick or untick any item. -> { ok, done (the new state), title, error }. A habit is ticked for ITS day only (its record for that date), so
  // ticking today's does not tick another day. Events are ticked through the Calendar, which owns them.
  function toggle(it) {
    if (!it) return { ok: false, error: "That isn't there any more." };
    const was = !!it.completed;
    let r = { ok: false, error: "That can't be ticked." };
    if (it.source === "task") r = flipTask(it.id);
    else if (it.source === "plan") r = flipBlock(it);
    else if (it.source === "habit") {
      const h = habitsApi();
      if (!h) return { ok: false, error: "Habits aren't available right now." };
      if (it.editable === false) return { ok: false, error: "That day hasn't happened yet." };
      r = it.slot && h.setHabitSlot ? h.setHabitSlot(it.id, it.occDate, it.slot, !was) : h.setHabitDay(it.id, it.occDate, !was);
      if (r && r.ok === false && !r.error) r.error = "That couldn't be saved.";
    } else if (it.source === "goal") {
      const G = window.JarvisGoals;
      if (!G || !it.milestoneId || !G.tickMilestone) return { ok: false, error: "That can't be ticked." };
      const g = G.tickMilestone(it.goalId, it.milestoneId);
      r = g && g.ok ? { ok: true } : { ok: false, error: "That couldn't be saved." };
    } else if (provider && provider.toggleEvent) r = provider.toggleEvent(it) || { ok: false };
    return r && r.ok ? { ok: true, done: !was, title: it.title } : { ok: false, error: (r && r.error) || "That couldn't be saved." };
  }

  /* ---------------- habits: giving an occurrence a time ---------------- */

  function fail(msg) { return { ok: false, error: msg, errors: {} }; }

  // Gives a habit a time on ONE day (scope "day", the default): a habit with a usual time is moved for that day only; a habit with no time is
  // put on that day at that time. Its usual days, its usual time and every other day stay as they were.
  // Scope "all": the habit gets that time on every day it is due (it is then on the planner and Calendar on its days; not for a flexible habit).
  // opts: { scope: "day" | "all", duration }
  function assignHabit(id, date, time, opts) {
    const h = habitsApi(), o = opts || {};
    if (!h || !HP) return fail("Habits aren't available right now.");
    const rec = habitRecord(id);
    if (!rec) return fail("That habit isn't there any more.");
    if (!HP.isTime(time)) return fail("Choose a time.");
    let r;
    if (o.scope === "all") {
      const sch = HS ? HS.scheduleOf(rec) : null;
      if (!sch || sch.mode === "flexible") return fail("This habit has no fixed days. Give it a time on this day only.");
      r = h.planHabit(id, { time: time, times: HP.plan(rec) && HP.plan(rec).times.length > 1 ? HP.plan(rec).times : undefined, days: sch.days, from: HP.plan(rec) && HP.plan(rec).from ? HP.plan(rec).from : date, duration: o.duration });
    } else {
      r = h.assignHabitDay(id, date, time, o.slot);         // a usual day is moved for that day only (the row named by o.slot, for a habit with several times); any other day is put on that day only
      if (r && r.ok && o.duration !== undefined) h.setHabitDuration(id, o.duration);
    }
    return r;
  }
  // Moves one occurrence to another time. The habit's usual time and days are not touched.
  function moveHabit(id, date, time, slot) { return assignHabit(id, date, time, { scope: "day", slot: slot }); }
  // Puts one occurrence back: to the habit's usual time, or, for a habit with no usual time, to "no time" on that day.
  function clearHabit(id, date, slot) { const h = habitsApi(); return h ? h.clearHabitAssignment(id, date, slot) : fail("Habits aren't available right now."); }
  // The habit's plan fields as they are now, and putting them back exactly (for Undo): its time, days, one-day moves and length.
  function snapshotHabit(id) { const rec = habitRecord(id); return rec && HP ? HP.fields(rec) : null; }
  function restoreHabit(id, saved) { const h = habitsApi(); return h && saved ? h.restoreHabitPlan(id, saved) : fail("That can't be undone."); }
  function setHabitDuration(id, minutes) { const h = habitsApi(); return h ? h.setHabitDuration(id, minutes) : fail("Habits aren't available right now."); }
  function skipHabit(id, date, on) { const h = habitsApi(); return h && h.skipHabitDay ? h.skipHabitDay(id, date, on !== false) : fail("Habits aren't available right now."); }

  /* ---------------- being told when anything changes ---------------- */

  function fire() {
    if (timer) return;
    timer = window.setTimeout(function () {
      timer = null;
      listeners.slice().forEach(function (fn) { try { fn(); } catch (e) { /* one view failing must not stop the others */ } });
    }, 0);
  }
  function wire() {
    if (!wired) { wired = true; EVENTS.forEach(function (ev) { document.addEventListener(ev, fire); }); }
    // time blocks live in the plan store, which loads later than this file; hook it as soon as it is there
    const P = window.JarvisPlanStore;
    if (!planWired && P && P.subscribe) { planWired = true; try { P.subscribe(fire); } catch (e) { planWired = false; } }
  }
  // fn() runs once (not once per event) after anything that can change the schedule. Returns a function that stops it.
  function onChange(fn) {
    wire();
    listeners.push(fn);
    return function () { const i = listeners.indexOf(fn); if (i !== -1) listeners.splice(i, 1); };
  }

  window.JarvisSchedule = {
    register: register, items: items, day: day, counts: counts, untimedHabits: untimedHabits, toggle: toggle, sort: sortItems,
    assignHabit: assignHabit, moveHabit: moveHabit, clearHabit: clearHabit, setHabitDuration: setHabitDuration, skipHabit: skipHabit, snapshotHabit: snapshotHabit, restoreHabit: restoreHabit,
    onChange: onChange, zone: zone, today: today, nowMin: nowMin, habitRecord: habitRecord, dayWindow: dayWindow, core: SC
  };
})();
