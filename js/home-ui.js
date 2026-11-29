/* ==========================================================================
   JARVIS — Home: the Upcoming Schedule card and quick actions.

   Draws what schedule-logic.js works out from the same items the Calendar and the Day planner show: they all come from
   schedule-service.js (events, your tasks, time blocks, goal dates and planned habits), so the three screens can't disagree.
   Habits with a time sit in the hour list with everything else, in order; habits with no time are in their own section.
   Habits are never overdue, never the "next task" and never a deadline. Nothing is saved here: ticking goes through
   JarvisSchedule.toggle, opening goes through the Calendar. The Daily Briefing reads its one-line summary from here too.
   ========================================================================== */

(function () {
  "use strict";

  const C = window.JarvisCalendarLogic;
  const S = window.JarvisScheduleLogic;
  const PREVIEW = 5;
  const COLORS = {};
  (C ? C.CATEGORIES : []).forEach(function (c) { COLORS[c.value] = c.color; });

  let last = { byKey: {}, summary: null }, lastDay = "", showEarlier = false;

  function $(id) { return document.getElementById(id); }
  function core() { return window.JarvisCore; }
  function esc(s) { return core().escapeHtml(s); }
  function cal() { return window.JarvisCalendar && window.JarvisCalendar.itemsBetween ? window.JarvisCalendar : null; }
  function sch() { return window.JarvisSchedule || null; }
  const HABIT_GREEN = "#33d17a";
  function panelActive() { const p = $("panel-home"); return !!(p && p.classList.contains("active") && p.offsetParent !== null); }
  function announce(text) { const el = $("hmLive"); if (el) { el.textContent = ""; window.setTimeout(function () { el.textContent = text; }, 30); } }
  function colorOf(it) { return it.source === "task" ? "#7d8fb3" : it.source === "habit" ? HABIT_GREEN : (it.color || COLORS[it.category] || "#9aa3b8"); }

  function clock() {
    const z = cal().zone(), w = C.instantToWall(Date.now(), z);
    return { zone: z, today: w.date, nowMin: C.minutesOf(w.time), hour: Number(w.time.slice(0, 2)) };
  }
  function compute() {
    const c = clock(), k = cal(), st = k.getSettings(), SC = sch();
    const items = SC.items(C.addDays(c.today, -S.LOOKBACK_DAYS), C.addDays(c.today, 30));
    const untimed = SC.untimedHabits(c.today);
    return { clock: c, untimed: untimed, counts: SC.core.counts(items, c.today, untimed), summary: S.summarize(items, { today: c.today, nowMin: c.nowMin, weekStart: st.weekStart }) };
  }

  /* ---------------- drawing ---------------- */

  function rowHtml(it, opts) {
    const o = opts || {};
    const time = it.allDay ? "All day" : C.timeLabel(it.time);
    const sub = [];
    if (o.when) sub.push(o.when);
    if (o.timeInSub && !it.allDay) sub.push(C.timeLabel(it.time) + (it.point || !it.endTime ? "" : " \u2013 " + C.timeLabel(it.endTime)));
    if (it.source === "task") sub.push("Task");
    else if (it.source === "habit") { sub.push("Habit" + (it.target > 1 ? " \u00b7 " + it.count + " of " + it.target : "") + (it.duration ? " \u00b7 " + it.duration + " min" : "") + (it.moved ? " \u00b7 moved for today" : "") + (it.skipped ? " \u00b7 skipped" : "")); }
    else if (it.source === "goal") sub.push("Goal");
    else if (it.source === "plan") sub.push("Time block" + (it.categoryName ? " \u00b7 " + it.categoryName : ""));
    else { const cat = C.categoryInfo(it.category).label; if (it.kind !== "event" && C.kindInfo(it.kind).label !== cat) sub.push(C.kindInfo(it.kind).label); sub.push(cat); }
    if (it.conflict && !it.completed && it.conflictWith && it.conflictWith.length) sub.push("Overlaps " + it.conflictWith.join(", "));
    const tickable = it.source === "task" || (it.source === "event" && it.point) || (it.source === "habit" && it.editable !== false && !it.skipped);
    const state = o.state === "now" ? '<span class="hm-badge">On now</span>' : "";
    // the button's name starts with exactly what is written on it (time, title, the line under it), so what you hear matches what you see
    const said = [o.hideTime ? "" : time, it.title, sub.join(" \u00b7 "), o.state === "now" ? "On now" : ""].filter(Boolean).join(" ") + (it.completed ? ", done" : "");
    return '<div class="hm-row' + (it.passed ? " is-passed" : "") + (it.source === "habit" ? " is-habit" : "") + (it.conflict && !it.completed ? " is-clash" : "") + '" style="--cc:' + colorOf(it) + '">' +
      '<button type="button" class="hm-open" data-hm="open" data-key="' + esc(it.key) + '" aria-label="' + esc(said) + '">' +
        '<span class="hm-time">' + esc(o.hideTime ? "" : time) + '</span> <span class="hm-bar"></span> ' +
        '<span class="hm-main"><span class="hm-rtitle' + (it.completed ? " is-done" : "") + '">' + esc(it.title) + '</span> <span class="hm-sub">' + esc(sub.join(" · ")) + '</span></span> ' + state +
      '</button>' +
      (tickable ? '<button type="button" class="hm-tick' + (it.completed ? " done" : "") + '" data-hm="tick" data-key="' + esc(it.key) + '" aria-pressed="' + !!it.completed + '" aria-label="' + (it.completed ? "Done: " : "Mark done: ") + esc(it.title) + '">' + (it.completed ? "&#10003;" : "") + '</button>' : "") +
    '</div>';
  }

  function section(title, count, bodyHtml, extra) {
    return '<section class="hm-sec' + (extra ? " " + extra : "") + '"><h3 class="hm-sec-title">' + esc(title) + (count !== null ? ' <span class="hm-sec-n">' + count + '</span>' : "") + '</h3>' + bodyHtml + '</section>';
  }
  function more(list, shown, label) {
    return list.length > shown ? '<button type="button" class="hm-more" data-hm="calendar">' + esc("+" + (list.length - shown) + " more in " + label) + '</button>' : "";
  }

  // Today, hour by hour. Tap an hour to add something there (it opens the calendar's popup on that hour).
  function dayHtml(r) {
    const s = r.summary, c = r.clock;
    const d = S.daySlots(s.today, { today: c.today, nowHour: c.hour, showEarlier: showEarlier });
    const nowKey = s.nextUp && s.nextUp.state === "now" ? s.nextUp.item.key : "";
    let html = "";
    if (!s.today.length) html += '<p class="hm-hint">Nothing scheduled yet. Tap an hour to add something.</p>';
    if (d.allDay.length) html += '<div class="hm-hour hm-allday"><div class="hm-hl">All day</div><div class="hm-hbody">' + d.allDay.map(function (it) { return rowHtml(it, { hideTime: true }); }).join("") + '</div></div>';
    if (d.earlier) html += '<button type="button" class="hm-earlier" data-hm="earlier" aria-expanded="false">Earlier today (' + d.earlier.hours + ' hours' + (d.earlier.items ? ", " + d.earlier.items + (d.earlier.items === 1 ? " item" : " items") : "") + ')</button>';
    else if (d.canCollapse) html += '<button type="button" class="hm-earlier" data-hm="earlier" aria-expanded="true">Hide earlier hours</button>';
    d.slots.forEach(function (sl) {
      const label = C.hourLabel(sl.hour);
      html += '<div class="hm-hour' + (sl.isNow ? " is-now" : "") + (sl.items.length ? "" : " is-free") + '"' + (sl.isNow ? ' aria-current="time"' : "") + '>' +
        '<div class="hm-hl">' + esc(label) + (sl.isNow ? '<span class="hm-nowtag">Now</span>' : "") + '</div>' +
        '<div class="hm-hbody">' + (sl.items.length
          ? sl.items.map(function (it) { return rowHtml(it, { hideTime: true, timeInSub: true, state: it.key === nowKey ? "now" : "" }); }).join("")
          : '<button type="button" class="hm-slot" data-hm="add-hour" data-hour="' + sl.hour + '" aria-label="Add something at ' + esc(label) + '">+ Add</button>') + '</div>' +
        (sl.items.length ? '<button type="button" class="hm-plus" data-hm="add-hour" data-hour="' + sl.hour + '" aria-label="Add something at ' + esc(label) + '">+</button>' : "") +
      '</div>';
    });
    return html;
  }

  // Habits that are due today but have no time. They are not in the hour list above, so none is drawn twice; a habit that gets a time moves up into its hour.
  function habitsHtml(r) {
    const list = r.untimed || [];
    if (!list.length) return "";
    const due = list.filter(function (x) { return !x.flexible; }), flex = list.filter(function (x) { return x.flexible; });
    const doneN = due.filter(function (x) { return x.completed; }).length;
    const row = function (x) {
      const sub = x.flexible ? (x.week ? x.week.done + " of " + x.week.target + " this week" : "Any day this week") : (x.target > 1 ? x.count + " of " + x.target + " today" : "Due today");
      const tick = x.editable && !x.skipped
        ? '<button type="button" class="hm-tick' + (x.completed ? " done" : "") + '" data-hm="tick" data-key="' + esc(x.key) + '" aria-pressed="' + !!x.completed + '" aria-label="' + (x.completed ? "Done: " : "Mark done: ") + esc(x.title) + '">' + (x.completed ? "&#10003;" : "") + '</button>' : "";
      const line = "Habit \u00b7 " + sub + (x.skipped ? " \u00b7 skipped" : "");
      return '<div class="hm-row is-habit' + (x.skipped ? " is-passed" : "") + '" style="--cc:' + HABIT_GREEN + '">' +
        '<button type="button" class="hm-open" data-hm="open" data-key="' + esc(x.key) + '" aria-label="' + esc(x.title + " " + line + (x.completed ? ", done" : "")) + '">' +
          '<span class="hm-time"></span> <span class="hm-bar"></span> <span class="hm-main"><span class="hm-rtitle' + (x.completed ? " is-done" : "") + '">' + esc(x.title) + '</span> <span class="hm-sub">' + esc(line) + '</span></span></button>' +
        tick +
        (x.skipped ? "" : '<button type="button" class="hm-addtime" data-hm="habit-time" data-key="' + esc(x.key) + '" aria-label="Add to a time, ' + esc(x.title) + '">Add to a time</button>') +
      '</div>';
    };
    return section("Habits without a time", due.length ? doneN + "/" + due.length : null, list.map(row).join(""), "hm-habits");
  }

  function scheduleHtml(r) {
    const s = r.summary, today = r.clock.today, all = s.counts.today + (r.untimed ? r.untimed.length : 0) + s.counts.overdue + s.deadlines.length + s.priorities.length + (s.nextTask ? 1 : 0);
    let html = "";

    // today, hour by hour
    html += section("Today", s.today.length ? s.today.length : null, dayHtml(r), "hm-dayplan");

    // habits that are due today but have no time (a habit with a time is already in the hour list above)
    html += habitsHtml(r);

    // next task
    if (s.nextTask) html += section("Next task", null, rowHtml(s.nextTask, { when: S.whenLabel(s.nextTask.date, today), hideTime: s.nextTask.allDay }), "hm-next");
    else html += section("Next task", null, '<p class="hm-empty">No upcoming tasks. Add a task with a date and it will show here.</p>');

    // overdue
    if (s.overdue.length) html += section("Overdue", s.overdue.length, s.overdue.slice(0, PREVIEW).map(function (it) { return rowHtml(it, { when: S.whenLabel(it.date, today), hideTime: it.allDay }); }).join("") + more(s.overdue, PREVIEW, "Calendar"), "hm-late");

    // deadlines
    html += section("Upcoming deadlines", s.deadlines.length || null, s.deadlines.length
      ? s.deadlines.slice(0, PREVIEW).map(function (it) { return rowHtml(it, { when: S.whenLabel(it.date, today), hideTime: it.allDay }); }).join("") + more(s.deadlines, PREVIEW, "Calendar")
      : '<p class="hm-empty">No deadlines in the next ' + S.DEADLINE_DAYS + ' days.</p>');

    // weekly priorities
    html += section("Priorities this week", s.priorities.length || null, s.priorities.length
      ? s.priorities.slice(0, PREVIEW).map(function (it) { return rowHtml(it, { when: S.whenLabel(it.date, today), hideTime: it.allDay }); }).join("") + more(s.priorities, PREVIEW, "Calendar")
      : '<p class="hm-empty">Nothing marked high priority for the rest of this week.</p>');

    if (!all) html = '<p class="hm-empty hm-empty-all">Your schedule is empty. Tap an hour below to add something, or give a task a date, and it will show here.</p>' + html;
    return html;
  }

  function glanceHtml() {
    const h = window.JarvisHabits && window.JarvisHabits.getSummary ? window.JarvisHabits.getSummary() : null;
    const tasks = window.JarvisHabits && window.JarvisHabits.getTasks ? window.JarvisHabits.getTasks() : [];
    const today = clock().today, mine = tasks.filter(function (t) { return t && t.date === today; }), done = mine.filter(function (t) { return t.completed; }).length;
    const box = function (value, label) { return '<div class="stat-box"><span class="stat-value">' + esc(value) + '</span><span class="stat-label">' + esc(label) + '</span></div>'; };
    return box(done + " / " + mine.length, "Tasks done today") + box(h ? h.doneToday + " / " + h.total : "0 / 0", "Habits done today");
  }

  function greeting(hour) { return hour < 5 ? "Up late" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"; }

  function render() {
    if (!$("panel-home") || !cal()) return;
    const r = compute();
    last = { summary: r.summary, byKey: {} };
    const note = function (it) { last.byKey[it.key] = it; };
    (r.untimed || []).forEach(note);
    r.summary.today.forEach(note); r.summary.overdue.forEach(note); r.summary.deadlines.forEach(note); r.summary.priorities.forEach(note); if (r.summary.nextTask) note(r.summary.nextTask);
    $("hmGreeting").textContent = greeting(r.clock.hour);
    $("hmDate").textContent = C.fmtDate(r.clock.today, { weekday: "long", month: "long", day: "numeric" });
    const n = r.summary.counts, parts = [], hl = sch().core.habitsLine(r.counts);
    parts.push(r.counts.total + " today");
    if (hl) parts.push(hl);
    if (n.overdue) parts.push(n.overdue + " overdue");
    $("hmCounts").textContent = parts.join(" · ");
    $("hmCounts").classList.toggle("is-late", n.overdue > 0);
    $("hmScheduleBody").innerHTML = scheduleHtml(r);
    $("hmGlance").innerHTML = glanceHtml();
    lastDay = r.clock.today;
  }

  /* ---------------- taps ---------------- */

  function openCalendar(view) {
    const b = $("navBtnCalendar"); if (b) b.click();
    const k = cal(); if (k && view) k.goTo(clock().today, view);
  }
  function onClick(e) {
    const el = e.target.closest("[data-hm]");
    if (!el) return;
    const act = el.getAttribute("data-hm"), it = last.byKey[el.getAttribute("data-key")];
    if (act === "add-hour") { cal().openNew({ date: clock().today, time: C.timeOf(Number(el.getAttribute("data-hour")) * 60) }); return; }
    if (act === "earlier") { showEarlier = !showEarlier; render(); const again = document.querySelector('#hmScheduleBody [data-hm="earlier"]'); if (again) again.focus(); return; }
    if (act === "calendar") { openCalendar("agenda"); return; }
    if (!it) return;
    if (act === "habit-time") {
      const U = window.JarvisScheduleUI, rec = sch().habitRecord(it.id);
      if (U) U.openAssign({ id: it.id, title: it.title, date: it.occDate, duration: it.duration || (window.JarvisHabitPlan && rec ? window.JarvisHabitPlan.durationOf(rec) : 0), flexible: !!it.flexible, mode: "assign", opener: el, onDone: function (m) { render(); announce(m); } });
      return;
    }
    if (act === "tick") {
      const key = it.key, r = sch().toggle(it);
      if (!r.ok) { core().showToast(r.error); render(); return; }
      render(); announce((it.completed ? "Not done: " : "Done: ") + it.title + ".");
      const again = document.querySelector('#hmScheduleBody [data-hm="tick"][data-key="' + key + '"]'); if (again) again.focus();
      return;
    }
    if (act === "open") {
      if (it.untimed) { const H = window.JarvisHabits, nb = $("navBtnHabits"); if (nb) nb.click(); if (H && H.editHabit) H.editHabit(it.id); return; }     // a habit with no time yet opens in the Habits editor
      if (it.source === "event") cal().openEvent(it.id, it.occDate); else cal().openItem(it);
    }
  }

  // One line for the Daily Briefing.
  function briefingLine() {
    if (!cal() || !S) return "";
    const r = compute();
    return S.briefingLine(r.summary, r.clock.today, C.timeLabel);
  }

  function onShow() { render(); }
  function init() {
    if (!$("panel-home") || !C || !S) return;
    $("hmScheduleBody").addEventListener("click", onClick);
    // One subscription for everything that can change the schedule: tasks, habits (a tick on the Habits screen too), events, time blocks, goals.
    sch().onChange(function () { if (panelActive()) render(); });
    // A once-a-minute redraw keeps "now" and "overdue" right, but never while you are using a button here.
    window.setInterval(function () {
      if (!panelActive() || document.hidden) return;
      const busy = document.activeElement && $("hmScheduleBody").contains(document.activeElement);
      if (!busy || clock().today !== lastDay) render();
    }, 60000);
    document.addEventListener("visibilitychange", function () { if (!document.hidden && panelActive()) render(); });
    render();
  }

  window.JarvisHome = { init: init, onShow: onShow, briefingLine: briefingLine };
})();
