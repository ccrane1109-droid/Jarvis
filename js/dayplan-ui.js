/* ==========================================================================
   JARVIS — Habits: the Plan tab (a section for each hour of the day).

   The rules are in dayplan-logic.js. This file only draws them and passes taps to them.

   What is on the day comes from the shared schedule (schedule-service.js), the same list the Calendar and Home draw: your tasks,
   your habits with a time (green, in their hour, with how long they take), and your events and time blocks (for context, so you
   don't plan on top of them). Habits with no time are in the section at the top, and can be given a time from there. Overlaps
   and free time are worked out once, in schedule-core-logic.js, so all three screens say the same.

   What you plan here is an ordinary task with a time, the same task the To-Do list shows. The list of
   tasks is not copied: it is read from, and handed back to, habits.js (JarvisHabits.getTasks /
   commitTasks), so ticking in either place ticks both and Discipline and backup see the same thing. A habit is ticked,
   moved or skipped for THIS day only (its record for that date); its usual time and days are not touched.

   One form is open at a time (adding to an hour, editing an item, or giving a not-scheduled task an
   hour). Deleting is not asked about: it happens, and an Undo bar stays for a few seconds.
   ========================================================================== */

(function () {
  "use strict";

  const D = window.JarvisDayPlanLogic;
  const HL = window.JarvisHabitLogic;

  const UNDO_MS = 8000;

  let ui = null;        // the open form: { mode: "add" | "edit" | "schedule", hour, id, text, time, error }
  let undo = null;      // { fn, timer }
  let renderedHour = -1, renderedToday = "";
  let habitsOpen = true;  // the "Habits without a time" section
  let byKey = {};         // key -> schedule item, for what is drawn

  function $(id) { return document.getElementById(id); }
  function core() { return window.JarvisCore; }
  function habits() { return window.JarvisHabits; }
  function esc(s) { return core().escapeHtml(s); }
  function tasks() { return habits().getTasks(); }
  function sch() { return window.JarvisSchedule || null; }
  const HABIT_GREEN = "#33d17a";
  function today() { return core().todayISODate(); }
  function date() { return habits().getSelectedDate() || today(); }
  function panelActive() { const p = $("habits-plan"); return !!(p && p.classList.contains("active") && p.offsetParent !== null); }
  function reducedMotion() { return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); }
  function announce(text) { const el = $("dpLive"); if (el) { el.textContent = ""; window.setTimeout(function () { el.textContent = text; }, 30); } }
  function focusSoon(sel) { window.setTimeout(function () { const el = document.querySelector(sel); if (el) el.focus(); }, 0); }
  function commit(list) { habits().commitTasks(list); }

  /* ---------------- wording ---------------- */

  function dayTitle(d) {
    const t = today();
    if (d === t) return "Today";
    if (d === HL.addDays(t, -1)) return "Yesterday";
    if (d === HL.addDays(t, 1)) return "Tomorrow";
    return HL.parseISO(d).toLocaleDateString("en-US", { weekday: "long" });
  }
  function dayLine(d) {
    const t = today();
    const relative = d === t || d === HL.addDays(t, -1) || d === HL.addDays(t, 1);
    return HL.parseISO(d).toLocaleDateString("en-US", relative ? { weekday: "long", month: "short", day: "numeric" } : { month: "long", day: "numeric", year: "numeric" });
  }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many); }
  // One line for the day, from the same counts Home and the Calendar use: how much is done, the habits, overlaps and free time.
  function summaryText(list, d, day) {
    if (!day) {
      const t = D.summary(list, d);
      if (!t.total) return "Nothing planned for this day yet. Tap Add in any hour to plan it.";
      return (t.planned ? t.plannedDone + " of " + t.planned + " planned done" : "Nothing is on the plan yet") + (t.unscheduled ? " \u00b7 " + t.unscheduled + " not scheduled yet" : "");
    }
    const c = day.counts, un = D.summary(list, d).unscheduled, flexN = day.untimed.filter(function (x) { return x.flexible; }).length, dueN = day.untimed.length - flexN;
    if (!c.total && !un && !flexN) return "Nothing planned for this day yet. Tap Add in any hour to plan it.";
    const parts = [];
    parts.push(c.total ? c.done + " of " + c.total + " done" : "Nothing is on the plan yet");
    if (c.habits.total) parts.push(window.JarvisScheduleCore.habitsLine(c));
    if (dueN) parts.push(plural(dueN, "habit", "habits") + " without a time");
    if (un) parts.push(un + " not scheduled yet");
    if (c.overlaps) parts.push(plural(c.overlaps, "overlap", "overlaps"));
    if (day.freeMin !== null && day.freeMin !== undefined && day.timeline) parts.push(window.JarvisDayPlannerLogic.hm(day.freeMin) + " free");
    return parts.join(" \u00b7 ");
  }

  /* ---------------- drawing ---------------- */

  function formHtml(f) {
    const isEdit = f.mode === "edit", isSchedule = f.mode === "schedule";
    return (
      '<form class="dp-form" data-dp-form novalidate>' +
        (isSchedule ? "" :
          '<div class="dp-field"><label for="dpText">' + (isEdit ? "What" : "What are you planning?") + '</label>' +
          '<input type="text" id="dpText" maxlength="' + D.TEXT_MAX + '" autocomplete="off" value="' + esc(f.text) + '" placeholder="e.g. Run, study, call Sam"></div>') +
        '<div class="dp-field"><label for="dpTime">Starts at</label><input type="time" id="dpTime" value="' + esc(f.time) + '"></div>' +
        '<p class="dp-error" id="dpError" role="alert">' + esc(f.error || "") + '</p>' +
        '<div class="dp-form-actions">' +
          '<button type="submit" class="btn btn-primary">' + (isEdit ? "Save" : isSchedule ? "Put on the plan" : "Add") + '</button>' +
          '<button type="button" class="btn btn-secondary" data-dp="cancel">Cancel</button>' +
        '</div>' +
        (isEdit ? '<div class="dp-form-actions dp-form-more"><button type="button" class="btn btn-secondary" data-dp="unschedule">Take off the plan</button><button type="button" class="btn btn-danger" data-dp="delete">Delete</button></div>' : "") +
      '</form>'
    );
  }

  function checkHtml(t) {
    return '<button type="button" class="dp-check' + (t.completed ? " done" : "") + '" data-dp="tick" data-id="' + esc(t.id) + '" aria-pressed="' + !!t.completed + '" aria-label="' + (t.completed ? "Done: " : "Mark done: ") + esc(t.text) + '">' + (t.completed ? "&#10003;" : "") + '</button>';
  }

  function clashHtml(it) {
    return it && it.conflict && !it.completed && it.conflictWith && it.conflictWith.length ? '<span class="dp-clash">Overlaps ' + esc(it.conflictWith.join(", ")) + '</span>' : "";
  }
  function itemHtml(t, it) {
    if (ui && ui.mode === "edit" && ui.id === t.id) return '<li class="dp-item dp-editing" data-id="' + esc(t.id) + '">' + formHtml(ui) + '</li>';
    const label = D.timeLabel(t.time);
    return (
      '<li class="dp-item' + (t.completed ? " is-done" : "") + (it && it.conflict && !t.completed ? " is-clash" : "") + '" data-id="' + esc(t.id) + '">' +
        checkHtml(t) +
        '<button type="button" class="dp-text" data-dp="edit" data-id="' + esc(t.id) + '" aria-label="' + esc(label + " " + t.text + (it && it.conflict && !t.completed ? " Overlaps " + it.conflictWith.join(", ") : "") + ", edit") + '">' +
          '<span class="dp-time">' + esc(label) + '</span> <span class="dp-what">' + esc(t.text) + ' ' + clashHtml(it) + '</span>' +
        '</button>' +
      '</li>'
    );
  }

  // How long, for wording: "7:00 AM to 7:45 AM · 45 min" or just "7:00 AM".
  function whenText(it) { return D.timeLabel(it.time) + (it.duration || (it.source !== "habit" && !it.point && it.endTime) ? " to " + D.timeLabel(it.endTime) : ""); }

  // A habit with a time: green, its own occurrence for this day. The tick, move, skip and edit are for this day only.
  function habitHtml(it) {
    const label = whenText(it), key = esc(it.key);
    const tick = it.editable === false
      ? '<button type="button" class="dp-check" disabled aria-label="' + esc(it.title) + ' can be ticked on its day"></button>'
      : '<button type="button" class="dp-check' + (it.completed ? " done" : "") + '" data-dp="htick" data-key="' + key + '" aria-pressed="' + !!it.completed + '" aria-label="' + (it.completed ? "Done: " : "Mark done: ") + esc(it.title) + '">' + (it.completed ? "&#10003;" : "") + '</button>';
    const notes = [];
    notes.push("Habit" + (it.target > 1 ? " \u00b7 " + it.count + " of " + it.target : "") + (it.duration ? " \u00b7 " + it.duration + " min" : "") + (it.moved ? " \u00b7 moved for this day" : "") + (it.assigned ? " \u00b7 only this day" : "") + (it.skipped ? " \u00b7 skipped" : ""));
    return '<li class="dp-item is-habit' + (it.completed ? " is-done" : "") + (it.skipped ? " is-skipped" : "") + (it.conflict && !it.completed ? " is-clash" : "") + '" data-key="' + key + '" style="--cc:' + HABIT_GREEN + '">' + tick +
      '<button type="button" class="dp-text" data-dp="hmenu" data-key="' + key + '" aria-haspopup="dialog" aria-label="' + esc(D.timeLabel(it.time) + " " + it.title + " " + notes.join("") + (it.conflict && !it.completed ? " Overlaps " + it.conflictWith.join(", ") : "") + ", options") + '">' +
        '<span class="dp-time">' + esc(D.timeLabel(it.time)) + '</span> <span class="dp-what">' + esc(it.title) + ' <span class="dp-sub">' + esc(notes.join("")) + '</span> ' + clashHtml(it) + '</span>' +
      '</button></li>';
  }

  // Events and time blocks: here so you can see them and not plan on top of them. Ticking a time block that holds a task ticks that task.
  function ctxHtml(it) {
    const label = whenText(it), kind = it.source === "plan" ? "Time block" : "Event", key = esc(it.key);
    const tickable = it.source === "plan" || (it.source === "event" && it.point && !it.readOnly);
    const tick = tickable ? '<button type="button" class="dp-check' + (it.completed ? " done" : "") + '" data-dp="ctick" data-key="' + key + '" aria-pressed="' + !!it.completed + '" aria-label="' + (it.completed ? "Done: " : "Mark done: ") + esc(it.title) + '">' + (it.completed ? "&#10003;" : "") + '</button>' : '<span class="dp-check-gap" aria-hidden="true"></span>';
    return '<li class="dp-item is-ctx' + (it.completed ? " is-done" : "") + (it.conflict && !it.completed ? " is-clash" : "") + '" data-key="' + key + '">' + tick +
      '<button type="button" class="dp-text" data-dp="copen" data-key="' + key + '" aria-label="' + esc(D.timeLabel(it.time) + " " + it.title + " " + kind + (it.endTime && !it.point ? " \u00b7 until " + D.timeLabel(it.endTime) : "") + (it.conflict && !it.completed ? " Overlaps " + it.conflictWith.join(", ") : "") + ", open") + '">' +
        '<span class="dp-time">' + esc(D.timeLabel(it.time)) + '</span> <span class="dp-what">' + esc(it.title) + ' <span class="dp-sub">' + esc(kind + (it.endTime && !it.point ? " \u00b7 until " + D.timeLabel(it.endTime) : "")) + '</span> ' + clashHtml(it) + '</span>' +
      '</button></li>';
  }

  function entryHtml(it) {
    if (it.source === "habit") return habitHtml(it);
    if (it.source === "task") return itemHtml({ id: it.id, text: it.title, time: it.time, completed: it.completed }, it);
    return ctxHtml(it);
  }

  function hourHtml(slot, nowHour) {
    const adding = ui && ui.mode === "add" && ui.hour === slot.hour;
    const editing = !!ui && ui.mode === "edit" && slot.entries.some(function (t) { return t.source === "task" && t.id === ui.id; });
    const isNow = slot.hour === nowHour;
    return (
      '<section class="dp-hour' + (isNow ? " is-now" : "") + (adding || editing ? " has-form" : "") + '" id="dpHour' + slot.hour + '" aria-labelledby="dpH' + slot.hour + '" data-hour="' + slot.hour + '">' +
        '<h3 class="dp-hour-label" id="dpH' + slot.hour + '">' + esc(slot.label) + (isNow ? '<span class="dp-now">Now</span>' : "") + '</h3>' +
        '<div class="dp-hour-body">' +
          (slot.entries.length ? '<ul class="dp-items">' + slot.entries.map(entryHtml).join("") + '</ul>' : "") +
          (adding ? formHtml(ui) : '<button type="button" class="dp-add" data-dp="add" data-hour="' + slot.hour + '" aria-label="Add something at ' + esc(slot.label) + '">+ Add</button>') +
        '</div>' +
      '</section>'
    );
  }

  // The hours, midnight first: every timed thing on the day in the hour it starts (one that began on an earlier day sits at midnight).
  function buildSlots(day, d) {
    const out = [];
    for (let h = 0; h < 24; h++) out.push({ hour: h, label: D.hourLabel(h), entries: [] });
    byKey = {};
    (day ? day.items : []).forEach(function (it) {
      if (it.source === "goal" || it.allDay || typeof it.startMin !== "number") return;
      byKey[it.key] = it;
      out[it.date < d ? 0 : Math.min(23, Math.floor(it.startMin / 60))].entries.push(it);
    });
    out.forEach(function (sl) { sl.entries.sort(function (a, b) { return a.startMin - b.startMin || (a.title < b.title ? -1 : 1); }); });
    return out;
  }

  // Habits due today with no time, and the ones done some days a week with no day fixed. Giving one a time moves it into its hour.
  function habitsCardHtml(day) {
    const list = day ? day.untimed : [];
    return list.map(function (x) {
      byKey[x.key] = x;
      const sub = x.flexible ? (x.week ? x.week.done + " of " + x.week.target + " this week \u00b7 any day" : "Any day this week") : (x.target > 1 ? x.count + " of " + x.target : "Due this day");
      const tick = x.editable && !x.skipped
        ? '<button type="button" class="dp-check' + (x.completed ? " done" : "") + '" data-dp="htick" data-key="' + esc(x.key) + '" aria-pressed="' + !!x.completed + '" aria-label="' + (x.completed ? "Done: " : "Mark done: ") + esc(x.title) + '">' + (x.completed ? "&#10003;" : "") + '</button>'
        : '<button type="button" class="dp-check" disabled aria-label="' + esc(x.title) + (x.skipped ? " is skipped" : " can be ticked on its day") + '"></button>';
      return '<div class="dp-pool-item dp-habit-row is-habit' + (x.completed ? " is-done" : "") + (x.skipped ? " is-skipped" : "") + '" data-key="' + esc(x.key) + '" style="--cc:' + HABIT_GREEN + '">' +
        '<div class="dp-pool-row">' + tick +
          '<span class="dp-what">' + esc(x.title) + '<span class="dp-sub">' + esc("Habit \u00b7 " + sub + (x.duration ? " \u00b7 " + x.duration + " min" : "") + (x.skipped ? " \u00b7 skipped" : "")) + '</span></span>' +
          (x.skipped ? "" : '<button type="button" class="btn btn-secondary dp-pick" data-dp="hassign" data-key="' + esc(x.key) + '" aria-label="Add to a time, ' + esc(x.title) + '">Add to a time</button>') +
        '</div></div>';
    }).join("");
  }

  function poolHtml(list) {
    return list.map(function (t) {
      const picking = ui && ui.mode === "schedule" && ui.id === t.id;
      return (
        '<div class="dp-pool-item' + (t.completed ? " is-done" : "") + '" data-id="' + esc(t.id) + '">' +
          '<div class="dp-pool-row">' +
            checkHtml(t) +
            '<span class="dp-what">' + esc(t.text) + '</span>' +
            (picking ? "" : '<button type="button" class="btn btn-secondary dp-pick" data-dp="schedule" data-id="' + esc(t.id) + '" aria-label="Pick an hour for ' + esc(t.text) + '">Pick an hour</button>') +
          '</div>' +
          (picking ? formHtml(ui) : "") +
        '</div>'
      );
    }).join("");
  }

  // Keeps what was typed when something else makes the page draw again.
  function syncForm() {
    if (!ui) return;
    const text = $("dpText"), time = $("dpTime");
    if (text) ui.text = text.value;
    if (time) ui.time = time.value;
  }

  function render() {
    const root = $("habits-plan");
    if (!root || !habits() || !habits().getTasks) return;
    syncForm();
    const list = tasks(), d = date(), t = today(), isToday = d === t;
    const nowHour = isToday ? D.currentHour(Date.now()) : -1;
    renderedHour = nowHour; renderedToday = t;

    $("dpTitle").textContent = dayTitle(d);
    $("dpDate").textContent = dayLine(d);
    const S = sch(), day = S ? S.day(d) : null;
    $("dpSummary").textContent = summaryText(list, d, day);
    const jump = $("dpToday");
    jump.classList.remove("hidden");
    jump.textContent = isToday ? "Go to now" : "Jump to today";

    const hc = $("dpHabitsCard");
    if (hc) {
      const n = day ? day.untimed.length : 0;
      hc.classList.toggle("hidden", !n);
      $("dpHabitsTitle").textContent = "Habits without a time (" + n + ")";
      const tg = $("dpHabitsToggle"); tg.setAttribute("aria-expanded", String(habitsOpen));
      $("dpHabits").classList.toggle("hidden", !habitsOpen);
    }
    const slots = buildSlots(day, d);
    if ($("dpHabitsRows")) $("dpHabitsRows").innerHTML = habitsCardHtml(day);
    const pool = D.unscheduled(list, d);
    $("dpPoolCard").classList.toggle("hidden", !pool.length);
    $("dpPool").innerHTML = poolHtml(pool);

    // all-day events; a task with no time is in "Not scheduled yet", not here as well
    const allDay = day ? day.allDay.filter(function (x) { return x.source !== "goal" && x.source !== "task"; }) : [];
    $("dpHours").innerHTML = (allDay.length ? '<p class="dp-allday"><span class="dp-allday-l">All day</span> ' + esc(allDay.map(function (x) { return x.title; }).join(" \u00b7 ")) + '</p>' : "") + slots.map(function (sl) { return hourHtml(sl, nowHour); }).join("");
  }

  function scrollToHour(h, smooth) {
    const el = $("dpHour" + h);
    if (el && el.scrollIntoView) el.scrollIntoView({ block: "center", behavior: smooth && !reducedMotion() ? "smooth" : "auto" });
  }

  /* ---------------- the undo bar ---------------- */

  function hideUndo() {
    const bar = $("dpUndo");
    if (undo && undo.timer) window.clearTimeout(undo.timer);
    undo = null;
    if (bar) { bar.classList.add("hidden"); bar.innerHTML = ""; }
  }
  function showUndo(label, fn) {
    hideUndo();
    const bar = $("dpUndo");
    bar.innerHTML = '<span class="dp-undo-text">' + esc(label) + '</span><button type="button" class="btn btn-secondary" data-dp="undo">Undo</button>';
    bar.classList.remove("hidden");
    undo = { fn: fn, timer: window.setTimeout(hideUndo, UNDO_MS) };
    announce(label + " Undo is available for a few seconds.");
  }

  /* ---------------- changes ---------------- */

  function openerSelector(f) {
    if (!f) return null;
    if (f.mode === "add") return '.dp-add[data-hour="' + f.hour + '"]';
    if (f.mode === "edit") return '.dp-text[data-id="' + f.id + '"]';
    return '.dp-pick[data-id="' + f.id + '"]';
  }

  function openForm(f, focus) {
    syncForm();
    ui = f;
    render();
    focusSoon(focus);
    window.setTimeout(function () { const form = document.querySelector("#habits-plan [data-dp-form]"); if (form && form.scrollIntoView) form.scrollIntoView({ block: "nearest" }); }, 60);
  }

  function closeForm(focusOpener) {
    const sel = openerSelector(ui);
    ui = null;
    render();
    if (focusOpener && sel) focusSoon(sel);
  }

  function nextFreeHour() {
    return date() === today() ? Math.min(23, D.currentHour(Date.now()) + 1) : 9;
  }

  function tick(id) {
    const r = D.toggle(tasks(), id);
    if (!r.ok) { core().showToast(r.error); render(); return; }
    commit(r.tasks);
    render();
    focusSoon('.dp-check[data-id="' + id + '"]');
    announce((r.task.completed ? "Done: " : "Not done: ") + r.task.text + ".");
  }

  function startAdd(hour) { openForm({ mode: "add", hour: hour, text: "", time: D.timeString(hour, 0), error: "" }, "#dpText"); }
  function startEdit(id) {
    const t = tasks().filter(function (x) { return x.id === id; })[0];
    if (!t) { render(); return; }
    openForm({ mode: "edit", id: id, text: t.text, time: t.time, error: "" }, "#dpText");
  }
  function startSchedule(id) { openForm({ mode: "schedule", id: id, time: D.timeString(nextFreeHour(), 0), error: "" }, "#dpTime"); }

  function submit() {
    if (!ui) return;
    const textEl = $("dpText"), timeEl = $("dpTime");
    const text = textEl ? textEl.value : "";
    const time = D.parseTime(timeEl ? timeEl.value : "");
    const f = ui;
    f.text = text; f.time = timeEl ? timeEl.value : "";
    if (!time) { f.error = "Pick the time it starts."; render(); focusSoon("#dpTime"); announce(f.error); return; }

    let res;
    if (f.mode === "add") res = D.add(tasks(), { date: date(), text: text, hour: time.hour, minute: time.minute }, { makeId: function () { return core().uid("task"); }, now: Date.now() });
    else if (f.mode === "edit") res = D.edit(tasks(), f.id, { text: text, hour: time.hour, minute: time.minute });
    else res = D.schedule(tasks(), f.id, time.hour, time.minute);

    if (!res.ok) {
      f.error = res.error; render();
      focusSoon(/Write|Keep/.test(res.error) ? "#dpText" : "#dpTime");
      announce(res.error);
      return;
    }
    commit(res.tasks);
    const saved = res.task;
    ui = null;
    render();
    focusSoon('.dp-text[data-id="' + saved.id + '"]');
    announce((f.mode === "add" ? "Planned " : "Saved ") + saved.text + " at " + D.timeLabel(saved.time) + ".");
  }

  function unschedule() {
    if (!ui || ui.mode !== "edit") return;
    const id = ui.id;
    const cur = tasks().filter(function (x) { return x.id === id; })[0];
    if (!cur) { closeForm(false); return; }
    const was = D.parseTime(cur.time);
    const r = D.unschedule(tasks(), id);
    if (!r.ok) { core().showToast(r.error); closeForm(false); return; }
    commit(r.tasks);
    ui = null;
    render();
    focusSoon('.dp-pick[data-id="' + id + '"]');
    showUndo("Taken off the plan.", function () {
      const back = was ? D.schedule(tasks(), id, was.hour, was.minute) : { ok: false };
      if (back.ok) { commit(back.tasks); render(); focusSoon('.dp-text[data-id="' + id + '"]'); }
    });
  }

  function del() {
    if (!ui || ui.mode !== "edit") return;
    const id = ui.id;
    const r = D.remove(tasks(), id);
    if (!r.ok) { core().showToast(r.error); closeForm(false); return; }
    const removed = r.removed, index = r.index;
    const hour = D.parseTime(removed.time) ? D.parseTime(removed.time).hour : null;
    commit(r.tasks);
    ui = null;
    render();
    if (hour !== null) focusSoon('.dp-add[data-hour="' + hour + '"]');
    showUndo("Deleted “" + removed.text + "”.", function () {
      commit(D.restore(tasks(), removed, index));
      render();
      focusSoon('.dp-text[data-id="' + removed.id + '"]');
    });
  }

  /* ---------------- habits and other things on the day ---------------- */

  function dayWord(d) { return HL.parseISO(d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }); }
  function keySel(prefix, key) { return prefix + '[data-key="' + key.replace(/"/g, "") + '"]'; }

  // Tick a habit, a time block or a point event for this day (one rule, JarvisSchedule.toggle). A habit is ticked for ITS day only.
  function tickKey(key, sel) {
    const it = byKey[key], S = sch();
    if (!it || !S) { render(); return; }
    const was = !!it.completed, r = S.toggle(it);
    if (!r.ok) { core().showToast(r.error); render(); return; }
    render();
    focusSoon(keySel(sel, key));
    announce((was ? "Not done: " : "Done: ") + it.title + ".");
  }

  function afterHabitChange(message, saved, it) {
    render();
    focusSoon(keySel('.dp-text', it.key));
    if (saved) showUndo(message, function () { const r = sch().restoreHabit(it.id, saved); if (!r.ok) core().showToast(r.error); render(); });
    else announce(message);
  }

  // Give a habit with no time a time, on this day only or every day it is due (from the shared sheet).
  function assignHabit(key, opener) {
    const it = byKey[key], U = window.JarvisScheduleUI, S = sch();
    if (!it || !U || !S) return;
    const saved = S.snapshotHabit(it.id), rec = S.habitRecord(it.id);
    U.openAssign({ id: it.id, title: it.title, date: it.occDate, duration: it.duration || (rec && window.JarvisHabitPlan ? window.JarvisHabitPlan.durationOf(rec) : 0), flexible: !!it.flexible, mode: "assign", opener: opener,
      onDone: function (m) { render(); const row = document.querySelector('#dpHours .dp-text[data-key^="habit:' + it.id + '@"]'); if (row) row.focus(); showUndo(m, function () { const r = S.restoreHabit(it.id, saved); if (!r.ok) core().showToast(r.error); render(); }); } });
  }

  // What can be done to one occurrence of a habit: move it, skip it, put it back, edit the habit. Only this day is touched.
  function habitMenu(key, opener) {
    const it = byKey[key], S = sch();
    if (!it || !S) return;
    const rows = [{ key: "move", label: "Move to another time", sub: "Only " + dayWord(it.occDate) + ". Its usual time and days stay" }];
    if (it.moved) rows.push({ key: "usual", label: "Back to its usual time", sub: "Takes the move off this day" });
    if (it.assigned) rows.push({ key: "off", label: "Take it off this day", sub: "It was only put on this day" });
    rows.push({ key: "skip", label: it.skipped ? "Don\u2019t skip this day" : "Skip this day", sub: it.skipped ? "Counts as due again" : "Not counted as missed" });
    rows.push({ key: "edit", label: "Edit habit", sub: "Name, days, time and length" });
    rows.push({ key: "calendar", label: "Open in Calendar" });
    window.JarvisMenu.open({
      title: it.title, opener: opener, rows: rows,
      onPick: function (k) {
        const saved = S.snapshotHabit(it.id);
        if (k === "move") {
          const U = window.JarvisScheduleUI;
          if (U) U.openAssign({ id: it.id, title: it.title, date: it.occDate, time: it.time, duration: it.duration || 0, mode: "move", moved: it.moved, assigned: it.assigned, opener: opener,
            onDone: function (m) { afterHabitChange(m, saved, it); } });
        } else if (k === "usual" || k === "off") {
          const r = S.clearHabit(it.id, it.occDate);
          if (!r.ok) { core().showToast(r.error); render(); return; }
          afterHabitChange(k === "usual" ? "Back to its usual time." : "Taken off " + dayWord(it.occDate) + ".", saved, it);
        } else if (k === "skip") {
          const r = S.skipHabit(it.id, it.occDate, !it.skipped);
          if (!r.ok) { core().showToast(r.error); render(); return; }
          render(); focusSoon(keySel('.dp-text', it.key)); announce(it.skipped ? it.title + " is due again." : it.title + " skipped for " + dayWord(it.occDate) + ".");
        } else if (k === "edit") {
          if (habits().editHabit) habits().editHabit(it.id);
        } else if (k === "calendar") {
          const b = $("navBtnCalendar"); if (b) b.click(); if (window.JarvisCalendar && window.JarvisCalendar.goTo) window.JarvisCalendar.goTo(it.occDate, "day");
        }
      }
    });
  }

  function openContext(key) {
    const it = byKey[key], c = window.JarvisCalendar;
    if (!it || !c) return;
    if (it.source === "event" && c.openEvent) c.openEvent(it.id, it.occDate); else if (c.openItem) c.openItem(it);
  }

  function step(delta) {
    ui = null;
    habits().selectDate(HL.addDays(date(), delta));   // fires jarvis-habits-day-changed, which draws this tab again
    if (!panelActive()) render();
    announce(dayTitle(date()) + ", " + dayLine(date()) + ".");
    focusSoon(delta < 0 ? "#dpPrev" : "#dpNext");
  }

  function jump() {
    const t = today();
    if (date() !== t) { ui = null; habits().selectDate(t); if (!panelActive()) render(); }
    scrollToHour(D.currentHour(Date.now()), true);
  }

  /* ---------------- wiring ---------------- */

  function onClick(e) {
    const el = e.target.closest("[data-dp]");
    if (!el) return;
    const act = el.getAttribute("data-dp"), id = el.getAttribute("data-id");
    if (act === "tick") tick(id);
    else if (act === "add") startAdd(Number(el.getAttribute("data-hour")));
    else if (act === "edit") startEdit(id);
    else if (act === "schedule") startSchedule(id);
    else if (act === "cancel") closeForm(true);
    else if (act === "unschedule") unschedule();
    else if (act === "delete") del();
    else if (act === "htick") tickKey(el.getAttribute("data-key"), ".dp-check");
    else if (act === "ctick") tickKey(el.getAttribute("data-key"), ".dp-check");
    else if (act === "hmenu") habitMenu(el.getAttribute("data-key"), el);
    else if (act === "hassign") assignHabit(el.getAttribute("data-key"), el);
    else if (act === "copen") openContext(el.getAttribute("data-key"));
    else if (act === "habits-toggle") { habitsOpen = !habitsOpen; render(); focusSoon("#dpHabitsToggle"); }
    else if (act === "undo") { const u = undo; hideUndo(); if (u) { u.fn(); announce("Undone."); } }
  }

  function onShow() {
    ui = null;
    render();
    const S = sch(), day = S ? S.day(date()) : null, first = day ? day.items.filter(function (x) { return !x.allDay && typeof x.startMin === "number" && x.source !== "goal"; }).sort(function (a, b) { return a.startMin - b.startMin; })[0] : null;
    scrollToHour(date() === today() ? D.currentHour(Date.now()) : first ? Math.floor(first.startMin / 60) : 7, false);
  }

  function init() {
    const root = $("habits-plan");
    if (!root || !habits() || !habits().getTasks) return;
    root.addEventListener("click", onClick);
    root.addEventListener("submit", function (e) { e.preventDefault(); submit(); });
    root.addEventListener("keydown", function (e) { if (e.key === "Escape" && ui) { e.preventDefault(); closeForm(true); } });
    $("dpPrev").addEventListener("click", function () { step(-1); });
    $("dpNext").addEventListener("click", function () { step(1); });
    $("dpToday").addEventListener("click", jump);
    // The Calendar's Day screen is the day planner (the same tasks, plus time blocks and free time); this is the way there.
    const oc = $("dpOpenCal");
    if (oc) oc.addEventListener("click", function () { const d = date(), b = $("navBtnCalendar"); if (b) b.click(); if (window.JarvisCalendar && window.JarvisCalendar.goTo) window.JarvisCalendar.goTo(d, "day"); });
    document.addEventListener("jarvis-habits-day-changed", function () { ui = null; if (panelActive()) render(); });
    // anything that changes the schedule (a tick or move in Calendar or Home, an event or block added, a habit edited) redraws this day
    if (sch()) sch().onChange(function () { if (panelActive()) render(); });
    // The "Now" marker moves on at the top of the hour.
    window.setInterval(function () {
      if (!panelActive() || document.hidden || ui) return;
      if ((date() === today() && D.currentHour(Date.now()) !== renderedHour) || today() !== renderedToday) render();
    }, 30000);
    render();
  }

  window.JarvisDayPlan = { init: init, onShow: onShow };
})();
