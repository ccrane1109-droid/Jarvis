/* ==========================================================================
   JARVIS — Planning: where the schedule is built.

   The first screen of Planning. Three tabs (Daily, Weekly, Monthly), each a set of sections in a fixed order:

     Daily      Top three priorities · Daily schedule · Scheduled tasks · Scheduled habits · Daily review
     Weekly     Weekly goals · Weekly schedule · Three things to do this week · Three things to stop doing this week · Weekly review
                                                                                                         (planner-week-ui.js)
     Monthly    Monthly goals · Monthly schedule · Monthly milestones · Progress toward larger goals       (planner-month-ui.js)

   Only the day and the week have a review. A month does not.

   Planning builds; the Calendar follows. Everything made here is an ordinary record (a task with a time, a time block, a habit's time, the
   day's top three), so the Calendar, Home and Habits show it with nothing copied and nothing to sync. The pieces that draw and save a day are
   the day planner's own (calendar-planner-ui.js); the pieces for a week and a month are the plan's (plan-week-ui.js, plan-quarterly-ui.js).

   Overdue tasks are not listed here. They are still in your task list, and "Earlier tasks" (under ⋯) lets you move, finish or put them away.
   This screen works without JARVIS (the AI): its button only shows what is possible.
   ========================================================================== */

(function () {
  "use strict";

  const C = window.JarvisCalendarLogic, PX = window.JarvisPlannerLogic, D = window.JarvisDayPlannerLogic, OL = window.JarvisPlanningOverviewLogic;
  const UI_KEY = "jarvisPlannerUi", NOTE_MS = 9000;
  const tabViews = {};          // name -> { html(g), after(root), nav(dir), label(), step }   (the Weekly and Monthly files add theirs)
  const st = { tab: "daily", date: "", openDate: "", note: null, showDone: false, dirty: false };
  let started = false, noteTimer = null, renderTimer = 0;
  let last = { items: [], byKey: {} };

  function $(id) { return document.getElementById(id); }
  function core() { return window.JarvisCore; }
  function esc(s) { return core().escapeHtml(String(s === null || s === undefined ? "" : s)); }
  function cal() { return window.JarvisCalendar && window.JarvisCalendar.planItems ? window.JarvisCalendar : null; }
  function habits() { return window.JarvisHabits || null; }
  function cp() { return window.JarvisCalPlanner || null; }
  function A() { return window.JarvisPlanApp || null; }
  function store() { const P = window.JarvisPlanStore; if (P && P.init) P.init(); return P || null; }
  function aiui() { return window.JarvisAIUI || null; }
  function panelActive() { const p = $("panel-planning"); return !!(p && p.classList.contains("active")); }
  function clock() { const w = C.instantToWall(Date.now(), cal().zone()); return { today: w.date, nowMin: C.minutesOf(w.time) }; }
  function today() { return clock().today; }
  function hm(m) { return D.hm(m); }
  function ym(d) { return d.slice(0, 7); }

  /* ---------------- remembering the tab (this phone only) ---------------- */

  function loadUi() { try { const v = JSON.parse(window.localStorage.getItem(UI_KEY) || "null"); if (v && PX.PLANNER_TABS.some(function (t) { return t.id === v.tab; })) st.tab = v.tab; } catch (e) { /* the default tab */ } }
  function saveUi() { try { window.localStorage.setItem(UI_KEY, JSON.stringify({ tab: st.tab })); } catch (e) { /* the tab is just not remembered */ } }

  /* ---------------- small building blocks (the other tabs use them too) ---------------- */

  function card(id, title, body, o) {
    o = o || {};
    return '<section class="card ov-card pl-card' + (o.cls ? " " + o.cls : "") + '" aria-labelledby="plh_' + id + '"><div class="pl-card-head"><h2 class="pl-card-title" id="plh_' + id + '">' + esc(title) + '</h2>' + (o.meta ? '<span class="pl-card-meta">' + esc(o.meta) + '</span>' : "") + (o.actions || "") + '</div>' + body + '</section>';
  }
  function tickBtn(it) {
    return '<button type="button" class="po-tick' + (it.completed ? " is-done" : "") + '" data-pl="tick" data-key="' + esc(it.key) + '" aria-pressed="' + (it.completed ? "true" : "false") + '" aria-label="' + esc((it.completed ? "Mark not done: " : "Mark done: ") + it.title) + '"><span aria-hidden="true">' + (it.completed ? "&#10003;" : "") + '</span></button>';
  }
  function dayWord(d) {
    const n = C.diffDays(today(), d);
    return n === 0 ? "Today" : n === 1 ? "Tomorrow" : n === -1 ? "Yesterday" : "";
  }
  function weekWords(ws) { return C.fmtDate(ws, { month: "short", day: "numeric" }) + " – " + C.fmtDate(C.addDays(ws, 6), ws.slice(0, 7) === C.addDays(ws, 6).slice(0, 7) ? { day: "numeric" } : { month: "short", day: "numeric" }); }
  function go(main, sub) { const f = core().openScreen; if (f) f(main, sub); }

  /* ---------------- messages (the Planner's own bar, like the Calendar's) ---------------- */

  function say(text) { const el = $("plLive"); if (el) { el.textContent = ""; window.setTimeout(function () { el.textContent = text || ""; }, 30); } }
  function hideNote() { window.clearTimeout(noteTimer); const bar = $("plUndo"); if (bar) { bar.classList.add("hidden"); bar.innerHTML = ""; bar._fn = null; } }
  function notice(text, label, fn) {
    const bar = $("plUndo"); if (!bar) return;
    hideNote();
    bar.innerHTML = '<span>' + esc(text) + '</span>' + (label ? '<button type="button" class="btn btn-secondary" data-pl="undo">' + esc(label) + '</button>' : "");
    bar.classList.remove("hidden"); bar._fn = fn || null;
    noteTimer = window.setTimeout(hideNote, NOTE_MS);
    say(text);
  }

  /* ---------------- what is on a day ---------------- */

  function itemsOf(date) {
    const calx = cal();
    if (!calx) return [];
    return calx.planItems(date, date).filter(function (it) { return it.date <= date && (it.endDate || it.date) >= date; });
  }
  function remember(items) { items.forEach(function (it) { last.byKey[it.key] = it; }); }
  function itemByKey(key) {
    const calx = cal(); if (!calx) return null;
    const d = st.date || today(), fresh = calx.planItems(C.addDays(d, -1), C.addDays(d, 1));
    return fresh.filter(function (it) { return it.key === key; })[0] || last.byKey[key] || null;
  }
  function taskOf(it) { const h = habits(); if (!h) return null; const id = it.source === "task" ? it.id : it.taskId; return id ? h.getTasks().filter(function (t) { return t.id === id; })[0] || null : null; }
  function timeText(it) {
    if (it.allDay || !it.time) return "";
    return C.timeLabel(it.time) + (it.point || !it.endTime || it.endDate !== it.date ? "" : " – " + C.timeLabel(it.endTime));
  }
  function durationOf(it) {
    if ((it.source === "plan" || it.source === "event") && !it.point && typeof it.endMin === "number" && it.endMin > it.startMin && it.endDate === it.date) return it.endMin - it.startMin;
    const t = taskOf(it), S = store();
    try { const l = t && S ? window.JarvisPlanLogic.linkOf(S.all("links"), t.id) : null; return l && l.estMin ? Number(l.estMin) : 0; } catch (e) { return 0; }
  }

  /* ---------------- rows in the schedule ---------------- */

  function rowHtml(it) {
    // A habit done several times a day is counted one at a time (1 of 3, 2 of 3...); everything else is one tick.
    const counting = it.source === "habit" && it.target > 1, can = it.date <= today();
    const tick = counting ? '<span class="pl-step po-step"><button type="button" class="po-stepbtn" data-pl="habit-step" data-id="' + esc(it.id) + '" data-d="-1" aria-label="One less: ' + esc(it.title) + '"' + (it.count <= 0 || !can ? " disabled" : "") + '>&minus;</button><span class="po-count" aria-label="' + it.count + ' of ' + it.target + '">' + it.count + '/' + it.target + '</span><button type="button" class="po-stepbtn" data-pl="habit-step" data-id="' + esc(it.id) + '" data-d="1" aria-label="One more: ' + esc(it.title) + '"' + (it.completed || !can ? " disabled" : "") + '>+</button></span>'
      : it.source === "task" || it.source === "habit" || it.source === "plan" ? tickBtn(it) : '<span class="po-tick po-tick-off" aria-hidden="true"></span>';
    const t = timeText(it), dur = durationOf(it), cat = it.source === "plan" && it.categoryName ? it.categoryName : (it.source === "habit" ? (it.slotCount > 1 ? "Habit · time " + (it.slotIndex + 1) + " of " + it.slotCount : "Habit") : "");
    const top = (function () { try { const v = D.view(store().all("days"), it.date), tk = taskOf(it); return !!(tk && v.top.some(function (x) { return x.taskId === tk.id; })); } catch (e) { return false; } })();
    const hb = "";
    return '<div class="pl-row' + (it.completed ? " is-done" : "") + (it.source === "habit" ? " is-habit" : "") + '" data-row="' + esc(it.key) + '">' + tick +
      '<button type="button" class="pl-row-main" data-pl="open" data-key="' + esc(it.key) + '"><span class="pl-row-time">' + esc(t || "All day") + '</span><span class="pl-row-title">' + esc(it.title) + '</span>' +
      (cat || dur ? '<span class="pl-row-meta">' + esc([cat, dur ? hm(dur) : ""].filter(Boolean).join(" · ")) + '</span>' : "") + '</button>' +
      (top ? '<span class="po-tag">Top 3</span>' : "") + energyTag(it) + hb + (it.conflict ? '<span class="po-tag is-warn">Overlaps</span>' : "") +
      '<button type="button" class="po-more" data-pl="row-menu" data-key="' + esc(it.key) + '" aria-label="Options for ' + esc(it.title) + '" aria-haspopup="dialog">&#8942;</button></div>';
  }
  function energyTag(it) {
    const E = window.JarvisEnergySchedule, tk = it.source === "task" ? taskOf(it) : null;
    return tk && E && E.isEnergy(tk.energy) ? '<span class="po-tag is-energy is-' + tk.energy + '">' + esc(E.label(tk.energy)) + '</span>' : "";
  }
  function chipHtml(it) { return '<button type="button" class="pl-chip" data-pl="open" data-key="' + esc(it.key) + '">' + esc(it.title) + '</button>'; }

  /* ---------------- reviews: only a day and a week have one ---------------- */

  const SHOW_REVIEWS = 5, revUi = { daily: false, weekly: false };
  function clip(t, n) { const x = String(t || "").replace(/\s+/g, " ").trim(); return x.length > n ? x.slice(0, n - 1) + "…" : x; }
  function dayShort(d) { return C.fmtDate(d, { weekday: "short", month: "short", day: "numeric" }); }
  // The reviews already written (newest first, the one on screen left out): a folded list under the review box. kind: "daily" | "weekly".
  function pastReviewsHtml(kind, at) {
    const S = store(); if (!S) return "";
    const h = PX.reviewHistory(S.all("days"), S.all("weeks"), 60);
    const list = kind === "daily" ? h.daily.filter(function (d) { return d.date !== at; }) : h.weekly.filter(function (w) { return w.weekStart !== at; });
    if (!list.length) return "";
    const shown = revUi[kind] ? list : list.slice(0, SHOW_REVIEWS);
    const A_ = A();
    const items = kind === "daily" ? shown.map(function (d) {
      return '<li class="sp-rv"><details><summary><span class="sp-rv-t">' + esc(dayShort(d.date)) + '</span><span class="sp-dim">' + esc(clip(d.reflection || d.notes, 80)) + '</span></summary><dl class="sp-facts">' +
        (d.reflection ? '<div><dt>Reflection</dt><dd>' + esc(d.reflection) + '</dd></div>' : "") + (d.notes ? '<div><dt>Notes</dt><dd>' + esc(d.notes) + '</dd></div>' : "") + '</dl></details>' +
        '<button type="button" class="btn btn-secondary" data-pl="rv-day" data-date="' + esc(d.date) + '" aria-label="Edit the review for ' + esc(dayShort(d.date)) + '">Edit</button></li>';
    }).join("") : shown.map(function (w) {
      const parts = [["What I accomplished", w.wins], ["What got in the way", w.lessons], ["Unfinished that matters", w.unfinished], ["Time and priorities", w.onPriorities], ["What I’ll change", w.nextFocus]].concat(window.JarvisSmartReview ? window.JarvisSmartReview.parts(w) : []).filter(function (x) { return x[1]; });
      return '<li class="sp-rv"><details><summary><span class="sp-rv-t">Week of ' + esc(weekWords(w.weekStart)) + '</span><span class="sp-dim">' + (w.reviewed ? "Reviewed" : "Draft") + ' · ' + esc(clip(w.wins || w.lessons || w.nextFocus, 70)) + '</span></summary>' +
        '<dl class="sp-facts">' + parts.map(function (x) { return '<div><dt>' + esc(x[0]) + '</dt><dd>' + esc(x[1]) + '</dd></div>'; }).join("") + '</dl></details>' +
        '<button type="button" class="btn btn-secondary" data-pl="rv-week" data-week="' + esc(w.weekStart) + '" aria-label="Edit the review for the week of ' + esc(weekWords(w.weekStart)) + '">Edit</button></li>';
    }).join("");
    return '<h3 class="pl-sub">Earlier ' + (kind === "daily" ? "daily" : "weekly") + ' reviews <span class="sp-dim">(' + list.length + ')</span></h3><ul class="sp-rvlist">' + items + '</ul>' +
      (list.length > SHOW_REVIEWS ? '<button type="button" class="ov-more" data-pl="rv-more" data-k="' + kind + '">' + (revUi[kind] ? "Show fewer" : "Show all " + list.length) + '</button>' : "");
  }
  // The same sheets for a day or a week that is not the one on screen (an earlier review you want to change).
  function openDayReview(date) {
    const A_ = A(), DP = window.JarvisCalPlanner, store_ = store();
    if (!A_ || !DP || !store_) { notice("Planning isn't available right now.", ""); return; }
    const v = D.view(store_.all("days"), date);
    A_.openSheet({
      title: "Review of " + dayShort(date), submit: "Save",
      body: A_.fArea("reflection", "End-of-day reflection", v.reflection, { rows: 4, max: D.NOTE_MAX, placeholder: "What went well? What got in the way? What will you change tomorrow?" }) + A_.fArea("notes", "Notes for the day", v.notes, { rows: 3, max: D.NOTE_MAX }),
      onSubmit: function (f) {
        const a = DP.saveDay(date, { type: "reflection", text: f.reflection }, true);
        if (!a.ok) return { ok: false, message: a.error };
        const b = DP.saveDay(date, { type: "notes", text: f.notes }, true);
        if (!b.ok) return { ok: false, message: b.error };
        say("Review saved"); render();
        return { ok: true };
      }
    });
  }
  function openWeekReview(ws) {
    const A_ = A(), W = window.JarvisPlanWeekLogic, store_ = store();
    if (!A_ || !W || !store_) { notice("Planning isn't available right now.", ""); return; }
    const wk = W.weekOf(store_.all("weeks"), ws), r = W.readWeek(wk || { weekStart: ws });
    A_.openSheet({
      title: "Review of the week of " + weekWords(ws), submit: "Save review",
      body: A_.fArea("wins", "What did you accomplish?", r.wins, { rows: 3, max: 2000 }) + A_.fArea("lessons", "What got in the way?", r.lessons, { rows: 3, max: 2000 }) +
        A_.fArea("unfinished", "Which unfinished tasks matter most?", r.unfinished, { rows: 2, max: 2000 }) + A_.fArea("onPriorities", "Did your time go to your priorities?", r.onPriorities, { rows: 2, max: 2000 }) +
        A_.fArea("nextFocus", "What will you change next week?", r.nextFocus, { rows: 3, max: 2000 }) + (window.JarvisSmartReview ? window.JarvisSmartReview.html(ws, r.smartReview) : ""),
      onSubmit: function (f, form) {
        const SR = window.JarvisSmartReview, smart = SR ? SR.read(form) : null, patch = { wins: f.wins, lessons: f.lessons, unfinished: f.unfinished, onPriorities: f.onPriorities, nextFocus: f.nextFocus, reviewedAt: Date.now() };
        if (smart) patch.smartReview = smart;
        const x = W.setWeek(store_.all("weeks"), ws, patch, {});
        if (!x.ok || !store_.replace("weeks", x.weeks)) return { ok: false, message: store_.error() || x.error };
        if (smart && !SR.record(ws, smart)) return { ok: false, message: "Your goals could not be saved." };
        say("Review saved"); render();
        return { ok: true };
      }
    });
  }

  /* ---------------- Daily Planner ---------------- */

  function weekGoalsFor(date) {
    const S = store(), A_ = A(); if (!S || !A_) return { ws: "", goals: [], nmap: {}, smart: {}, wmap: {} };
    const ws = PX.mondayOf(date), weeks = S.all("weeks"), goals = A_.goals(), nodes = S.all("nodes");
    return { ws: ws, goals: PX.weekGoalsIn(weeks, ws), nmap: PX.nodeMap(nodes), smart: PX.smartIdSet(goals), wmap: PX.weekGoalMap(weeks), byId: (function () { const m = {}; goals.forEach(function (g) { m[g.id] = g; }); return m; })() };
  }
  function goalLineHtml(wk, g) {
    const sid = PX.smartIdOfWeekGoal(g, wk.nmap, wk.smart, wk.wmap), parent = g.parentId && wk.nmap[g.parentId] ? wk.nmap[g.parentId].title : "";
    return '<li class="pl-goal' + (g.done ? " is-done" : "") + '"><label class="pl-goal-main"><input type="checkbox" data-pl="wg-toggle" data-week="' + esc(wk.ws) + '" data-id="' + esc(g.id) + '"' + (g.done ? " checked" : "") + '><span class="pl-goal-t">' + esc(g.title) + '</span></label>' +
      (sid || parent ? '<span class="pl-goal-sub">' + esc((parent ? "Part of: " + parent : "") + (parent && sid ? " · " : "") + (sid ? "SMART goal: " + (wk.byId[sid] ? wk.byId[sid].name : "") : "")) + '</span>' : '') + '</li>';
  }
  // 1 · Top three priorities
  function topCard(g) {
    const P = cp(), date = g.date;
    let body = P ? P.topPanelHtml(date) : "";
    // Time worked in the focus timer that day, from its own log; nothing is shown when there was none.
    const F = window.JarvisFocus, tt = F && F.totals ? F.totals(date, date) : null;
    if (tt && tt.minutes > 0) body += '<p class="ov-meta pl-focus-note">Focused ' + (date === today() ? "today" : "that day") + ': ' + esc(hm(tt.minutes)) + ' in ' + tt.sessions + (tt.sessions === 1 ? ' session' : ' sessions') + '</p>';
    return card("top", "Top three priorities", body, { cls: "pl-focus" });
  }
  function scheduleCard(g) {
    const P = cp(), date = g.date, all = g.items;
    const tl = D.timeline({ date: date, items: all, window: P.dayWindow(), nowMin: g.c.nowMin, today: g.c.today });
    const chips = tl.allDay.concat(tl.untimed).filter(function (it) { return it.source !== "task" && it.source !== "habit"; });
    let body = P.summaryHtml(date, tl, all);
    if (chips.length) body += '<div class="cdp-allday" role="group" aria-label="All day">' + chips.map(chipHtml).join("") + '</div>';
    const rows = P.timelineHtml(date, tl);
    body += rows ? '<div class="cdp-timeline pl-timeline" role="group" aria-label="Schedule">' + rows + '</div>' : '<div class="cal-empty"><p>' + (date < g.c.today ? "Nothing was scheduled." : "Nothing scheduled yet.") + '</p></div>';
    body += '<div class="ov-chips"><button type="button" class="ov-chip" data-pl="add">+ Add to this day</button><button type="button" class="ov-chip" data-pl="calendar">See it in the Calendar</button></div>';
    return card("schedule", "Daily schedule", body);
  }
  // 3 · Scheduled tasks: the day's tasks that have a time, then the ones still waiting for one (each with Schedule, and a way to place them all).
  function tasksCard(g) {
    const P = cp(), date = g.date, S = store(), h = habits();
    const timed = g.items.filter(function (it) { return it.source === "task"; }).sort(function (a, b) { return (a.completed ? 1 : 0) - (b.completed ? 1 : 0) || (a.startMin || 0) - (b.startMin || 0); });
    const open = timed.filter(function (it) { return !it.completed; }), done = timed.filter(function (it) { return it.completed; });
    const waiting = h && S ? PX.tasksToSchedule(h.getTasks(), S.all("links"), date) : [];
    let body = "";
    if (timed.length) body += '<div class="pl-rows" role="group" aria-label="Scheduled tasks">' + open.map(rowHtml).join("") + '</div>' + (done.length ? '<details class="pl-done"><summary>Done (' + done.length + ')</summary><div class="pl-rows">' + done.map(rowHtml).join("") + '</div></details>' : "");
    else body += '<p class="ov-meta">' + (date < g.c.today ? "No task had a time that day." : "No task has a time yet.") + '</p>';
    body += '<h3 class="pl-sub">Waiting for a time' + (waiting.length ? ' <span class="sp-dim">(' + waiting.length + ')</span>' : "") + '</h3>';
    body += waiting.length ? P.toSchedulePanelHtml(date) : '<p class="ov-meta">Nothing is waiting for a time.</p>';
    body += P.goalStepsHtml(date);
    body += '<div class="ov-chips"><button type="button" class="ov-chip" data-cdp="add-task" data-date="' + date + '">+ Task</button>' + (waiting.length && date >= g.c.today ? '<button type="button" class="ov-chip" data-pl="auto-schedule" data-date="' + date + '">Schedule them for me</button>' : "") + '</div>';
    return card("tasks", "Scheduled tasks", body, { meta: timed.length || waiting.length ? timed.length + " with a time" + (waiting.length ? " · " + waiting.length + " waiting" : "") : "" });
  }
  function habitRow(r, date) {
    const time = r.time ? '<span class="ov-rsub">' + esc(C.timeLabel(r.time)) + '</span>' : "";
    if (r.target > 1) {
      return '<li class="po-h' + (r.done ? " is-done" : "") + '"><span class="po-h-name">' + esc(r.name) + time + '</span><span class="po-step"><button type="button" class="po-stepbtn" data-pl="habit-step" data-id="' + esc(r.id) + '" data-d="-1" aria-label="One less: ' + esc(r.name) + '"' + (r.count <= 0 || !r.editable ? " disabled" : "") + '>&minus;</button><span class="po-count" aria-label="' + r.count + ' of ' + r.target + '">' + r.count + '/' + r.target + '</span><button type="button" class="po-stepbtn" data-pl="habit-step" data-id="' + esc(r.id) + '" data-d="1" aria-label="One more: ' + esc(r.name) + '"' + (r.done || !r.editable ? " disabled" : "") + '>+</button></span></li>';
    }
    return '<li class="po-h' + (r.done ? " is-done" : "") + '"><button type="button" class="po-tick' + (r.done ? " is-done" : "") + '" data-pl="habit" data-id="' + esc(r.id) + '" aria-pressed="' + (r.done ? "true" : "false") + '" aria-label="' + esc((r.done ? "Mark not done: " : "Mark done: ") + r.name) + '"' + (r.editable ? "" : " disabled") + '><span aria-hidden="true">' + (r.done ? "&#10003;" : "") + '</span></button><span class="po-h-name">' + esc(r.name) + time + '</span></li>';
  }
  // 4 · Scheduled habits: the day's habits with a time (each at its time, one row for every time it is scheduled), then the ones with no time.
  function habitsCard(g) {
    const h = habits(); let d = null;
    try { d = h && h.getTodayDetail ? h.getTodayDetail(g.date) : null; } catch (e) { d = null; }
    if (!d) return card("habits", "Scheduled habits", '<p class="ov-meta">Habits are not available right now.</p>');
    const all = [].concat(d.groups.morning, d.groups.afternoon, d.groups.evening, d.groups.anytime).filter(function (r) { return !r.skipped; });
    const untimed = all.filter(function (r) { return !r.time; });
    const timedItems = g.items.filter(function (it) { return it.source === "habit"; }).sort(function (a, b) { return (a.startMin || 0) - (b.startMin || 0); });
    const total = d.counts.total, done = d.counts.done, pct = total ? Math.round(100 * done / total) : 0;
    let body = "";
    if (total) body += '<div class="ov-bar" role="progressbar" aria-label="Habits done" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><span style="width:' + pct + '%"></span></div>';
    if (timedItems.length) body += '<div class="pl-rows" role="group" aria-label="Habits with a time">' + timedItems.map(rowHtml).join("") + '</div>';
    if (untimed.length) body += '<h3 class="pl-sub">No set time</h3><ul class="po-hlist">' + untimed.map(function (r) { return habitRow(r, g.date); }).join("") + '</ul>';
    if (d.flexible.length) body += '<h3 class="pl-sub">A few days a week</h3><ul class="po-hlist">' + d.flexible.map(function (r) { return '<li class="po-h"><span class="po-h-name">' + esc(r.name) + '</span><span class="po-count">' + (r.week ? r.week.done + " of " + r.week.target : "") + '</span></li>'; }).join("") + '</ul>';
    if (!all.length && !d.flexible.length) body += '<p class="ov-meta">No habits are scheduled for this day.</p>';
    body += '<div class="ov-chips"><button type="button" class="ov-chip" data-cdp="add-habit" data-date="' + g.date + '">+ Habit</button><button type="button" class="ov-chip" data-pl="go-habits">Open Habits</button></div>';
    return card("habits", "Scheduled habits", body, { meta: total ? done + " of " + total + " done" : "" });
  }
  function headsCard(g) {
    let list = [];
    try {
      const P = cp(), soonTo = C.addDays(g.date, 1);
      list = OL.headsUp({ items: g.items, soon: itemsOfRange(g.date, soonTo), today: g.date, nowMin: g.date === g.c.today ? g.c.nowMin : 0, overbooked: P && P.overbooked ? P.overbooked(g.date) : "" })
        .filter(function (x) { return x.kind === "overlap" || x.kind === "overload" || x.kind === "deadline"; });
    } catch (e) { list = []; }
    if (!list.length) return "";
    const asst = !!window.JarvisAssistant;
    return card("heads", "Heads up", '<ul class="ov-list">' + list.map(function (x, i) {
      const toAssistant = (x.kind === "overlap" || x.kind === "overload") && asst;
      return '<li><button type="button" class="ov-row" data-pl="heads-go" data-kind="' + x.kind + '" data-key="' + esc(x.key) + '" data-i="' + i + '"><span class="ov-rmain"><span class="ov-rtitle">' + esc(x.text) + '</span><span class="ov-rsub">' + (toAssistant ? "Review with the planning assistant" : "Open it") + '</span></button></li>';
    }).join("") + '</ul>');
  }
  function itemsOfRange(a, b) { const calx = cal(); return calx ? calx.planItems(a, b) : []; }
  function reviewCard(g) {
    const P = cp();
    return card("review", "Daily review", '<p class="ov-meta">Saved as you type.</p>' + P.reviewPanelHtml(g.date) + (window.JarvisGoalDashboard ? window.JarvisGoalDashboard.dayHtml(g.date) : "") + pastReviewsHtml("daily", g.date), { cls: "pl-review" });
  }

  tabViews.daily = {
    label: function () { const d = st.date, w = dayWord(d); return (w ? w + " · " : "") + C.fmtDate(d, { weekday: "long", month: "long", day: "numeric" }); },
    atNow: function () { return st.date === today(); },
    step: function (dir) { st.date = C.addDays(st.date, dir); },
    reset: function () { st.date = today(); },
    html: function () {
      const c = clock(), items = itemsOf(st.date);
      remember(items);
      const g = { c: c, date: st.date, items: items };
      const ai = aiui();
      if (ai && ai.dayShown) ai.dayShown();
      return (ai && ai.dayStripHtml ? ai.dayStripHtml(st.date) : "") + (window.JarvisCheckin ? window.JarvisCheckin.stripHtml(st.date) : "") + headsCard(g) + topCard(g) + scheduleCard(g) + tasksCard(g) + habitsCard(g) + reviewCard(g);
    },
    after: function () {}
  };

  /* ---------------- the shell: tabs, date row, actions ---------------- */

  function earlierCount() {
    const h = habits(), S = store();
    try { return h && S ? PX.earlierOpen(h.getTasks(), S.all("links"), today()).length : 0; } catch (e) { return 0; }
  }
  function shellHtml() {
    const view = tabViews[st.tab] || tabViews.daily;
    const tabs = PX.PLANNER_TABS.map(function (t) {
      const on = t.id === st.tab;
      return '<button type="button" class="pl-tab' + (on ? " is-on" : "") + '" role="tab" id="plTab_' + t.id + '" data-pl="tab" data-tab="' + t.id + '" aria-selected="' + (on ? "true" : "false") + '" aria-controls="plBody" tabindex="' + (on ? "0" : "-1") + '">' + esc(t.label) + '</button>';
    }).join("");
    const atNow = view.atNow ? view.atNow() : true, nowWord = st.tab === "daily" ? "Today" : st.tab === "weekly" ? "This week" : "This month";
    const ai = aiui() && aiui().buttonHtml ? aiui().buttonHtml() : "";
    return '<div class="pl-tabs" role="tablist" aria-label="Planner views">' + tabs + '</div>' +
      '<div class="pl-nav"><div class="pl-stepper"><button type="button" class="btn btn-secondary" data-pl="nav" data-dir="-1" aria-label="Previous">&lsaquo;</button><span class="pl-nav-label" role="status" aria-live="polite" data-focus-top>' + esc(view.label()) + '</span><button type="button" class="btn btn-secondary" data-pl="nav" data-dir="1" aria-label="Next">&rsaquo;</button></div>' +
      (atNow ? "" : '<button type="button" class="btn btn-secondary pl-now" data-pl="now">' + nowWord + '</button>') + '</div>' +
      '<div class="pl-tools"><button type="button" class="btn btn-primary" data-pl="add" aria-haspopup="dialog">+ Add</button>' + ai +
      '<button type="button" class="btn btn-secondary pl-more" data-pl="more" aria-haspopup="dialog" aria-label="More planner options">&#8943;<span class="pl-more-t"> More</span></button></div>';
  }

  /* ---------------- drawing ---------------- */

  function fk(el) { return (el.getAttribute("data-pl") || el.getAttribute("data-act") || el.getAttribute("data-cdp") || "") + "|" + (el.getAttribute("data-key") || el.getAttribute("data-id") || el.getAttribute("data-tab") || el.getAttribute("data-i") || "") + (el.getAttribute("data-d") || ""); }
  function render() {
    const root = $("plRoot");
    if (!root || !core() || !panelActive()) return;       // drawn only while it is on screen (it is drawn when it is opened)
    const ae = document.activeElement;
    const focusKey = ae && root.contains(ae) && (ae.getAttribute("data-pl") || ae.getAttribute("data-act") || ae.getAttribute("data-cdp")) ? fk(ae) : "";
    const tabFocus = ae && root.contains(ae) && ae.classList.contains("pl-tab") ? ae.id : "";
    let body = "", view = tabViews[st.tab] || tabViews.daily;
    try {
      if (!cal() || !C || !D || !PX || !cp()) throw new Error("not ready");
      if (!st.date) st.date = today();
      body = cp().runAs("planner", function () { return view.html(); });
    } catch (e) {
      if (window.console) console.error("The planner could not be drawn", e);
      body = '<p class="ov-meta">The planner is not available right now. Your tasks, habits and calendar are not affected.</p>';
    }
    root.innerHTML = shellHtml() + '<div id="plBody" class="pl-body" role="tabpanel" aria-labelledby="plTab_' + st.tab + '">' + body + '</div>';
    try { if (view.after) view.after(root); } catch (e) { if (window.console) console.error(e); }
    if (tabFocus) { const t = $(tabFocus); if (t) t.focus({ preventScroll: true }); }
    else if (focusKey) {
      const again = Array.prototype.filter.call(root.querySelectorAll("[data-pl],[data-act],[data-cdp]"), function (el) { return fk(el) === focusKey && !el.disabled; })[0];
      if (again) again.focus({ preventScroll: true });
    }
    if (aiui() && aiui().afterDraw) aiui().afterDraw(root);
  }
  // Several things can change at once (a tick fires a few events): they are drawn once. Never under a box you are typing in.
  function schedule() {
    if (!panelActive() || renderTimer) return;
    renderTimer = window.setTimeout(function () {
      renderTimer = 0;
      if (!panelActive()) return;
      const root = $("plRoot"), ae = document.activeElement;
      if (root && ae && root.contains(ae) && /^(input|textarea|select)$/i.test(ae.tagName) && ae.type !== "checkbox") { st.dirty = true; return; }
      render();
    }, 30);
  }

  /* ---------------- acting ---------------- */

  function openMore(opener) {
    const n = earlierCount();
    const rows = [{ key: "search", label: "Search", sub: "Find a task, event or goal" }];
    if (window.JarvisCheckin) rows.push({ key: "checkin", label: "After-school check-in", sub: "Five minutes, seven questions, then a simple plan for the afternoon" });
    if (n) rows.push({ key: "earlier", label: "Earlier tasks (" + n + ")", sub: "Open tasks from days that have passed: move, finish or put away" });
    rows.push({ key: "routines", label: "Routines", sub: "Put a routine on your days" });
    rows.push({ key: "hours", label: "Planner hours", sub: "The hours your day is planned inside, and the break left around things" });
    rows.push({ key: "protected", label: "Sleep and protected times", sub: "Sleep, meals and family time JARVIS never schedules over" });
    rows.push({ key: "categories", label: "Time block categories", sub: "Kinds of work you set time aside for" });
    window.JarvisMenu.open({
      title: "Planning", opener: opener, rows: rows,
      onPick: function (key) {
        const Q = window.JarvisPlanQuick, P = cp();
        if (key === "search") { if (Q) Q.openSearch({ opener: opener }); }
        else if (key === "checkin") { if (window.JarvisCheckin) window.JarvisCheckin.open({ opener: opener }); }
        else if (key === "earlier") openEarlier();
        else if (key === "routines") { if (window.JarvisPlanRoutines) window.JarvisPlanRoutines.openList(opener); }
        else if (key === "hours") { if (P) P.openHours(); }
        else if (key === "protected") { if (aiui() && aiui().settings) aiui().settings(); }
        else if (key === "categories") { if (P) P.openCategories(); }
      }
    });
  }

  // Tasks from days that have passed and are still open. They are not in the planner; here you move, finish or put them away, one at a time.
  function openEarlier() {
    const A_ = A(), h = habits(), S = store(); if (!A_ || !h || !S) return;
    const rowsHtml = function () {
      const list = PX.earlierOpen(h.getTasks(), S.all("links"), today());
      if (!list.length) return '<p class="ov-meta">No earlier tasks are waiting.</p>';
      return '<ul class="pl-earlier">' + list.slice(0, 60).map(function (t) {
        return '<li class="pl-earlier-i" data-id="' + esc(t.id) + '"><span class="pl-earlier-t">' + esc(t.text) + '<span class="ov-rsub">' + esc(C.fmtDate(t.date, { weekday: "short", month: "short", day: "numeric" })) + '</span></span>' +
          '<span class="pl-earlier-b"><button type="button" class="btn btn-secondary" data-sheet-act="e-today" data-id="' + esc(t.id) + '" aria-label="Move to today: ' + esc(t.text) + '">Today</button><button type="button" class="btn btn-secondary" data-sheet-act="e-done" data-id="' + esc(t.id) + '" aria-label="Done: ' + esc(t.text) + '">Done</button><button type="button" class="btn btn-secondary" data-sheet-act="e-away" data-id="' + esc(t.id) + '" aria-label="Put away: ' + esc(t.text) + '">Put away</button></span></li>';
      }).join("") + '</ul>' + (list.length > 60 ? '<p class="ov-meta">The 60 most recent are shown.</p>' : "");
    };
    A_.openSheet({
      title: "Earlier tasks", body: '<p class="sp-dim">These are still in your task list. Nothing is deleted: Put away only hides a task from the plan, and you can bring it back from the month’s inbox.</p><div id="plEarlier">' + rowsHtml() + '</div>',
      onAct: function (act, el, root) {
        const id = el.getAttribute("data-id"), t = h.getTasks().filter(function (x) { return x.id === id; })[0]; if (!t) return;
        if (act === "e-today") h.commitTasks(h.getTasks().map(function (x) { return x.id === id ? Object.assign({}, x, { date: today() }) : x; }));
        else if (act === "e-done") h.commitTasks(h.getTasks().map(function (x) { return x.id === id ? Object.assign({}, x, { completed: true }) : x; }));
        else if (act === "e-away") { const r = window.JarvisPlanLogic.setArchived(S.all("links"), id, true, {}); if (!r.ok || !S.replace("links", r.links)) { A_.saveFailed(); return; } }
        const box = root.querySelector("#plEarlier"); if (box) box.innerHTML = rowsHtml();
        const next = root.querySelector("[data-sheet-act]"); if (next) next.focus(); else { const c = root.querySelector("[data-sp-cancel]"); if (c) c.focus(); }
      }
    });
  }

  function reschedule(key, opener) {
    const it = itemByKey(key); if (!it) return;
    const c = clock(), rows = [], H = habits();
    const rounded = function (m) { return Math.ceil(m / 15) * 15; }, timeOf = function (m) { const x = Math.max(0, Math.min(1439, Math.round(m))); return String(Math.floor(x / 60)).padStart(2, "0") + ":" + String(x % 60).padStart(2, "0"); };
    const later = rounded(c.nowMin + 60);
    if ((it.source === "task" || it.source === "habit") && later <= 1425 && it.date === c.today) rows.push({ key: "later", label: "Later today", sub: C.timeLabel(timeOf(later)) });
    if (it.source === "task") rows.push({ key: "tomorrow", label: it.date === c.today ? "Tomorrow" : "The next day", sub: it.time ? "Same time, " + C.timeLabel(it.time) : "No time set" });
    rows.push({ key: "pick", label: "Pick a day and time…", sub: "Opens it so you can change it" });
    window.JarvisMenu.open({
      title: "Reschedule", opener: opener, rows: rows,
      onPick: function (pick) {
        if (pick === "pick") { cal().openItem(it); return; }
        if (it.source === "task" && H) {
          const before = H.getTasks().filter(function (x) { return x.id === it.id; })[0]; if (!before) return;
          const patch = pick === "later" ? { time: timeOf(later), date: c.today } : { date: C.addDays(it.date, 1) };
          H.commitTasks(H.getTasks().map(function (x) { return x.id === it.id ? Object.assign({}, x, patch) : x; }));
          notice(pick === "later" ? "Moved “" + it.title + "” to " + C.timeLabel(timeOf(later)) + "." : "Moved “" + it.title + "” to the next day.", "Undo", function () { const h2 = habits(); h2.commitTasks(h2.getTasks().map(function (x) { return x.id === it.id ? before : x; })); render(); });
        } else if (it.source === "habit" && H && pick === "later") {
          const r = H.moveHabitDay(it.id, it.occDate, timeOf(later), it.slot);
          if (!r.ok) { core().showToast(r.error || "That couldn't be moved."); return; }
          const oldTime = it.time;
          notice("Moved “" + it.title + "” to " + C.timeLabel(timeOf(later)) + " today only.", "Undo", function () { const u = habits().moveHabitDay(it.id, it.occDate, oldTime, it.slot); if (!u.ok) core().showToast(u.error || "That couldn't be undone."); render(); });
        }
      }
    });
  }
  /* ---------------- giving tasks a time: hardest first, around everything you already have ---------------- */

  function aiSettings() { try { return window.JarvisAI && window.JarvisAI.settings ? window.JarvisAI.settings() : null; } catch (e) { return null; } }
  function planSettings() { const S = store(); try { return S && S.settings ? S.settings() : {}; } catch (e) { return {}; } }
  // Times for tasks on one day, hardest first, around everything planned, the protected times, the planner hours and the break you set. tasks:
  // [{ id, text, energy, priority, order, locked, minutes }] -> { placements, unplaced } and changes nothing. Used for the tasks waiting for a time and for the
  // tasks of a plan that has not been approved yet.
  function scheduleFor(date, tasks) {
    const E = window.JarvisEnergySchedule, calx = cal();
    if (!E || !calx || !cp()) return { placements: [], unplaced: [] };
    const ps = planSettings(), win = cp().dayWindow(), c = clock();
    const ai = aiSettings(), prot = E.protectedOn(ai && ai.protected ? ai.protected : [], new Date(date + "T12:00:00Z").getUTCDay());
    return E.schedule({ date: date, tasks: tasks, window: win, busy: E.busyFromItems(calx.planItems(date, date), date), protected: prot, breakMin: ps.breakMin, now: date === c.today ? c.nowMin : undefined });
  }
  // How many minutes of one day are free for a task: the planner hours less everything planned (with its breaks) and the protected times. Reading only.
  function freeMinutes(date) {
    const E = window.JarvisEnergySchedule, calx = cal();
    if (!E || !calx || !cp()) return null;
    const ps = planSettings(), win = cp().dayWindow(), c = clock(), ai = aiSettings(), prot = E.protectedOn(ai && ai.protected ? ai.protected : [], new Date(date + "T12:00:00Z").getUTCDay());
    const slots = E.freeSlots({ window: win, busy: E.busyFromItems(calx.planItems(date, date), date), protected: prot, breakMin: ps.breakMin, from: date === c.today ? c.nowMin : undefined });
    return slots.reduce(function (n, x) { return Math.max(n, x.end - x.start); }, 0);       // the longest free stretch: what a session needs
  }
  // The proposal for one day: { date, placements, unplaced, tasks (by id) }.
  function proposeDay(date) {
    const h = habits(), S = store();
    if (!h || !S || !window.JarvisEnergySchedule) return null;
    const tasks = PX.tasksToSchedule(h.getTasks(), S.all("links"), date), minutesOf = {};
    try { S.all("links").forEach(function (l) { if (l && l.estMin && !l.deletedAt) minutesOf[l.id] = Number(l.estMin); }); } catch (e) { /* no estimates */ }
    const res = scheduleFor(date, tasks.map(function (t) { return { id: t.id, text: t.text, energy: t.energy, priority: t.priority, order: t.order, locked: t.locked, minutes: minutesOf[t.id] || 0 }; }));
    const byId = {}; tasks.forEach(function (t) { byId[t.id] = t; });
    return { date: date, placements: res.placements, unplaced: res.unplaced, tasks: byId };
  }
  // Applies a proposal (or part of it) and says what was done, with Undo. -> the number of tasks given a time
  function applyProposal(props, label) {
    const h = habits(); if (!h) return 0;
    const before = h.getTasks(), set = {};
    props.forEach(function (p) { p.placements.forEach(function (x) { set[x.id] = x.time; }); });
    const ids = Object.keys(set);
    if (!ids.length) return 0;
    h.commitTasks(before.map(function (t) { return set[t.id] ? Object.assign({}, t, { time: set[t.id] }) : t; }));
    const left = props.reduce(function (n, p) { return n + p.unplaced.length; }, 0);
    notice(label + ids.length + (ids.length === 1 ? " task" : " tasks") + " given a time" + (left ? "; " + left + " did not fit." : "."), "Undo", function () { habits().commitTasks(before); render(); say("Undone."); });
    render();
    return ids.length;
  }
  function autoSchedule(date) {
    const p = proposeDay(date);
    if (!p || (!p.placements.length && !p.unplaced.length)) { notice("Nothing is waiting for a time on that day.", ""); return; }
    if (!p.placements.length) { notice(p.unplaced[0].reason, ""); return; }
    const E = window.JarvisEnergySchedule, brk = planSettings().breakMin === undefined ? 10 : planSettings().breakMin;
    window.JarvisMenu.open({
      title: "Give these a time?", opener: document.activeElement,
      rows: p.placements.map(function (x) { return { key: x.id, label: E.clock(x.start) + " · " + p.tasks[x.id].text, sub: E.label(x.energy) + (x.assumedEnergy ? " (not set, so moderate)" : "") + " · " + (x.end - x.start) + " min" + (x.assumedMinutes ? " assumed" : "") }; })
        .concat([{ key: "__all", label: "Give all " + p.placements.length + " their times", sub: "Hardest first, around everything you have, " + (brk ? brk + " minutes" : "no") + " of break" + (p.unplaced.length ? " · " + p.unplaced.length + " will not fit" : "") }]),
      onPick: function (key) {
        if (key === "__all") { applyProposal([p], "Scheduled: "); return; }
        const one = { date: date, placements: p.placements.filter(function (x) { return x.id === key; }), unplaced: [] };
        applyProposal([one], "Scheduled: ");
      }
    });
  }
  // The whole week from today on: one proposal per day that still has tasks waiting.
  function autoScheduleWeek(weekStart) {
    const days = [], t0 = today(); let all = [];
    for (let i = 0; i < 7; i++) { const d = C.addDays(weekStart, i); if (d >= t0) days.push(d); }
    days.forEach(function (d) { const p = proposeDay(d); if (p && (p.placements.length || p.unplaced.length)) all.push(p); });
    if (!all.length) { notice("Nothing is waiting for a time this week.", ""); return; }
    const n = all.reduce(function (k, p) { return k + p.placements.length; }, 0);
    if (!n) { notice(all[0].unplaced[0].reason, ""); return; }
    applyProposal(all, "This week: ");
  }

  function rowMenu(key, opener) {
    const it = itemByKey(key); if (!it) return;
    const rows = [];
    if (!it.completed && (it.source === "task" || it.source === "habit") && window.JarvisFocus) rows.push({ key: "start", label: "Start a focus session" });
    if (!it.completed && (it.source === "task" || it.source === "habit")) rows.push({ key: "reschedule", label: "Reschedule" });
    rows.push({ key: "open", label: "Open it" });
    window.JarvisMenu.open({
      title: it.title, opener: opener, rows: rows,
      onPick: function (pick) {
        if (pick === "start") { const t = taskOf(it); window.JarvisFocus.start({ title: it.title, itemKey: it.key, taskId: t ? t.id : "", habitId: it.source === "habit" ? it.id : (t && t.habitId ? t.habitId : ""), opener: opener }); }
        else if (pick === "reschedule") reschedule(key, opener);
        else if (pick === "open") cal().openItem(it);
      }
    });
  }
  function tick(key) {
    const it = itemByKey(key), calx = cal();
    if (!it || !calx) return;
    calx.toggleItem(it);
    const after = itemByKey(key);
    render();
    if (after && after.completed !== it.completed) notice((after.completed ? "Done: " : "Not done: ") + it.title + ".", "Undo", function () { const cur = itemByKey(key); if (cur) cal().toggleItem(cur); render(); });
  }
  // The day to add to: the one on screen (Daily), or today / the first day of the week or month shown.
  function addDate() {
    const t = today();
    if (st.tab === "daily") return st.date;
    if (st.tab === "weekly") { const ws = window.JarvisPlanApp.state.week || PX.mondayOf(t); return t >= ws && t <= C.addDays(ws, 6) ? t : ws; }
    const mk = window.JarvisPlanApp.state.month || ym(t); return ym(t) === mk ? t : mk + "-01";
  }

  function setTab(id, focus) {
    if (!PX.PLANNER_TABS.some(function (t) { return t.id === id; })) return;
    st.tab = id; saveUi(); render();
    if (focus) { const b = $("plTab_" + id); if (b) b.focus({ preventScroll: true }); }
  }

  function onClick(e) {
    const el = e.target.closest ? e.target.closest("[data-pl]") : null;
    if (el && !el.disabled) {
      const act = el.getAttribute("data-pl"), key = el.getAttribute("data-key"), id = el.getAttribute("data-id");
      if (act === "tab") setTab(el.getAttribute("data-tab"));
      else if (act === "nav") { const v = tabViews[st.tab]; if (v && v.step) { v.step(Number(el.getAttribute("data-dir"))); render(); } }
      else if (act === "now") { const v = tabViews[st.tab]; if (v && v.reset) { v.reset(); render(); } }
      else if (act === "add") { const P = cp(); if (P) P.openAdd({ date: addDate(), opener: el }); }
      else if (act === "more") openMore(el);
      else if (act === "tick") tick(key);
      else if (act === "open") { const it = itemByKey(key); if (it && cal()) cal().openItem(it); }
      else if (act === "row-menu") rowMenu(key, el);
      else if (act === "calendar") { go("navBtnCalendar"); if (window.JarvisCalendar && window.JarvisCalendar.goTo) window.setTimeout(function () { window.JarvisCalendar.goTo(st.date || today(), "day"); }, 0); }
      else if (act === "go-habits") go("navBtnHabits", "habitsSubNavToday");
      else if (act === "auto-schedule") autoSchedule(el.getAttribute("data-date") || st.date || today());
      else if (act === "auto-week") autoScheduleWeek(el.getAttribute("data-week") || PX.mondayOf(today()));
      else if (act === "rv-day") openDayReview(el.getAttribute("data-date") || st.date || today());
      else if (act === "rv-week") openWeekReview(el.getAttribute("data-week") || PX.mondayOf(today()));
      else if (act === "rv-more") { const k = el.getAttribute("data-k"); revUi[k] = !revUi[k]; render(); }
      else if (act === "undo") { const bar = $("plUndo"), fn = bar && bar._fn; hideNote(); if (fn) fn(); }
      else if (act === "heads-go") {
        const kind = el.getAttribute("data-kind"), it = key ? itemByKey(key) : null;
        if ((kind === "overlap" || kind === "overload") && window.JarvisAssistant) window.JarvisAssistant.open(el);
        else if (it && cal()) cal().openItem(it);
      }
      else if (act === "habit") {
        const H = habits(), date = st.date || today();
        if (!H) return;
        const d = H.getTodayDetail(date), row = d ? [].concat(d.groups.morning, d.groups.afternoon, d.groups.evening, d.groups.anytime).filter(function (r) { return r.id === id; })[0] : null;
        if (!row) return;
        const r = H.setHabitDay(id, date, !row.done);
        if (!r.ok) { core().showToast(r.error || "That couldn't be saved."); render(); return; }
        notice((row.done ? "Not done: " : "Done: ") + row.name + ".", "Undo", function () { const u = habits().setHabitDay(id, date, !!row.done); if (!u.ok) core().showToast(u.error || "That couldn't be undone."); render(); });
      }
      else if (act === "habit-step") {
        const H = habits(); if (!H) return;
        const r = H.stepHabitDay(id, st.date || today(), Number(el.getAttribute("data-d")));
        if (!r.ok) core().showToast(r.error || "That couldn't be saved."); else render();
      }
      else if (act === "wg-toggle") { /* a checkbox: handled on change */ }
      else if (tabViews[st.tab] && tabViews[st.tab].click) tabViews[st.tab].click(act, el, e);
      return;
    }
    // the plan's own buttons (the week's top three, review and the month's cards and tasks) keep their names and their code
    const ac = e.target.closest ? e.target.closest("[data-act]") : null;
    if (ac && !ac.disabled && !(ac.tagName === "INPUT" && ac.type === "checkbox")) {
      const A_ = A(), fn = A_ && A_.acts[ac.getAttribute("data-act")];
      if (fn) fn(ac, e);
    }
  }
  function onChange(e) {
    const el = e.target;
    if (!el || !el.getAttribute) return;
    if (el.getAttribute("data-pl") === "wg-toggle") {
      const S = store(), AP = window.JarvisAiApply; if (!S || !AP) return;
      const r = AP.setWeekGoalDone(S.all("weeks"), el.getAttribute("data-week"), el.getAttribute("data-id"), el.checked, { now: Date.now() });
      if (!r.ok || !S.replace("weeks", r.weeks)) { core().showToast("That couldn't be saved."); render(); }
      return;
    }
    if (el.matches && el.matches('input[type="checkbox"][data-act]')) { const A_ = A(), fn = A_ && A_.acts[el.getAttribute("data-act")]; if (fn) fn(el, e); return; }
    const v = tabViews[st.tab];
    if (v && v.change) v.change(el, e);
  }
  function onKey(e) {
    const t = e.target;
    if (!t || !t.classList || !t.classList.contains("pl-tab")) return;
    const ids = PX.PLANNER_TABS.map(function (x) { return x.id; }), i = ids.indexOf(st.tab);
    let n = -1;
    if (e.key === "ArrowRight") n = (i + 1) % ids.length; else if (e.key === "ArrowLeft") n = (i + ids.length - 1) % ids.length; else if (e.key === "Home") n = 0; else if (e.key === "End") n = ids.length - 1;
    if (n >= 0) { e.preventDefault(); setTab(ids[n], true); }
  }

  /* ---------------- joining the day planner's code and the Calendar ---------------- */

  function plannerHost() {
    return {
      date: function () { return st.date || today(); }, today: today, nowMin: function () { return clock().nowMin; },
      dayName: function (date, opts) { return C.fmtDate(date, opts || { weekday: "long", month: "long", day: "numeric" }); },
      dayItems: function (items, date) { return items.filter(function (it) { return it.date <= date && (it.endDate || it.date) >= date; }); },
      select: function (d) { st.date = d; render(); },
      rowHtml: rowHtml, chipHtml: chipHtml, render: render, changed: render, notify: function () {}, say: say, notice: notice,
      openEvent: function (o) { if (window.JarvisCalendar && window.JarvisCalendar.openNew) window.JarvisCalendar.openNew({ date: o.date, time: o.time }); }
    };
  }

  /* ---------------- starting up ---------------- */

  function init() {
    const root = $("plRoot");
    if (!root || started || !C || !PX || !D) return;
    started = true;
    loadUi();
    root.addEventListener("click", onClick);
    root.addEventListener("change", onChange);
    root.addEventListener("keydown", onKey);
    root.addEventListener("focusout", function () { window.setTimeout(function () { if (st.dirty && !(document.activeElement && root.contains(document.activeElement) && /^(input|textarea|select)$/i.test(document.activeElement.tagName))) { st.dirty = false; if (panelActive()) render(); } }, 0); });
    $("plUndo").addEventListener("click", onClick);
    if (cp()) cp().attachPlanner(plannerHost(), root);
    ["jarvis-calendar-changed", "jarvis-habits-day-changed", "jarvis-habits-changed", "jarvis-tasks-changed", "jarvis-focus-changed", "jarvis-goals-changed", "jarvis-ai-changed"].forEach(function (name) { document.addEventListener(name, schedule); });
    try { const S = store(); if (S && S.subscribe) S.subscribe(schedule); } catch (e) { /* the plan is optional here */ }
    document.addEventListener("visibilitychange", function () { if (!document.hidden && panelActive()) render(); });
    // keeps "now" and the free time right as the day goes on, but never redraws under a finger that is on a control here
    window.setInterval(function () {
      if (document.hidden || !panelActive()) return;
      if (document.activeElement && root.contains(document.activeElement)) return;
      render();
    }, 60000);
  }
  function onShow() { st.date = st.openDate || today(); st.openDate = ""; render(); }

  // Open the Planner on a tab (and a day, week or month) from anywhere: the Calendar's "Plan this day", Home, Strategy.
  // o: { date }
  function open(tab, o) {
    const date = o && PX.isDate(o.date) ? o.date : today(), AP = A();
    if (PX.PLANNER_TABS.some(function (t) { return t.id === tab; })) { st.tab = tab; saveUi(); }
    st.openDate = date;
    if (AP) { if (st.tab === "weekly") AP.state.week = PX.mondayOf(date); if (st.tab === "monthly") { AP.state.month = ym(date); AP.state.year = Number(date.slice(0, 4)); } }
    const b = $("navBtnPlanning");
    if (panelActive()) { st.date = date; render(); } else if (b) b.click();
    window.scrollTo(0, 0);
  }

  window.JarvisPlanner = {
    init: init, onShow: onShow, render: render, open: open, notice: notice, say: say,
    // what JARVIS needs to know about what is on screen (its menu offers the day's actions on the Daily tab; the automatic plan waits for today's)
    context: function () { return { tab: st.tab, date: st.date || today(), active: panelActive() }; },
    // what the Weekly and Monthly files use
    register: function (name, view) { tabViews[name] = view; },
    scheduleFor: scheduleFor, freeMinutes: freeMinutes,
    util: { card: card, esc: esc, tickBtn: tickBtn, itemsOf: itemsOf, remember: remember, today: today, clock: clock, weekWords: weekWords, go: go, setTab: setTab, hm: hm, dayWord: dayWord, rowHtml: rowHtml, chipHtml: chipHtml, weekGoalsFor: weekGoalsFor, goalLineHtml: goalLineHtml, habitRow: habitRow, pastReviewsHtml: pastReviewsHtml, openWeekReview: openWeekReview }
  };
})();
