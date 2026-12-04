/* ==========================================================================
   JARVIS — Planning › Weekly: one week (Monday to Sunday), built from the records that already exist, in this order:

     Weekly goals                          SMART-linked and independent, with their steps (the same goals the Goals page lists)
     Weekly schedule                       the week's priorities, the seven days side by side (tap a day to plan it), the tasks to place, and the habits
     Three things to do this week          your weekly intentions
     Three things to stop doing this week  your weekly intentions
     Weekly review                         the week counted from your records, what went well and what to change, and what to carry forward

   Nothing is copied: a tick here is the tick on the Calendar, in Habits and in the task list. The week shown is the one the Goals page's weekly
   goals show (they share it), so moving to another week in one moves the other.
   ========================================================================== */

(function () {
  "use strict";

  const P = window.JarvisPlanner, A = window.JarvisPlanApp, PX = window.JarvisPlannerLogic, W = window.JarvisPlanWeekLogic, D = window.JarvisDayPlannerLogic, C = window.JarvisCalendarLogic;
  if (!P || !A || !PX || !W || !D || !C) return;
  const U = P.util, esc = U.esc;

  function ws() { if (!A.state.week) A.state.week = PX.mondayOf(U.today()); return A.state.week; }
  function cal() { return window.JarvisCalendar; }
  function cp() { return window.JarvisCalPlanner; }
  function habits() { return window.JarvisHabits; }

  /* ---------------- the seven days ---------------- */

  function daysHtml(c, week) {
    const S = window.JarvisPlanStore, items = cal().planItems(week, C.addDays(week, 6)), dates = W.weekDates(week), h = habits(), tasks = h ? h.getTasks() : [], links = S.all("links"), daysRec = S.all("days");
    const cells = dates.map(function (d) {
      const di = items.filter(function (it) { return it.date <= d && (it.endDate || it.date) >= d; });
      const tl = D.timeline({ date: d, items: di, window: cp().dayWindow(), nowMin: c.nowMin, today: c.today });
      const scheduled = tl.rows.filter(function (r) { return r.type === "item" && r.item.source !== "habit"; }).length;
      const habitsN = di.filter(function (it) { return it.source === "habit"; }).length;
      const waiting = PX.tasksToSchedule(tasks, links, d).length;
      const top = D.topItems(D.view(daysRec, d), tasks).filter(function (s) { return !s.empty; });
      const flags = [];
      if (waiting) flags.push(waiting + " to schedule");
      if (top.length) flags.push("Top 3 " + top.filter(function (s) { return s.done; }).length + "/" + top.length);
      if (habitsN) flags.push(habitsN + (habitsN === 1 ? " habit" : " habits"));
      const name = C.fmtDate(d, { weekday: "short" }) + " " + Number(d.slice(8));
      return '<li><button type="button" class="pl-day' + (d === c.today ? " is-today" : "") + '" data-pl="day-go" data-date="' + d + '">' +
        '<span class="pl-day-name">' + esc(name) + (d === c.today ? '<span class="sp-now">today</span>' : "") + '</span><span class="pl-day-n">' + scheduled + (scheduled === 1 ? " thing" : " things") + '</span>' +
        (d >= c.today ? '<span class="pl-day-free">' + esc(D.hm(tl.freeMin)) + ' free</span>' : '<span class="pl-day-free">past</span>') + (flags.length ? '<span class="pl-day-flags">' + esc(flags.join(" · ")) + '</span>' : "") + '</button></li>';
    }).join("");
    return '<h3 class="pl-sub">The week</h3><ul class="pl-days">' + cells + '</ul><p class="ov-meta">Tap a day to plan it. Time blocks and tasks with a time are what count as scheduled; free time is what is left of your planner hours.</p>';
  }

  /* ---------------- tasks to place ---------------- */

  function placeHtml(week) {
    const S = window.JarvisPlanStore, h = habits();
    const list = (h ? PX.weekTasks(h.getTasks(), S.all("links"), week) : []).filter(function (t) { return !t.time; });
    let body = "";
    if (!list.length) body = '<p class="ov-meta">Every task this week has a time, or there are none yet.</p>';
    else {
      const byDay = {}; list.forEach(function (t) { (byDay[t.date] = byDay[t.date] || []).push(t); });
      body = Object.keys(byDay).sort().map(function (d) {
        return '<div class="pl-place-day" data-date="' + d + '"><h3 class="pl-sub">' + esc(C.fmtDate(d, { weekday: "long", month: "short", day: "numeric" })) + '</h3><ul class="cdp-unsched">' + byDay[d].map(function (t) {
          return '<li class="cdp-us"><button type="button" class="cal-tick" data-cdp="task-tick" data-id="' + esc(t.id) + '" aria-pressed="false" aria-label="Mark done: ' + esc(t.text) + '"></button>' +
            '<button type="button" class="cdp-us-title" data-cdp="task-open" data-id="' + esc(t.id) + '">' + esc(t.text) + (t.priority === "high" ? ' <small>High</small>' : "") + '</button>' +
            '<button type="button" class="btn btn-secondary cdp-sched" data-cdp="schedule" data-id="' + esc(t.id) + '" aria-label="Schedule: ' + esc(t.text) + ', give it a time">Schedule</button></li>';
        }).join("") + '</ul></div>';
      }).join("");
    }
    body += '<div class="ov-chips"><button type="button" class="ov-chip" data-cdp="add-task" data-date="' + (U.today() >= week && U.today() <= C.addDays(week, 6) ? U.today() : week) + '">+ Task</button>' + (list.length && C.addDays(week, 6) >= U.today() ? '<button type="button" class="ov-chip" data-pl="auto-week" data-week="' + week + '">Schedule the week for me</button>' : "") + '</div>';
    return '<h3 class="pl-sub">Tasks to place' + (list.length ? ' <span class="sp-dim">(' + list.length + ')</span>' : "") + '</h3>' + body;
  }

  /* ---------------- habits across the week ---------------- */

  function habitsHtml(c, week) {
    const h = habits(); if (!h || !h.getTodayDetail) return "";
    const dates = W.weekDates(week), rows = {}, order = [], flex = {};
    dates.forEach(function (d) {
      let det = null; try { det = h.getTodayDetail(d); } catch (e) { det = null; }
      if (!det) return;
      [].concat(det.groups.morning, det.groups.afternoon, det.groups.evening, det.groups.anytime).forEach(function (r) {
        if (r.skipped) return;
        if (!rows[r.id]) { rows[r.id] = { name: r.name, days: {} }; order.push(r.id); }
        rows[r.id].days[d] = r;
      });
      det.flexible.forEach(function (r) { if (!r.skipped && !flex[r.id]) flex[r.id] = r; });
    });
    let body = "";
    if (!order.length && !Object.keys(flex).length) body = '<p class="ov-meta">No habits are scheduled this week.</p>';
    else {
      if (order.length) {
        body += '<div class="pl-hgrid" role="table" aria-label="Habits this week"><div class="pl-hrow pl-hhead" role="row"><span role="columnheader" class="pl-hname">Habit</span>' + dates.map(function (d) { return '<span role="columnheader" class="pl-hcell' + (d === c.today ? " is-today" : "") + '" aria-label="' + esc(C.fmtDate(d, { weekday: "long" })) + '">' + esc(C.fmtDate(d, { weekday: "narrow" })) + '</span>'; }).join("") + '</div>' +
          order.map(function (id) {
            const r = rows[id];
            return '<div class="pl-hrow" role="row"><span role="rowheader" class="pl-hname">' + esc(r.name) + '</span>' + dates.map(function (d) {
              const x = r.days[d];
              if (!x) return '<span role="cell" class="pl-hcell pl-hnone" aria-label="Not planned">&ndash;</span>';
              if (x.target > 1) return '<span role="cell" class="pl-hcell pl-hcount' + (x.done ? " is-done" : "") + '" aria-label="' + x.count + ' of ' + x.target + '">' + x.count + '/' + x.target + '</span>';
              return '<span role="cell" class="pl-hcell"><button type="button" class="po-tick pl-htick' + (x.done ? " is-done" : "") + '" data-pl="habit-day" data-id="' + esc(id) + '" data-date="' + d + '" aria-pressed="' + (x.done ? "true" : "false") + '" aria-label="' + esc((x.done ? "Mark not done: " : "Mark done: ") + r.name + ", " + C.fmtDate(d, { weekday: "long" })) + '"' + (x.editable ? "" : " disabled") + '><span aria-hidden="true">' + (x.done ? "&#10003;" : "") + '</span></button></span>';
            }).join("") + '</div>';
          }).join("") + '</div>';
      }
      const fl = Object.keys(flex);
      if (fl.length) body += '<h3 class="pl-sub">A few days a week</h3><ul class="po-hlist">' + fl.map(function (id) { const r = flex[id]; return '<li class="po-h"><span class="po-h-name">' + esc(r.name) + '</span><span class="po-count">' + (r.week ? r.week.done + " of " + r.week.target : "") + '</span></li>'; }).join("") + '</ul>';
    }
    body += '<div class="ov-chips"><button type="button" class="ov-chip" data-pl="go-habits">Open Habits</button></div>';
    return '<h3 class="pl-sub">Habits this week</h3>' + body;
  }

  /* ---------------- the tab ---------------- */

  P.register("weekly", {
    label: function () { const w = ws(); return U.weekWords(w) + (w === PX.mondayOf(U.today()) ? " · This week" : ""); },
    atNow: function () { return ws() === PX.mondayOf(U.today()); },
    step: function (dir) { A.state.week = C.addDays(ws(), 7 * dir); },
    reset: function () { A.state.week = PX.mondayOf(U.today()); },
    html: function () {
      const c = U.clock(), week = ws(), wc = A.weekViews.ctx(), st = A.weekViews.stats(wc);
      let h = U.card("wgoals", "Weekly goals", A.weekGoalsBlock(3));
      h += U.card("wschedule", "Weekly schedule", A.weekViews.top(wc) + daysHtml(c, week) + placeHtml(week) + habitsHtml(c, week));
      h += U.card("wdo", "Three things to do this week", A.weekViews.intentions(week, "do"));
      h += U.card("wstop", "Three things to stop doing this week", A.weekViews.intentions(week, "stop"));
      h += U.card("wreview", "Weekly review", A.weekViews.numbers(wc, st) + A.weekViews.review(wc, st) + A.weekViews.intentions(week, "reflect") + U.pastReviewsHtml("weekly", week), { cls: "pl-wreview" });
      return h;
    },
    after: function () { A.weekViews.after(); },
    click: function (act, el) {
      if (act === "day-go") P.open("daily", { date: el.getAttribute("data-date") });
      else if (act === "habit-day") {
        const h = habits(), id = el.getAttribute("data-id"), d = el.getAttribute("data-date");
        if (!h) return;
        const r = h.setHabitDay(id, d, el.getAttribute("aria-pressed") !== "true");
        if (!r.ok) window.JarvisCore.showToast(r.error || "That couldn't be saved."); else P.render();
      }
    }
  });
})();
