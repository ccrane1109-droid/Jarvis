/* ==========================================================================
   JARVIS — After-school check-in: the screens (the rules are in checkin-logic.js).

   A five-minute check-in, one question at a time, in a sheet. Where it starts:
     - a slim strip at the top of Planning › Daily (today only), and "After-school check-in" under Planning › ⋯ More
     - a card on Home
   What it does:
     intro (and how yesterday went)  ->  seven questions (a PAUSE step comes after question 4 when there is an urge, with your own 10-10-10)
     ->  your afternoon plan: a reset, each priority with a meaningful break between, a wrap-up, and if-then lines for your triggers.
   Nothing reaches your tasks or the day's top three until you press "Make these today's top three" (and it has Undo).
   The 10-10-10 is written by you, once, and shown back to you when an urge comes up: JARVIS never assumes what it is.
   Saved in the plan's own storage (jarvisPlanCheckins), so it is backed up with the rest of the planner. An unfinished check-in is
   kept only for this browser session, so closing the sheet by accident does not lose it.
   ========================================================================== */

(function () {
  "use strict";

  const L = window.JarvisCheckinLogic, A = window.JarvisPlanApp, C = window.JarvisCalendarLogic, D = window.JarvisDayPlannerLogic;
  if (!L || !A || !A.openSheet) return;
  const DRAFT_KEY = "jarvisCheckinDraft";
  let ck = null;

  function $(id) { return document.getElementById(id); }
  function esc(s) { return A.esc(String(s === null || s === undefined ? "" : s)); }
  function core() { return window.JarvisCore; }
  function store() { const S = window.JarvisPlanStore; if (S && S.init) S.init(); return S || null; }
  function habits() { return window.JarvisHabits && window.JarvisHabits.getTasks ? window.JarvisHabits : null; }
  function tasksNow() { const h = habits(); return h ? h.getTasks() : []; }
  function toast(text) { try { core().showToast(text); } catch (e) { /* no toast available */ } }
  function failed() { const S = store(); toast((S && S.error && S.error()) || "That could not be saved."); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function timeText(min) { const m = Math.max(0, Math.min(1439, Math.round(min))), t = pad(Math.floor(m / 60)) + ":" + pad(m % 60); return C && C.timeLabel ? C.timeLabel(t) : t; }
  function dateText(d, long) { try { return C.fmtDate(d, long ? { weekday: "long", month: "long", day: "numeric" } : { weekday: "short", month: "short", day: "numeric" }); } catch (e) { return d; } }
  function clock() {
    try {
      const cal = window.JarvisCalendar;
      if (C && cal && cal.zone) { const w = C.instantToWall(Date.now(), cal.zone()); return { today: w.date, nowMin: C.minutesOf(w.time) }; }
    } catch (e) { /* the device clock is used */ }
    const n = new Date();
    return { today: core() && core().todayISODate ? core().todayISODate() : n.toISOString().slice(0, 10), nowMin: n.getHours() * 60 + n.getMinutes() };
  }
  // The minutes still free today on your calendar (from now to the end of the planner's day), or null when that can't be told.
  function freeMinutes(today, nowMin) {
    try {
      const cal = window.JarvisCalendar, P = window.JarvisCalPlanner;
      if (!cal || !cal.planItems || !P || !P.dayWindow || !D) return null;
      const win = P.dayWindow();
      if (!win || nowMin >= win.end) return null;
      const items = cal.planItems(today, today).filter(function (it) { return it.date <= today && (it.endDate || it.date) >= today; });
      const tl = D.timeline({ date: today, items: items, window: win, nowMin: nowMin, today: today });
      return typeof tl.freeMin === "number" ? tl.freeMin : null;
    } catch (e) { return null; }
  }

  /* ---------------- an unfinished check-in is kept for this session only ---------------- */

  function saveDraft() { try { if (ck && ck.mode === "step") window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ date: ck.today, step: ck.step, a: ck.a })); } catch (e) { /* it just isn't kept */ } }
  function loadDraft(today) { try { const v = JSON.parse(window.sessionStorage.getItem(DRAFT_KEY) || "null"); if (v && v.date === today && L.STEPS.indexOf(v.step) !== -1 && v.a && typeof v.a === "object") return v; } catch (e) { /* none */ } return null; }
  function clearDraft() { try { window.sessionStorage.removeItem(DRAFT_KEY); } catch (e) { /* nothing to clear */ } }

  /* ---------------- small pieces ---------------- */

  function tiles(name, legend, table, value, o) {
    o = o || {};
    return '<fieldset class="ci-fs"><legend class="' + (o.show ? "ci-legend" : "visually-hidden") + '">' + esc(legend) + '</legend><div class="ci-tiles ' + (o.cls || "") + '">' +
      table.map(function (r) {
        const id = "ci_" + name + "_" + r[0];
        return '<label class="ci-tile" for="' + id + '"><input type="radio" id="' + id + '" name="ci_' + name + '" value="' + esc(r[0]) + '"' + (String(value) === String(r[0]) ? " checked" : "") + '><span>' + esc(r[1]) + '</span></label>';
      }).join("") + '</div></fieldset>';
  }
  function noteField(id, label, value) {
    return '<div class="form-row"><label for="' + id + '">' + esc(label) + '</label><textarea id="' + id + '" rows="2" maxlength="' + L.MAX.note + '">' + esc(value || "") + '</textarea></div>';
  }
  function val(root, sel) { const e = root.querySelector(sel); return e ? e.value : ""; }
  function radio(root, name) { const e = root.querySelector('input[name="' + name + '"]:checked'); return e ? e.value : ""; }
  function labelOf(table, id) { return L.labelOf(table, id); }

  /* ---------------- the screens ---------------- */

  function titleFor() {
    if (!ck) return "After-school check-in";
    if (ck.mode === "plan" && ck.view && ck.view !== ck.today) return "Check-in · " + dateText(ck.view);
    if (ck.mode === "history") return "Check-in history";
    return "After-school check-in";
  }
  function methodNow() { const S = store(); return S ? L.method(S.all("checkins")) : ""; }

  function introHtml() {
    const S = store(), recs = S ? S.all("checkins") : [], c = clock(), recap = L.recap(recs, c.today, tasksNow()), sum = L.summary(recs, c.today, tasksNow());
    let h = '<h3 class="ci-q" tabindex="-1">Five minutes. Seven questions.</h3>' +
      '<p class="ci-soft">I will ask one at a time, then build a simple plan for the rest of today that balances rest, responsibilities and self-control. Nothing is added to your tasks unless you say so.</p>' +
      '<p class="ci-soft">' + esc(L.BREAK_TEXT) + '</p>';
    if (ck.redo) h += '<p class="ci-note" role="status">Doing it again replaces today’s check-in. Your tasks stay as they are.</p>';
    if (ck.gone) h += '<p class="ci-note" role="status">Today’s check-in was deleted. <button type="button" class="ci-link" data-sheet-act="ci-undo-delete">Undo</button></p>';
    if (recap) h += '<div class="ci-recap"><h4 class="ci-h4">How ' + esc(dateText(recap.date)) + ' went</h4><ul class="ci-recap-list">' + recap.items.map(function (x) { return '<li class="' + (x.done ? "is-done" : "") + '"><span aria-hidden="true">' + (x.done ? "✓" : "○") + '</span> ' + esc(x.text) + '<span class="visually-hidden">' + (x.done ? " (done)" : " (not done)") + '</span></li>'; }).join("") + '</ul><p class="ci-soft">' + esc(recap.line) + '</p></div>';
    if (sum.shown.length) h += '<p class="ci-soft">You checked in on ' + sum.daysOf7 + ' of the last 7 days.</p>';
    h += '<p class="ci-soft ci-fine">Saved with the rest of your JARVIS data. If you are signed in, it is backed up to your account like your tasks. You can delete any check-in.</p>' +
      '<div class="ci-nav"><button type="button" class="btn btn-primary" data-sheet-act="ci-start">Start the check-in</button>' + (sum.shown.length ? '<button type="button" class="btn btn-secondary" data-sheet-act="ci-history">History and my 10-10-10</button>' : "") + '</div>';
    return h;
  }

  function progressHtml() {
    const n = L.numberOf(ck.step, ck.a), shown = n || L.numberOf("urge", ck.a);
    return '<div class="ci-prog"><span class="ci-prog-t">' + (n ? "Question " + n + " of 7" : "A pause, before question 5") + '</span><span class="ci-bar" role="progressbar" aria-label="Check-in progress" aria-valuemin="0" aria-valuemax="7" aria-valuenow="' + shown + '"><span style="width:' + Math.round(shown / 7 * 100) + '%"></span></span></div>';
  }
  function questionHtml(text) { return '<h3 class="ci-q" id="ciQ" tabindex="-1">' + esc(text) + '</h3>'; }

  function stepBody() {
    const a = ck.a, s = ck.step;
    if (s === "school") return questionHtml(L.ASK.school) + tiles("school", L.ASK.school, L.SCHOOL, a.school.rating, { cls: "ci-tiles-5" }) + noteField("ci_note", "Anything you want to remember about it? (optional)", a.school.note);
    if (s === "feeling") return questionHtml(L.ASK.feeling) + tiles("mental", "Mentally", L.MENTAL, a.feeling.mental, { show: true, cls: "ci-tiles-5" }) + tiles("physical", "Physically", L.PHYSICAL, a.feeling.physical, { show: true, cls: "ci-tiles-5" }) + noteField("ci_note", "Anything else? (optional)", a.feeling.note);
    if (s === "stress") {
      const nums = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(function (n) { return [n, String(n)]; });
      return questionHtml(L.ASK.stress) + tiles("stress", L.ASK.stress, nums, a.stress === null ? "" : a.stress, { cls: "ci-tiles-10" }) + '<p class="ci-scale"><span>1 = calm</span><span>10 = as stressed as I get</span></p>' + '';
    }
    if (s === "urge") {
      const some = a.urge.level === "some" || a.urge.level === "strong";
      return questionHtml(L.ASK.urge) + tiles("urge", L.ASK.urge, L.URGE, a.urge.level, { cls: "ci-tiles-1" }) +
        (some ? tiles("urgefor", "What is it mostly for? (optional)", L.URGE_FOR, a.urge.for, { show: true, cls: "ci-tiles-3" }) + noteField("ci_note", "Anything you want to say about it? (optional)", a.urge.note) : "");
    }
    if (s === "pause") {
      const m = methodNow(), script = L.pauseScript(m), editing = !m || ck.editMethod, shownMethod = typeof ck.methodDraft === "string" ? ck.methodDraft : m;
      return questionHtml(L.ASK.pause) + '<p class="ci-soft">' + esc(script.lines[0]) + '</p><p class="ci-soft">' + esc(script.lines[1]) + '</p>' +
        '<div class="ci-method"><h4 class="ci-h4">Your 10-10-10</h4>' + (editing
          ? '<div class="form-row"><label for="ci_method">Write your 10-10-10 method, in your own words (once; it will be shown here every time)</label><textarea id="ci_method" rows="4" maxlength="' + L.MAX.method + '">' + esc(shownMethod) + '</textarea></div>'
          : '<blockquote class="ci-method-t">' + esc(m) + '</blockquote><button type="button" class="ci-link" data-sheet-act="ci-edit-method">Change my 10-10-10</button>') + '</div>' +
        '<p class="ci-soft">' + esc(script.lines[3]) + '</p>' +
        tiles("decide", "Now decide on purpose", L.DECIDE, a.pause.decision, { show: true, cls: "ci-tiles-1" }) +
        '<div class="form-row' + (a.pause.decision === "choose" ? "" : " hidden") + '" data-ci-choose><label for="ci_choose">What are you choosing?</label><input type="text" id="ci_choose" maxlength="' + L.MAX.decision + '" value="' + esc(a.pause.text) + '" autocomplete="off"></div>';
    }
    if (s === "triggers") {
      const S = store(), sug = L.triggerSuggestions(S ? S.all("checkins") : [], 6).filter(function (t) { return a.triggers.map(function (x) { return x.toLowerCase(); }).indexOf(t.toLowerCase()) === -1; });
      return questionHtml(L.ASK.triggers) + '<p class="ci-soft">Name the people, places, apps, times or feelings that pull you off track. It is fine to name none.</p>' +
        (a.triggers.length ? '<ul class="ci-chips" aria-label="Your triggers for this afternoon">' + a.triggers.map(function (t, i) { return '<li class="ci-chip">' + esc(t) + '<button type="button" class="ci-chip-x" data-sheet-act="ci-trig-del" data-i="' + i + '" aria-label="Remove ' + esc(t) + '">×</button></li>'; }).join("") + '</ul>' : "") +
        (sug.length ? '<p class="ci-soft ci-fine">You have named these before:</p><div class="ci-sugs">' + sug.map(function (t) { return '<button type="button" class="ov-chip" data-sheet-act="ci-trig-add" data-t="' + esc(t) + '">+ ' + esc(t) + '</button>'; }).join("") + '</div>' : "") +
        (a.triggers.length < L.MAX.triggers ? '<div class="ci-add"><div class="form-row"><label for="ci_trig_new">Add a trigger</label><input type="text" id="ci_trig_new" maxlength="' + L.MAX.trigger + '" placeholder="e.g. a certain app, a place, a person, a time of day" autocomplete="off"></div><button type="button" class="btn btn-secondary" data-sheet-act="ci-trig-new">Add</button></div>' : '<p class="ci-soft ci-fine">That is five, which is plenty to watch for.</p>');
    }
    if (s === "reset") return questionHtml(L.ASK.reset) + '<p class="ci-soft">Pick the one that would actually help.</p>' + tiles("reset", L.ASK.reset, L.RESETS.map(function (r) { return [r[0], r[1]]; }), a.reset.choice, { cls: "ci-tiles-2" }) +
      '<div class="form-row"><label for="ci_reset_text">' + (a.reset.choice === "other" ? "What is it?" : "Anything specific? (optional)") + '</label><input type="text" id="ci_reset_text" maxlength="' + L.MAX.resetText + '" value="' + esc(a.reset.text) + '" autocomplete="off"></div>';
    if (s === "priorities") {
      const rows = [0, 1, 2].map(function (i) { const p = a.priorities[i] || { text: "", taskId: "" }; return '<div class="form-row"><label for="ci_p' + i + '">Priority ' + (i + 1) + (i === 0 ? "" : " (optional)") + '</label><input type="text" id="ci_p' + i + '" maxlength="' + L.MAX.priority + '" value="' + esc(p.text) + '" data-task="' + esc(p.taskId || "") + '" autocomplete="off"></div>'; }).join("");
      const open = tasksNow().filter(function (t) { return t && !t.deletedAt && !t.completed && t.date === ck.today && !t.habitId; }).slice(0, 8);
      return questionHtml(L.ASK.priorities) + '<p class="ci-soft">One clear priority is a fine plan. Three is the most.</p>' + rows +
        (open.length ? '<p class="ci-soft ci-fine">Or pick from today’s tasks:</p><div class="ci-sugs">' + open.map(function (t) { return '<button type="button" class="ov-chip" data-sheet-act="ci-pick" data-id="' + esc(t.id) + '">' + esc(t.text) + '</button>'; }).join("") + '</div>' : "");
    }
    return "";
  }
  function stepScreen() {
    const order = L.stepsFor(ck.a), i = order.indexOf(ck.step), last = i === order.length - 1;
    return progressHtml() + (ck.note ? '<p class="ci-note" role="status">' + esc(ck.note) + '</p>' : "") + (ck.ack ? '<p class="ci-ack" role="status">' + esc(ck.ack) + '</p>' : "") +
      '<div class="ci-step">' + stepBody() + '</div>' + (ck.error ? '<p class="sp-err" role="alert">' + esc(ck.error) + '</p>' : "") +
      '<div class="ci-nav"><button type="button" class="btn btn-secondary" data-sheet-act="ci-back">Back</button><button type="button" class="btn btn-primary" data-sheet-act="ci-next">' + (last ? "Make my plan" : "Next") + '</button></div>';
  }

  /* ---------------- the plan ---------------- */

  function tagsOf(it) { return (it.bonus ? '<span class="ci-tag">if time allows</span>' : "") + (!it.must && it.type === "work" && !it.bonus ? '<span class="ci-tag">if I have energy</span>' : ""); }
  function planScreen() {
    const S = store(), recs = S ? S.all("checkins") : [], date = ck.view || ck.today, rec = L.forDate(recs, date);
    if (!rec) return '<p class="ci-soft">That check-in is not there any more.</p><div class="ci-nav"><button type="button" class="btn btn-secondary" data-sheet-act="ci-history">Back to history</button></div>';
    const a = rec.answers, plan = rec.plan || { items: [], guardrails: [], notes: [] }, f = L.flags(a), tasks = tasksNow(), ro = !!ck.view && ck.view !== ck.today;
    let h = '<h3 class="ci-q" tabindex="-1">' + (ro ? "That afternoon’s plan" : "Your afternoon plan") + '</h3>' +
      '<p class="ci-heard">School: ' + esc(labelOf(L.SCHOOL, a.school.rating)) + ' · Mind: ' + esc(labelOf(L.MENTAL, a.feeling.mental)) + ' · Body: ' + esc(labelOf(L.PHYSICAL, a.feeling.physical)) + ' · Stress ' + esc(a.stress) + '/10' + (f.urge ? ' · Urge: ' + (a.urge.level === "strong" ? "strong" : "a little") : "") + '</p>';
    if (f.urge && a.pause.decision) h += '<p class="ci-decision"><strong>Your decision:</strong> ' + esc(labelOf(L.DECIDE, a.pause.decision).replace(/:$/, "")) + (a.pause.decision === "choose" ? " " + esc(a.pause.text) : "") + '</p>';
    (plan.notes || []).forEach(function (n) { h += '<p class="ci-note">' + esc(n) + '</p>'; });
    if (f.reachOut) h += '<p class="ci-note ci-care">' + esc(L.REACH_OUT_TEXT) + '</p>';
    h += '<ol class="ci-plan">' + (plan.items || []).map(function (it) {
      const done = L.itemDone(rec, it, tasks), when = typeof it.start === "number" ? '<span class="ci-time">' + esc(timeText(it.start) + " – " + timeText(it.end)) + '</span> ' : "";
      return '<li class="ci-item ci-item-' + esc(it.type) + (done ? " is-done" : "") + '"><label><input type="checkbox" data-ci-done="' + esc(it.id) + '"' + (done ? " checked" : "") + (ro ? " disabled" : "") + '><span class="ci-item-b">' + when + '<strong class="ci-item-t">' + esc(it.title) + '</strong> <span class="ci-min">' + esc(it.minutes) + ' min</span> ' + tagsOf(it) + (it.why ? '<span class="ci-why">' + esc(it.why) + '</span>' : "") + '</span></label></li>';
    }).join("") + '</ol>';
    if ((plan.guardrails || []).length) h += '<h4 class="ci-h4">Self-control</h4><ul class="ci-guard">' + plan.guardrails.map(function (g) { return '<li>' + esc(g) + '</li>'; }).join("") + '</ul>';
    h += '<p class="ci-fine">' + esc(plan.label || L.PLAN_NOTE) + '</p>';
    if (ro) return h + '<div class="ci-nav"><button type="button" class="btn btn-secondary" data-sheet-act="ci-history">Back to history</button></div>';
    // the day's top three (only with approval)
    const linked = (rec.answers.priorities || []).length && rec.answers.priorities.every(function (p) { return p.taskId && tasks.some(function (t) { return t.id === p.taskId; }); });
    if (ck.undo) h += '<p class="ci-note" role="status">Added to today. <button type="button" class="ci-link" data-sheet-act="ci-undo-top">Undo</button></p>';
    else if (!linked) {
      let replaces = "";
      try { const cur = D.topItems(D.view(S.all("days"), ck.today), tasks).filter(function (x) { return !x.empty; }); if (cur.length) replaces = '<p class="ci-fine">Today’s top three now: ' + esc(cur.map(function (x) { return x.text; }).join("; ")) + '. Making these the top three replaces the first ' + Math.min(cur.length, rec.answers.priorities.length) + ' of those.</p>'; } catch (e) { replaces = ""; }
      h += replaces + '<div class="ci-nav"><button type="button" class="btn btn-primary" data-sheet-act="ci-top">Make these today’s top three</button></div><p class="ci-fine">This puts your priorities on today’s list as tasks (an existing task is reused, never copied).</p>';
    } else h += '<p class="ci-note">These are today’s top priorities in your Planning.</p>';
    h += '<div class="ci-nav ci-nav-end"><button type="button" class="btn btn-secondary" data-sheet-act="ci-done-close">Done</button><button type="button" class="btn btn-secondary" data-sheet-act="ci-again">Do it again</button><button type="button" class="btn btn-secondary" data-sheet-act="ci-history">History</button></div>' +
      '<p class="ci-fine"><button type="button" class="ci-link ci-danger" data-sheet-act="ci-delete">Delete this check-in</button></p>';
    return h;
  }

  /* ---------------- history and my 10-10-10 ---------------- */

  function historyScreen() {
    const S = store(), recs = S ? S.all("checkins") : [], c = clock(), sum = L.summary(recs, c.today, tasksNow()), m = methodNow();
    let h = '<h3 class="ci-q" tabindex="-1">Your check-ins</h3><p class="ci-soft">' + (sum.shown.length ? "You checked in on " + sum.daysOf7 + " of the last 7 days." : "No check-ins yet.") + ' There is no score here. It is only a record you can learn from.</p>';
    if (ck.removed) h += '<p class="ci-note" role="status">Deleted. <button type="button" class="ci-link" data-sheet-act="ci-undo-hist">Undo</button></p>';
    if (sum.shown.length) h += '<ul class="ci-hist">' + sum.shown.map(function (x) {
      const urge = x.urge === "none" ? "no urge" : x.urge === "some" ? "a little urge" : x.urge === "strong" ? "a strong urge" : "";
      return '<li class="ci-hist-i"><div class="ci-hist-t"><strong>' + esc(dateText(x.date)) + '</strong><span class="ci-fine">' + esc("School " + (labelOf(L.SCHOOL, x.school) || "–").toLowerCase() + " · stress " + (x.stress === null ? "–" : x.stress + "/10") + (urge ? " · " + urge : "") + (x.total ? " · " + x.done + " of " + x.total + " priorities done" : "")) + '</span></div>' +
        '<div class="ci-hist-b"><button type="button" class="btn btn-secondary" data-sheet-act="ci-view" data-date="' + esc(x.date) + '" aria-label="View the check-in from ' + esc(dateText(x.date)) + '">View</button><button type="button" class="btn btn-secondary" data-sheet-act="ci-hist-del" data-id="' + esc(x.id) + '" aria-label="Delete the check-in from ' + esc(dateText(x.date)) + '">Delete</button></div></li>';
    }).join("") + '</ul>';
    h += '<div class="ci-method"><h4 class="ci-h4">My 10-10-10</h4><div class="form-row"><label for="ci_method">Your method, in your own words. It is shown to you whenever an urge comes up.</label><textarea id="ci_method" rows="4" maxlength="' + L.MAX.method + '">' + esc(m) + '</textarea></div>' +
      '<button type="button" class="btn btn-secondary" data-sheet-act="ci-save-method">Save my 10-10-10</button></div>' +
      '<div class="ci-nav"><button type="button" class="btn btn-secondary" data-sheet-act="ci-back-home">Back</button></div>';
    return h;
  }

  /* ---------------- drawing and moving ---------------- */

  function draw(root, o) {
    const body = root.querySelector("[data-ck-body]"); if (!body || !ck) return;
    body.innerHTML = ck.mode === "intro" ? introHtml() : ck.mode === "step" ? stepScreen() : ck.mode === "plan" ? planScreen() : historyScreen();
    const t = root.querySelector("#spSheetTitle"); if (t) t.textContent = titleFor();
    if (!(o && o.keep)) {
      const sheet = root.querySelector(".sp-sheet"); if (sheet) sheet.scrollTop = 0;
      const q = body.querySelector(".ci-q"); if (q) q.focus({ preventScroll: true });
    }
  }
  function collect(root) {
    if (!ck || ck.mode !== "step") return;
    const a = ck.a, s = ck.step;
    if (s === "school") { a.school.rating = radio(root, "ci_school"); a.school.note = val(root, "#ci_note"); }
    else if (s === "feeling") { a.feeling.mental = radio(root, "ci_mental"); a.feeling.physical = radio(root, "ci_physical"); a.feeling.note = val(root, "#ci_note"); }
    else if (s === "stress") { const v = radio(root, "ci_stress"); a.stress = v === "" ? null : Number(v); }
    else if (s === "urge") { a.urge.level = radio(root, "ci_urge"); if (root.querySelector('input[name="ci_urgefor"]')) { a.urge.for = radio(root, "ci_urgefor"); a.urge.note = val(root, "#ci_note"); } else { a.urge.for = ""; } }
    else if (s === "pause") { a.pause.decision = radio(root, "ci_decide"); a.pause.text = val(root, "#ci_choose"); const m = root.querySelector("#ci_method"); if (m) ck.methodDraft = m.value; }
    else if (s === "reset") { a.reset.choice = radio(root, "ci_reset"); a.reset.text = val(root, "#ci_reset_text"); }
    else if (s === "priorities") {
      a.priorities = [0, 1, 2].map(function (i) { const e = root.querySelector("#ci_p" + i); return e ? { text: e.value, taskId: e.getAttribute("data-task") || "" } : { text: "", taskId: "" }; });
      // a task id only stays when the words are still the task's
      const ts = tasksNow();
      a.priorities.forEach(function (p) { if (p.taskId) { const t = ts.filter(function (x) { return x.id === p.taskId; })[0]; if (!t || String(t.text).trim() !== p.text.trim()) p.taskId = ""; } });
    }
    // a pending trigger typed but not yet added is added when you move on
    if (s === "triggers") { const e = root.querySelector("#ci_trig_new"); if (e && e.value.trim() && a.triggers.length < L.MAX.triggers) { a.triggers.push(e.value.trim()); a.triggers = L.clean({ triggers: a.triggers }).triggers; e.value = ""; } }
  }
  function saveMethodFrom(root) {
    const e = root.querySelector("#ci_method"); if (!e) return true;
    const S = store(); if (!S) return false;
    if (e.value.trim() === methodNow()) return true;
    const r = L.setMethod(S.all("checkins"), e.value, {});
    if (!r.ok || !S.replace("checkins", r.records)) { failed(); return false; }
    return true;
  }
  function next(root) {
    collect(root);
    const step = ck.step, v = L.validate(ck.a, step);
    if (!v.ok) { ck.error = v.error; draw(root, { keep: true }); const bad = root.querySelector(".ci-step input, .ci-step textarea"); if (bad) bad.focus({ preventScroll: true }); return; }
    if (step === "pause" && !saveMethodFrom(root)) return;
    ck.error = ""; ck.note = ""; ck.editMethod = false; ck.methodDraft = undefined;
    ck.ack = L.acknowledge(step, ck.a);
    const order = L.stepsFor(ck.a), i = order.indexOf(step);
    if (i === order.length - 1) { finish(root); return; }
    ck.step = order[i + 1]; saveDraft(); draw(root);
  }
  function back(root) {
    collect(root);
    const order = L.stepsFor(ck.a), i = order.indexOf(ck.step);
    ck.error = ""; ck.note = ""; ck.ack = ""; ck.editMethod = false;
    if (i <= 0) { ck.mode = "intro"; saveDraft(); draw(root); return; }
    ck.step = order[i - 1]; saveDraft(); draw(root);
  }
  function finish(root) {
    const S = store(); if (!S) return;
    const a = L.clean(ck.a); if (!L.flags(a).urge) a.pause = { decision: "", text: "" };
    const c = clock(), startMin = Math.min(1435, Math.ceil(c.nowMin / 5) * 5), free = freeMinutes(c.today, c.nowMin);
    const plan = L.buildPlan(a, { startMin: startMin, freeMin: free });
    const r = L.save(S.all("checkins"), ck.today, a, plan, {});
    if (!r.ok) { ck.error = r.error; draw(root, { keep: true }); return; }
    if (!S.replace("checkins", r.records)) { ck.error = "That could not be saved. Your answers are still here."; failed(); draw(root, { keep: true }); return; }
    clearDraft(); ck.mode = "plan"; ck.ack = ""; ck.error = ""; ck.undo = null; ck.redo = false; ck.view = "";
    draw(root);
  }

  /* ---------------- acting on the plan ---------------- */

  function toggleItem(root, id, on) {
    const S = store(), recs = S.all("checkins"), rec = L.forDate(recs, ck.today); if (!rec) return;
    const item = (rec.plan.items || []).filter(function (x) { return x.id === id; })[0]; if (!item) return;
    const h = habits(), linked = item.taskId && h && h.getTasks().some(function (t) { return t.id === item.taskId; });
    if (linked) h.commitTasks(h.getTasks().map(function (t) { return t.id === item.taskId ? Object.assign({}, t, { completed: !!on }) : t; }));
    else { const r = L.setDone(recs, ck.today, id, !!on, {}); if (!r.ok || !S.replace("checkins", r.records)) { failed(); } }
    draw(root, { keep: true });
    const again = root.querySelector('[data-ci-done="' + id + '"]'); if (again) again.focus({ preventScroll: true });
  }
  function makeTopThree(root) {
    const S = store(), h = habits(); if (!S || !h || !D) return;
    const today = ck.today, prevCheckins = S.all("checkins"), prevDays = S.all("days"), rec = L.forDate(prevCheckins, today); if (!rec) return;
    const created = [], map = {}, open = h.getTasks().filter(function (t) { return t && !t.deletedAt && !t.completed && t.date === today; });
    rec.answers.priorities.forEach(function (p, i) {
      let id = p.taskId && h.getTasks().some(function (t) { return t.id === p.taskId; }) ? p.taskId : "";
      if (!id) { const m = open.filter(function (t) { return String(t.text).trim().toLowerCase() === p.text.toLowerCase(); })[0]; if (m) id = m.id; }
      if (!id) { const t = h.addTask({ text: p.text, date: today, priority: "medium", kind: "scheduled" }); if (t) { id = t.id; created.push(t.id); } }
      if (id) map["p" + (i + 1)] = id;
    });
    const undoTasks = function () { if (created.length) h.commitTasks(h.getTasks().filter(function (t) { return created.indexOf(t.id) === -1; })); };
    // the slots being filled are emptied first (one task can only be one of the three), then filled in order
    let days = prevDays; const n = rec.answers.priorities.length;
    for (let i = 0; i < n; i++) { const r = D.update(days, today, { type: "top", index: i, taskId: "", text: "" }, {}); if (r.ok) days = r.records; }
    L.topChanges(rec.answers.priorities).forEach(function (c) { const tid = map["p" + (c.index + 1)]; if (!tid) return; const r = D.update(days, today, { type: "top", index: c.index, taskId: tid, text: c.text }, {}); if (r.ok) days = r.records; });
    if (!S.replace("days", days)) { undoTasks(); failed(); return; }
    const lk = L.linkTasks(S.all("checkins"), today, map, {});
    if (lk.ok) S.replace("checkins", lk.records);
    ck.undo = { created: created, prevDays: prevDays, prevCheckins: prevCheckins };
    draw(root); toast("Added to today.");
  }
  function undoTop(root) {
    const S = store(), h = habits(), u = ck && ck.undo; if (!S || !u) return;
    S.replace("days", u.prevDays); S.replace("checkins", u.prevCheckins);
    if (h && u.created.length) h.commitTasks(h.getTasks().filter(function (t) { return u.created.indexOf(t.id) === -1; }));
    ck.undo = null; draw(root);
  }
  function removeRecord(root, id, fromHistory) {
    const S = store(), r = L.remove(S.all("checkins"), id, {});
    if (!r.ok || !S.replace("checkins", r.records)) { failed(); return; }
    ck.lastRemoved = id; ck.undo = null;
    if (fromHistory) { ck.removed = true; ck.mode = "history"; } else { ck.gone = true; ck.mode = "intro"; ck.a = L.blank(); ck.step = "school"; }
    draw(root);
  }
  function restoreRecord(root) {
    const S = store(), id = ck && ck.lastRemoved; if (!S || !id) return;
    const r = L.restore(S.all("checkins"), id, {});
    if (!r.ok || !S.replace("checkins", r.records)) { failed(); return; }
    const wasGone = ck.gone;
    ck.lastRemoved = ""; ck.gone = false; ck.removed = false;
    if (wasGone && L.forDate(S.all("checkins"), ck.today)) ck.mode = "plan";           // deleted from the plan: it comes back to the plan; deleted from the history: it stays there
    draw(root);
  }

  /* ---------------- the sheet ---------------- */

  function open(o) {
    const S = store();
    if (!S || !A.openSheet) { toast("The check-in is not ready yet."); return; }
    const c = clock(), rec = L.forDate(S.all("checkins"), c.today);
    ck = { today: c.today, a: L.blank(), step: "school", mode: rec ? "plan" : "intro", error: "", note: "", ack: "", undo: null, editMethod: false, redo: false, gone: false, removed: false, view: "", lastRemoved: "" };
    if (!rec) { const d = loadDraft(c.today); if (d) { ck.a = L.clean(d.a); ck.step = d.step; ck.mode = "step"; ck.note = "Picked up where you left off."; } }
    A.openSheet({
      title: titleFor(), body: '<div class="ci" data-ck-body></div>', submit: "",
      onOpen: function (root) {
        draw(root);
        root.addEventListener("keydown", function (e) {
          if (!ck || e.key !== "Enter" || !e.target || e.target.tagName !== "INPUT" || e.target.type !== "text") return;
          e.preventDefault();
          if (e.target.id === "ci_trig_new") { collect(root); draw(root, { keep: true }); const f = root.querySelector("#ci_trig_new"); if (f) f.focus(); return; }
          if (ck.mode === "step") next(root);
        });
      },
      onChange: function (el, root) {
        if (!ck) return;
        if (el.matches && el.matches("[data-ci-done]")) { toggleItem(root, el.getAttribute("data-ci-done"), el.checked); return; }
        if (ck.mode !== "step") return;
        if (el.name === "ci_urge") { collect(root); draw(root, { keep: true }); const f = root.querySelector('input[name="ci_urge"]:checked'); if (f) f.focus({ preventScroll: true }); return; }
        if (el.name === "ci_decide") { const w = root.querySelector("[data-ci-choose]"); if (w) w.classList.toggle("hidden", el.value !== "choose"); if (el.value === "choose") { const f = root.querySelector("#ci_choose"); if (f) f.focus(); } return; }
        if (el.name === "ci_reset") { const l = root.querySelector('label[for="ci_reset_text"]'); if (l) l.textContent = el.value === "other" ? "What is it?" : "Anything specific? (optional)"; }
      },
      onAct: function (act, el, root) {
        if (!ck) return;
        if (act === "ci-start") { ck.mode = "step"; ck.step = "school"; ck.gone = false; ck.redo = false; saveDraft(); draw(root); }
        else if (act === "ci-next") next(root);
        else if (act === "ci-back") back(root);
        else if (act === "ci-history") { ck.mode = "history"; ck.view = ""; ck.removed = false; draw(root); }
        else if (act === "ci-back-home") { const S2 = store(); ck.removed = false; ck.mode = L.forDate(S2.all("checkins"), ck.today) ? "plan" : "intro"; ck.view = ""; draw(root); }
        else if (act === "ci-view") { ck.view = el.getAttribute("data-date"); ck.mode = "plan"; draw(root); }
        else if (act === "ci-trig-add") { collect(root); const t = el.getAttribute("data-t"); ck.a.triggers = L.clean({ triggers: ck.a.triggers.concat([t]) }).triggers; draw(root, { keep: true }); const f = root.querySelector("#ci_trig_new"); if (f) f.focus(); }
        else if (act === "ci-trig-new") { collect(root); draw(root, { keep: true }); const f = root.querySelector("#ci_trig_new"); if (f) f.focus(); }
        else if (act === "ci-trig-del") { collect(root); ck.a.triggers.splice(Number(el.getAttribute("data-i")), 1); draw(root, { keep: true }); const f = root.querySelector("#ci_trig_new") || root.querySelector(".ci-nav .btn-primary"); if (f) f.focus(); }
        else if (act === "ci-pick") {
          collect(root); const t = tasksNow().filter(function (x) { return x.id === el.getAttribute("data-id"); })[0]; if (!t) return;
          const at = [0, 1, 2].filter(function (i) { return !(ck.a.priorities[i] && ck.a.priorities[i].text.trim()); })[0];
          if (at === undefined) { toast("That is three already."); return; }
          while (ck.a.priorities.length <= at) ck.a.priorities.push({ text: "", taskId: "" });
          ck.a.priorities[at] = { text: t.text, taskId: t.id }; draw(root, { keep: true }); const f = root.querySelector("#ci_p" + at); if (f) f.focus();
        }
        else if (act === "ci-edit-method") { ck.editMethod = true; collect(root); draw(root, { keep: true }); const f = root.querySelector("#ci_method"); if (f) f.focus(); }
        else if (act === "ci-save-method") { if (saveMethodFrom(root)) toast("Saved."); }
        else if (act === "ci-top") makeTopThree(root);
        else if (act === "ci-undo-top") undoTop(root);
        else if (act === "ci-again") { ck.mode = "intro"; ck.redo = true; ck.a = L.blank(); ck.step = "school"; ck.undo = null; draw(root); }
        else if (act === "ci-delete") { const rec = L.forDate(store().all("checkins"), ck.today); if (rec) removeRecord(root, rec.id, false); }
        else if (act === "ci-hist-del") removeRecord(root, el.getAttribute("data-id"), true);
        else if (act === "ci-undo-delete" || act === "ci-undo-hist") restoreRecord(root);
        else if (act === "ci-done-close") A.closeSheet();
      },
      onClose: function () { saveDraft(); ck = null; refresh(); }
    });
  }

  /* ---------------- where it starts ---------------- */

  function statusLine() {
    const S = store(); if (!S) return { text: "", button: "Start" };
    const c = clock(), recs = S.all("checkins"), rec = L.forDate(recs, c.today);
    if (rec) {
      const p = L.prioritiesOf(rec, tasksNow());
      return { text: "Checked in" + (rec.at ? " at " + new Date(rec.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "") + " · stress " + rec.answers.stress + "/10" + (p.total ? " · " + p.done + " of " + p.total + " priorities done" : ""), button: "Open my plan", done: true };
    }
    const recap = L.recap(recs, c.today, tasksNow());
    return { text: recap ? "Last time (" + dateText(recap.date) + "): " + recap.line : "Five minutes to check in, then a simple plan for the afternoon.", button: "Start check-in", done: false };
  }
  // The slim strip at the top of Planning › Daily (today only).
  function stripHtml(date) {
    if (!L || date !== clock().today) return "";
    const s = statusLine();
    return '<div class="ci-strip' + (s.done ? " is-done" : "") + '" role="group" aria-label="After-school check-in"><div class="ci-strip-t"><strong>After-school check-in</strong><span class="ci-strip-s">' + esc(s.text) + '</span></div><button type="button" class="btn btn-secondary" data-ci="open">' + esc(s.button) + '</button></div>';
  }
  function renderHome() {
    const body = $("hmCheckinBody"), btn = $("hmCheckinBtn"); if (!body) return;
    const s = statusLine();
    body.textContent = s.text;
    if (btn) btn.textContent = s.button;
  }
  function refresh() { try { renderHome(); } catch (e) { /* Home is drawn again next time */ } }

  document.addEventListener("click", function (e) {
    const b = e.target.closest ? e.target.closest("[data-ci]") : null; if (!b) return;
    if (b.getAttribute("data-ci") === "open") { e.preventDefault(); open(); }
  });
  document.addEventListener("jarvis-tasks-changed", refresh);
  document.addEventListener("jarvis-ready-to-start", function () { window.setTimeout(refresh, 400); });
  document.addEventListener("visibilitychange", function () { if (!document.hidden) refresh(); });
  ["navBtnHome"].forEach(function (id) { const b = $(id); if (b) b.addEventListener("click", function () { window.setTimeout(refresh, 0); }); });
  try { const S = store(); if (S && S.subscribe) S.subscribe(function (kind) { if (kind === "checkins" || kind === "days") refresh(); }); } catch (e) { /* the plan is optional here */ }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { window.setTimeout(refresh, 0); }); else window.setTimeout(refresh, 0);

  window.JarvisCheckin = { open: open, stripHtml: stripHtml, refresh: refresh };
})();
