/* ==========================================================================
   JARVIS — AI planning: the screens around the engine (ai-core.js) and the review screen (ai-review-ui.js).

     Home and Planning: the "JARVIS" card: ask a question, plans that are ready to review, missed tasks.
     Goals:             "New goal with JARVIS" (type or speak a goal; it becomes a SMART goal you approve) and "How am I doing?".
     Calendar:          the Daily plan buttons: Generate my day, Adjust workload, Approve plan, Regenerate plan, and your locks.
     The assistant:     a chat that answers from your real saved goals, tasks, habits, reviews and calendar, and can propose changes.
     Automation Settings: which things JARVIS may prepare on its own, your protected times, what it has learned, and a connection test.

   Nothing here changes your data except through ai-core.js apply(), after you approve a proposal on the review screen.
   ========================================================================== */

(function () {
  "use strict";

  const R = window.JarvisAiRun, PL = window.JarvisPlanLogic;
  if (!R || !PL) return;

  function $(id) { return document.getElementById(id); }
  function core() { return window.JarvisCore; }
  function esc(s) { return core().escapeHtml(s); }
  function AI() { return window.JarvisAI; }
  function app() { return window.JarvisPlanApp || null; }
  function review() { return window.JarvisAIReview; }
  function today() { return core().todayISODate(); }
  function shortDate(d) { return /^\d{4}-\d{2}-\d{2}$/.test(d || "") ? new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }) : ""; }

  const QUICK = [
    "What should I work on right now?", "What is the most important thing I can do today?", "Am I on track to achieve my five-year goals?", "What should my goals be next month?",
    "Plan my week.", "Plan tomorrow.", "I have 30 minutes. What should I do?", "I am tired today. Adjust my schedule.", "What is preventing me from achieving my goals?", "How can I improve next week?"
  ];

  /* ---------------- notices ---------------- */

  function setupNotice() {
    const a = AI();
    if (!a.signedIn()) return "Sign in to JARVIS to use AI planning.";
    const s = a.settings();
    if (!s.master) return "JARVIS AI is switched off in Automation Settings.";
    const st = a.state();
    if (st.backend === "notSetup") return "AI isn't set up on your JARVIS server yet. Open Automation Settings to check the connection.";
    return "";
  }

  /* ---------------- Home and Planning card ---------------- */

  function kindLabel(r) {
    const i = r.input || {};
    if (r.kind === "monthly") return "Monthly plan for " + new Date((i.month || r.today.slice(0, 7)) + "-15T12:00:00Z").toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });
    if (r.kind === "weekly") { const W = window.JarvisPlanWeekLogic, d = i.weekStart || r.today; return "Weekly plan, week of " + shortDate(W && W.mondayOf ? W.mondayOf(d) : d); }
    if (r.kind === "daily") return "Plan for " + shortDate(i.date || r.today);
    if (r.kind === "breakdown") return "Plan for a goal";
    if (r.kind === "review") return "Review insights";
    if (r.kind === "reschedule") return "Suggestions for missed tasks";
    if (r.kind === "progress") return "Goal check-in";
    if (r.kind === "smart_goal") return "A SMART goal";
    return "Suggestions";
  }
  function overdueCount() {
    const a = AI(), st = a.readState(), t = today(), arch = {};
    st.links.forEach(function (l) { if (l && l.archived && !l.deletedAt) arch[l.id] = true; });
    return st.tasks.filter(function (x) { return x && !x.completed && x.date && x.date < t && x.kind !== "scheduled" && !x.habitId && !arch[x.id]; }).length;
  }
  /* ---------------- this week's goals (yours and JARVIS's) ---------------- */

  function aA() { return window.JarvisAiApply; }
  function pstore() { const P = window.JarvisPlanStore; if (P && P.init) P.init(); return P || null; }
  function weekStartToday() { const W = window.JarvisPlanWeekLogic; return W && W.mondayOf ? W.mondayOf(today()) : today(); }
  function parentName(st, g) {
    const n = g.parentId ? PL.liveNodes(st.nodes).filter(function (x) { return x.id === g.parentId; })[0] : null;
    if (n) return n.title;
    const goal = g.goalId ? st.goals.filter(function (x) { return x.id === g.goalId; })[0] : null;
    return goal ? goal.name : "";
  }
  function weekGoalsHtml(idp) {
    const P = pstore(); if (!P) return "";
    const st = AI().readState(), gl = aA().weekGoalsOf(P.all("weeks"), weekStartToday());
    let h = '<h3 class="ai-h">This week\u2019s goals</h3>';
    if (!gl.length) h += '<p class="ai-dim">None yet. Add your own below, or let JARVIS prepare a weekly plan.</p>';
    else h += '<ul class="ai-wg">' + gl.map(function (g) {
      const pn = parentName(st, g), steps = list(g.steps);
      return '<li class="ai-wg-item"><label class="ai-wg-main"><input type="checkbox" data-ai-wg="done" data-id="' + esc(g.id) + '"' + (g.done ? " checked" : "") + '> <span class="' + (g.done ? "ai-done" : "") + '">' + esc(g.title) + (g.ai ? ' <span class="vb-ai" title="Made with JARVIS AI">AI</span>' : "") + '</span></label>' +
        (pn ? '<span class="ai-op-parent ai-wg-parent">Part of: ' + esc(pn) + '</span>' : "") +
        (steps.length ? '<ul class="ai-wg-steps">' + steps.map(function (x) { return '<li><label class="ai-wg-step"><input type="checkbox" data-ai-wg="step" data-id="' + esc(g.id) + '" data-step="' + esc(x.id) + '"' + (x.done ? " checked" : "") + '> <span class="' + (x.done ? "ai-done" : "") + '">' + esc(x.text) + '</span></label></li>'; }).join("") + '</ul>' : "") +
        '<button type="button" class="ai-link" data-ai-wg="remove" data-id="' + esc(g.id) + '" aria-label="Remove weekly goal: ' + esc(g.title) + '">Remove</button></li>';
    }).join("") + '</ul>';
    h += '<form class="ai-wg-add" data-ai-wg-form novalidate><label class="ai-label" for="' + idp + 'WG">Add a goal for this week</label><div class="ai-row"><input type="text" id="' + idp + 'WG" class="ai-input" maxlength="140" placeholder="Something that matters this week"><button type="submit" class="btn btn-secondary">Add goal</button></div><p class="ai-err" data-ai-wg-err role="alert"></p></form>';
    return h;
  }
  function list(v) { return Array.isArray(v) ? v : []; }
  function weekGoalChange(fn) {
    const P = pstore(); if (!P) return { ok: false, error: "The plan isn't ready yet." };
    const r = fn(P.all("weeks"), weekStartToday());
    if (!r.ok) return r;
    return P.replace("weeks", r.weeks) ? r : { ok: false, error: "This phone couldn't save that." };
  }

  function cardHtml(idp) {
    const a = AI(), notice = setupNotice(), pend = a.pending().filter(function (r) { return r.kind !== "smart_goal"; });
    let h = '<div class="card-title-row"><h2 class="card-title" id="' + idp + 'T">JARVIS</h2><button type="button" class="ai-gear" data-ai="settings" aria-label="Automation Settings">⚙</button></div><div class="ai-card">';
    h += '<p class="ai-dim">I plan from your real goals, tasks, habits and calendar. You approve every change.</p>';
    if (notice) h += '<p class="ai-notice" role="status">' + esc(notice) + '</p>';
    h += '<div class="ai-row"><button type="button" class="btn btn-primary" data-ai="ask">Ask JARVIS</button><button type="button" class="btn btn-secondary" data-ai="new-goal">New goal with JARVIS</button></div>';
    const od = overdueCount();
    if (od && R.enabled(a.settings(), "reschedule") && a.signedIn()) h += '<p class="ai-line"><span>' + od + ' overdue task' + (od === 1 ? "" : "s") + '</span> <button type="button" class="ai-link" data-ai="reschedule">Suggest what to do</button></p>';
    if (R.enabled(a.settings(), "review") && a.signedIn()) h += '<p class="ai-line"><button type="button" class="ai-link" data-ai="review-week">Analyze this week</button> <span class="ai-dim">what went well, what got in the way, and what to change</span></p>';
    const running = a.runs().filter(function (r) { return r.status === "running"; });
    if (running.length) h += '<p class="ai-line ai-dim" role="status">Preparing ' + running.map(function (r) { return esc(kindLabel(r).toLowerCase()); }).join(", ") + '…</p>';
    if (pend.length) {
      h += '<h3 class="ai-h">Ready to review</h3><ul class="ai-ready">' + pend.slice(0, 5).map(function (r) {
        const n = r.result && r.result.ops ? r.result.ops.length : 0;
        return '<li><span class="ai-ready-t">' + esc(kindLabel(r)) + ' <span class="ai-dim">' + (n ? n + " change" + (n === 1 ? "" : "s") : "insights") + '</span></span><button type="button" class="btn btn-secondary" data-ai="review" data-id="' + esc(r.id) + '">Review</button></li>';
      }).join("") + '</ul>';
    }
    return h + weekGoalsHtml(idp) + '</div>';
  }
  // Redraws the cards without losing what you are typing or where the cursor was.
  function renderCards() {
    ["hmAiCard", "poAiCard"].forEach(function (id) {
      const el = $(id); if (!el) return;
      const typing = el.querySelector(".ai-wg-add input");
      if (typing && (typing.value || document.activeElement === typing)) return;
      const ae = document.activeElement, mine = ae && el.contains(ae) ? { ai: ae.getAttribute("data-ai"), wg: ae.getAttribute("data-ai-wg"), id: ae.getAttribute("data-id"), step: ae.getAttribute("data-step") } : null;
      el.innerHTML = cardHtml(id); el.classList.remove("hidden");
      if (mine && (mine.ai || mine.wg)) {
        const sel = mine.wg ? '[data-ai-wg="' + mine.wg + '"]' + (mine.id ? '[data-id="' + mine.id + '"]' : "") + (mine.step ? '[data-step="' + mine.step + '"]' : "") : '[data-ai="' + mine.ai + '"]' + (mine.id ? '[data-id="' + mine.id + '"]' : "");
        const t = el.querySelector(sel); if (t && t.focus) t.focus();
      }
    });
  }

  /* ---------------- Goals strip ---------------- */

  function paceOf(g, expected) {
    if (g.progressPct === undefined) return "";
    if (g.smart && g.smart.needsStart) return "Add your starting number to track this";
    if (expected === null || expected === undefined) return "No target date to compare with";
    const d = g.progressPct - expected;
    return d >= -10 ? "On track" : d >= -25 ? "A little behind" : "Behind";
  }
  const openGoals = {};
  function fmtNum(n) { return Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 }); }
  function goalDetailHtml(g, brief, st) {
    const GL = window.JarvisGoalsLogic, VL = window.JarvisVisionLogic, p = GL.progress(g, st.tasks), t = today();
    const rows = [], money = /^[^A-Za-z0-9]{1,2}$/.test(p.unit || "");
    const val = function (n) { return money ? p.unit + fmtNum(n) : fmtNum(n) + (p.unit ? " " + p.unit : ""); };
    if (p.mode === "numeric") rows.push(["Progress", g.currentValue === undefined ? "Your current number isn’t entered yet" : val(p.current) + " of " + val(p.target) + " (" + p.pct + "%)"]);
    else if (p.mode === "milestones") rows.push(["Progress", p.done + " of " + p.total + " milestones (" + p.pct + "%)"]);
    else rows.push(["Progress", p.pct + "% (the percentage you set)"]);
    if (brief && brief.expectedPct !== undefined) rows.push(["Target progress", brief.expectedPct + "% of the time has passed"]);
    const cd = VL.countdown(g.targetDate, t); if (cd.label) rows.push(["Time remaining", cd.label + (g.targetDate ? " (" + shortDate(g.targetDate) + ", " + g.targetDate.slice(0, 4) + ")" : "")]);
    let h = '<dl class="ai-dl">' + rows.map(function (r) { return '<div><dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd></div>'; }).join("") + '</dl>';
    const ms = GL.milestones(g), doneMs = ms.filter(function (m) { return GL.milestoneDone(m, st.tasks); }), left = ms.filter(function (m) { return !GL.milestoneDone(m, st.tasks); });
    if (ms.length) h += '<p class="ai-dl-h">Milestones</p><ul class="ai-ms">' + doneMs.map(function (m) { return '<li class="ai-ms-done"><span class="ai-tick" aria-hidden="true">✓</span> <span class="visually-hidden">Done: </span>' + esc(m.text) + '</li>'; }).join("") + left.map(function (m) { return '<li><span class="visually-hidden">Still to do: </span>' + esc(m.text) + (m.due ? ' <span class="ai-dim">' + esc(shortDate(m.due)) + '</span>' : "") + '</li>'; }).join("") + '</ul>';
    const next = st.tasks.filter(function (x) { return x && x.goalId === g.id && !x.completed && x.date && x.date >= t; }).sort(function (a, b) { return String(a.date).localeCompare(String(b.date)) || String(a.time).localeCompare(String(b.time)); }).slice(0, 3);
    h += '<p class="ai-dl-h">Upcoming actions</p>' + (next.length ? '<ul class="ai-ms">' + next.map(function (x) { return '<li>' + esc(x.text) + ' <span class="ai-dim">' + esc(shortDate(x.date)) + '</span></li>'; }).join("") + '</ul>' : '<p class="ai-dim">Nothing is planned for this goal yet.</p>');
    if (list(g.roadmap).length) h += '<p class="ai-dl-h">Roadmap</p><ol class="ai-road">' + g.roadmap.map(function (r) { return '<li><strong>' + esc(r.label) + '</strong> <span class="ai-dim">' + esc(r.period) + '</span><br>' + esc(r.outcome) + '</li>'; }).join("") + '</ol>';
    if (R.enabled(AI().settings(), "progress") && AI().signedIn()) h += '<button type="button" class="btn btn-secondary" data-ai="goal-steps" data-id="' + esc(g.id) + '">Recommended next steps</button>';
    return h;
  }
  function goalsStripHtml() {
    const a = AI(), notice = setupNotice(), st = a.readState();
    const ctxGoals = window.JarvisAiContext.build("progress", Object.assign({}, st, { today: today(), habits: [], items: [] }), { input: {} }).goals || [];
    let h = '<div class="ai-row"><button type="button" class="btn btn-primary" data-ai="new-goal">New goal with JARVIS</button>' + (R.enabled(a.settings(), "progress") && ctxGoals.length ? '<button type="button" class="btn btn-secondary" data-ai="progress">How am I doing?</button>' : "") + '</div>';
    if (notice) h += '<p class="ai-notice" role="status">' + esc(notice) + '</p>';
    if (ctxGoals.length) h += '<ul class="ai-pace">' + ctxGoals.slice(0, 6).map(function (b) {
      const g = st.goals.filter(function (x) { return x.id === b.id; })[0]; if (!g) return "";
      const label = paceOf(b, b.expectedPct);
      return '<li><details class="ai-gd" data-gid="' + esc(g.id) + '"' + (openGoals[g.id] ? " open" : "") + '><summary><span class="ai-pace-name">' + esc(b.name) + (g.ai ? ' <span class="vb-ai" title="Made with JARVIS AI">AI</span>' : "") + '</span>' +
        '<span class="ai-pace-fig">' + (b.progressPct === undefined ? "" : b.progressPct + "% done" + (b.expectedPct !== undefined ? " · " + b.expectedPct + "% of the time used" : "")) + '</span>' +
        (label ? '<span class="ai-chip ai-chip-' + (label === "On track" ? "on_track" : label === "Behind" ? "behind" : "at_risk") + '">' + esc(label) + '</span>' : "") + '</summary><div class="ai-gd-body">' + goalDetailHtml(g, b, st) + '</div></details></li>';
    }).join("") + '</ul><p class="ai-dim">Progress is calculated from each goal’s own measure (milestones, a number or your percentage). Finishing tasks doesn’t count as reaching a goal.</p>';
    return h;
  }
  function renderGoals() { const el = $("aiGoalsRoot"); if (el) el.innerHTML = goalsStripHtml(); }

  /* ---------------- Daily plan buttons (drawn by the Calendar's planner) ---------------- */

  function dayBarInner(date) {
    const a = AI(), runs = a.runs().filter(function (r) { return r.kind === "daily" && r.key === "daily|" + date; }).sort(function (x, y) { return y.updatedAt - x.updatedAt; });
    const run = runs[0] || null, notice = setupNotice(), enabled = R.enabled(a.settings(), "daily");
    const st = a.readState(), locked = st.tasks.filter(function (t) { return t && t.date === date && t.locked && !t.completed; }).length;
    let h = '<div class="ai-bar-head"><span class="ai-bar-t">JARVIS</span>';
    if (run && run.status === "running") h += '<span class="ai-dim" role="status">Preparing your day…</span>';
    else if (run && run.status === "proposed") h += '<span class="ai-ok">A plan is ready</span>';
    else if (run && run.status === "applied") h += '<span class="ai-ok">Plan approved</span>';
    h += '</div>';
    if (!enabled) h += '<p class="ai-notice">Daily plan generation is turned off in Automation Settings.</p>';
    else if (notice) h += '<p class="ai-notice">' + esc(notice) + '</p>';
    const busy = run && run.status === "running";
    h += '<div class="ai-row">';
    if (run && run.status === "proposed") h += '<button type="button" class="btn btn-primary" data-ai-day="approve" data-date="' + esc(date) + '">Approve plan</button>';
    else h += '<button type="button" class="btn btn-primary" data-ai-day="generate" data-date="' + esc(date) + '"' + (busy || !enabled ? " disabled" : "") + '>' + (run && run.status === "applied" ? "Generate again" : "Generate my day") + '</button>';
    if (run && (run.status === "proposed" || run.status === "applied" || run.status === "dismissed")) h += '<button type="button" class="btn btn-secondary" data-ai-day="regen" data-date="' + esc(date) + '"' + (busy ? " disabled" : "") + '>Regenerate plan</button>';
    h += '<button type="button" class="btn btn-secondary" data-ai-day="adjust" data-date="' + esc(date) + '"' + (busy || !enabled ? " disabled" : "") + '>Adjust workload</button>';
    h += '<button type="button" class="btn btn-secondary" data-ai-day="locks" data-date="' + esc(date) + '">🔒 Locks' + (locked ? " (" + locked + ")" : "") + '</button></div>';
    return h;
  }
  function dayToolbarHtml(date) {
    noteDayShown(date);
    return '<div class="ai-bar" data-ai-day-root data-date="' + esc(date) + '">' + dayBarInner(date) + '</div>';
  }
  function renderDayBars() {
    Array.prototype.forEach.call(document.querySelectorAll("[data-ai-day-root]"), function (el) {
      const f = document.activeElement && el.contains(document.activeElement) ? document.activeElement.getAttribute("data-ai-day") : "";
      el.innerHTML = dayBarInner(el.getAttribute("data-date"));
      if (f) { const t = el.querySelector('[data-ai-day="' + f + '"]'); if (t && !t.disabled) t.focus(); }
    });
  }
  let dayTimer = 0, dayShown = "";
  // Opening the Daily plan prepares a proposal on its own when that is switched on (never applied without approval). Only when the Daily
  // plan is actually on screen, and only for TODAY: the Calendar draws in the background and you may browse other days, and neither may
  // start a (paid) request.
  function checkDayVisible() {
    const t = today();
    if (dayShown === t) return;
    const el = document.querySelector('[data-ai-day-root][data-date="' + t + '"]');
    if (!el || el.offsetParent === null) return;
    dayShown = t;
    AI().auto("daily", { date: t });
  }
  function noteDayShown() { window.clearTimeout(dayTimer); dayTimer = window.setTimeout(checkDayVisible, 700); }

  function runDay(date, extra, regenerate) {
    const input = Object.assign({ date: date }, extra || {});
    return AI().request("daily", input, { regenerate: !!regenerate }).then(function (r) {
      if (!r.ok) { toast(r.error.message); return; }
      review().open(r.run);
    });
  }
  function dayClick(act, date) {
    const a = AI();
    if (act === "generate") { toast("JARVIS is preparing your day…"); runDay(date, {}, false); }
    else if (act === "approve") { const r = a.runs().filter(function (x) { return x.kind === "daily" && x.key === "daily|" + date && x.status === "proposed"; })[0]; if (r) review().open(r); }
    else if (act === "regen") { toast("JARVIS is preparing a new plan…"); runDay(date, {}, true); }
    else if (act === "adjust") adjustSheet(date);
    else if (act === "locks") locksSheet(date);
  }
  function adjustSheet(date) {
    const P = app(); if (!P) return;
    P.openSheet({
      title: "Adjust workload", submit: "Make a new plan", focus: '[name="workload"]',
      body: '<p class="ai-dim">Tell JARVIS how the day should feel. It plans again around anything you locked and anything already on your calendar.</p>' +
        '<fieldset class="ai-fs"><legend class="ai-label">Workload</legend>' + [["lighter", "Lighter: fewer things, more breathing room"], ["tired", "I’m tired: only what matters most, with rest"], ["normal", "Normal"], ["heavier", "Heavier: a bit more, still with breaks"]].map(function (o, i) {
          return '<label class="ai-radio"><input type="radio" name="workload" value="' + o[0] + '"' + (i === 2 ? " checked" : "") + '> ' + o[1] + '</label>'; }).join("") + '</fieldset>' +
        '<label class="ai-label" for="aiAdjNote">Anything JARVIS should know? (optional)</label><textarea id="aiAdjNote" name="note" class="ai-input" rows="2" maxlength="300" placeholder="For example: I have less time after 4 PM"></textarea>',
      onSubmit: function (v) {
        const extra = { workload: v.workload || "normal" }; if (v.note && v.note.trim()) extra.note = v.note.trim().slice(0, 300);
        window.setTimeout(function () { toast("JARVIS is preparing a new plan…"); runDay(date, extra, true); }, 0);
        return { ok: true };
      }
    });
  }
  function locksSheet(date) {
    const P = app(); if (!P) return;
    const tasks = AI().readState().tasks.filter(function (t) { return t && t.date === date && !t.completed; }).sort(function (a, b) { return String(a.time).localeCompare(String(b.time)); });
    P.openSheet({
      title: "Lock tasks for " + shortDate(date), submit: "",
      body: '<p class="ai-dim">A locked task is never moved, re-timed or put away by JARVIS. Calendar events and time blocks are never moved by JARVIS at all.</p>' +
        (tasks.length ? '<ul class="ai-locks">' + tasks.map(function (t) { return '<li><label class="ai-lock"><input type="checkbox" data-ai-lock="' + esc(t.id) + '"' + (t.locked ? " checked" : "") + '> <span>' + (t.time ? esc(t.time) + " · " : "") + esc(t.text) + '</span></label></li>'; }).join("") + '</ul>' : '<p class="ai-dim">No open tasks on this day.</p>'),
      onChange: function (el) { if (el.hasAttribute && el.hasAttribute("data-ai-lock")) AI().setLock(el.getAttribute("data-ai-lock"), el.checked); },
      onClose: function () { renderDayBars(); }
    });
  }

  /* ---------------- toast ---------------- */

  function toast(text) { try { core().showToast(text); } catch (e) { /* no toast available */ } }

  /* ---------------- New goal with JARVIS ---------------- */

  function speech() { return window.SpeechRecognition || window.webkitSpeechRecognition || null; }
  function goalSheet(prefill, answers) {
    const P = app(); if (!P) return;
    const notice = setupNotice(), SR = speech();
    let rec = null, listening = false;
    P.openSheet({
      title: "New goal with JARVIS", submit: "", focus: "#aiGoalText",
      body: '<label class="ai-label" for="aiGoalText">Describe your goal in your own words</label>' +
        '<textarea id="aiGoalText" class="ai-input" rows="5" maxlength="2000" placeholder="What do you want to achieve, by when, and where are you starting from?">' + esc(prefill || "") + '</textarea>' +
        (SR ? '<button type="button" class="btn btn-secondary" data-sheet-act="mic" aria-pressed="false">🎤 Speak it</button>' : '<p class="ai-dim">To speak instead of type, use the microphone on your keyboard.</p>') +
        '<p class="ai-dim">JARVIS turns this into a SMART goal: specific, measurable, achievable, relevant and time-bound. It asks a question only if something essential is missing, and never guesses where you are starting from.</p>' +
        '<div data-ai-q></div>' + (notice ? '<p class="ai-notice">' + esc(notice) + '</p>' : "") +
        '<p class="ai-status" data-ai-status role="status"></p><p class="ai-err" data-ai-err role="alert"></p>' +
        '<div class="ai-actions"><button type="button" class="btn btn-primary" data-sheet-act="go">Create SMART goal</button></div>',
      onAct: function (act, btn, root) {
        if (act === "mic") {
          if (listening && rec) { rec.stop(); return; }
          const ta = root.querySelector("#aiGoalText"); rec = new SR(); rec.interimResults = true; rec.continuous = false; rec.lang = document.documentElement.lang || "en-US";
          const base = ta.value ? ta.value.replace(/\s+$/, "") + " " : "";
          rec.onresult = function (e) { let t = ""; for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript; ta.value = (base + t).slice(0, 2000); };
          rec.onerror = function (e) { listening = false; btn.setAttribute("aria-pressed", "false"); btn.textContent = "🎤 Speak it"; root.querySelector("[data-ai-err]").textContent = e && e.error === "not-allowed" ? "Microphone permission was refused. Allow it in your browser settings, or use your keyboard's microphone." : "Voice input isn't working here. Use your keyboard's microphone instead."; };
          rec.onend = function () { listening = false; btn.setAttribute("aria-pressed", "false"); btn.textContent = "🎤 Speak it"; };
          try { rec.start(); listening = true; btn.setAttribute("aria-pressed", "true"); btn.textContent = "Stop listening"; } catch (e) { root.querySelector("[data-ai-err]").textContent = "Voice input isn't available right now."; }
          return;
        }
        if (act !== "go") return;
        const text = root.querySelector("#aiGoalText").value.trim(), err = root.querySelector("[data-ai-err]"), status = root.querySelector("[data-ai-status]");
        err.textContent = "";
        if (text.length < 8) { err.textContent = "Say a little more about the goal first."; return; }
        const qs = Array.prototype.map.call(root.querySelectorAll("[data-ai-answer]"), function (i) { return { question: i.getAttribute("data-q"), answer: i.value.trim() }; }).filter(function (x) { return x.answer; });
        btn.disabled = true; status.textContent = "JARVIS is working on it. This can take up to a minute…";
        AI().request("smart_goal", { text: text, answers: qs.length ? qs : undefined }, {}).then(function (r) {
          btn.disabled = false; status.textContent = "";
          if (!r.ok) { err.textContent = r.error.message; return; }
          const res = r.run.result;
          if (res.questions && res.questions.length) {
            root.querySelector("[data-ai-q]").innerHTML = '<h3 class="ai-h">A few quick questions</h3>' + res.questions.map(function (q, i) { return '<label class="ai-label" for="aiQ' + i + '">' + esc(q) + '</label><input type="text" id="aiQ' + i + '" class="ai-input" data-ai-answer data-q="' + esc(q) + '" maxlength="300">'; }).join("");
            btn.textContent = "Continue"; const f = root.querySelector("[data-ai-answer]"); if (f) f.focus();
            return;
          }
          review().open(r.run, { onApplied: function (g) { planGoal(g); } });
        });
      }
    });
  }
  // After a SMART goal is approved: prepare its roadmap (when that is switched on).
  function planGoal(g) {
    if (!R.enabled(AI().settings(), "breakdown")) { toast("Goal added. Automatic breakdown is turned off in Automation Settings."); return; }
    toast("JARVIS is planning “" + g.name + "”…");
    AI().request("breakdown", { goalId: g.id }, {}).then(function (r) { if (!r.ok) { toast(r.error.message); return; } review().open(r.run); });
  }

  /* ---------------- the assistant ---------------- */

  function chatHtml(busy) {
    const msgs = AI().chat();
    let h = '<ol class="ai-chat" aria-live="polite">' + msgs.map(function (m) {
      const run = m.runId ? AI().run(m.runId) : null, n = run && run.result && run.status === "proposed" ? run.result.ops.length : 0;
      return '<li class="ai-msg ai-' + m.role + '"><span class="ai-who">' + (m.role === "user" ? "You" : "JARVIS") + '</span><span class="ai-msg-t">' + esc(m.text) + '</span>' +
        (n ? '<button type="button" class="btn btn-secondary" data-sheet-act="review" data-id="' + esc(m.runId) + '">Review ' + n + ' suggested change' + (n === 1 ? "" : "s") + '</button>' : "") + '</li>';
    }).join("") + (busy ? '<li class="ai-msg ai-assistant"><span class="ai-who">JARVIS</span><span class="ai-msg-t ai-dim">Thinking…</span></li>' : "") + '</ol>';
    return h;
  }
  function assistant(prefill) {
    const P = app(); if (!P) return;
    const notice = setupNotice();
    let busy = false;
    P.openSheet({
      title: "Ask JARVIS", submit: "", focus: "#aiAsk",
      body: '<div data-ai-chat></div>' + (notice ? '<p class="ai-notice">' + esc(notice) + '</p>' : "") +
        '<div class="ai-chips" role="group" aria-label="Questions you can ask">' + QUICK.map(function (q) { return '<button type="button" class="ai-chip-btn" data-sheet-act="quick" data-q="' + esc(q) + '">' + esc(q) + '</button>'; }).join("") + '</div>' +
        '<label class="ai-label" for="aiAsk">Your question</label><textarea id="aiAsk" class="ai-input" rows="2" maxlength="600" placeholder="Ask about your goals, tasks, week or day">' + esc(prefill || "") + '</textarea>' +
        '<p class="ai-err" data-ai-err role="alert"></p><div class="ai-actions"><button type="button" class="btn btn-primary" data-sheet-act="send">Send</button><button type="button" class="btn btn-secondary" data-sheet-act="settings">Automation Settings</button></div>',
      onOpen: function (el) { el.querySelector("[data-ai-chat]").innerHTML = chatHtml(false); const c = el.querySelector(".ai-chat"); if (c) c.scrollTop = c.scrollHeight; },
      onAct: function (act, btn, root) {
        if (act === "settings") { settingsSheet(); return; }
        if (act === "review") { const run = AI().run(btn.getAttribute("data-id")); if (run && run.result) review().open(run); return; }
        if (act !== "send" && act !== "quick") return;
        if (busy) return;
        const ta = root.querySelector("#aiAsk"), text = (act === "quick" ? btn.getAttribute("data-q") : ta.value).trim(), err = root.querySelector("[data-ai-err]");
        err.textContent = ""; if (!text) { err.textContent = "Type a question first."; return; }
        const history = AI().chat().slice(-6).map(function (m) { return { role: m.role, text: m.text.slice(0, 400) }; });
        AI().appendChat({ role: "user", text: text }); ta.value = ""; busy = true;
        const box = root.querySelector("[data-ai-chat]"); box.innerHTML = chatHtml(true); const c1 = box.querySelector(".ai-chat"); if (c1) c1.scrollTop = c1.scrollHeight;
        AI().request("assistant", { message: text, history: history }, {}).then(function (r) {
          busy = false;
          if (!document.body.contains(box)) return;
          if (!r.ok) { err.textContent = r.error.message; box.innerHTML = chatHtml(false); return; }
          const res = r.run.result;
          AI().appendChat({ role: "assistant", text: res.summary, runId: res.ops && res.ops.length ? r.run.id : "" });
          box.innerHTML = chatHtml(false); const c2 = box.querySelector(".ai-chat"); if (c2) c2.scrollTop = c2.scrollHeight;
        });
      }
    });
  }

  /* ---------------- Automation Settings ---------------- */

  function settingsBody() {
    const a = AI(), s = a.settings();
    let h = '<label class="ai-switch"><input type="checkbox" data-ai-master' + (s.master ? " checked" : "") + '> <span><strong>JARVIS AI</strong><br><span class="ai-dim">The master switch. Off means nothing here runs.</span></span></label>';
    h += '<h3 class="ai-h">What JARVIS may prepare</h3><p class="ai-dim">Plans are always shown for you to approve. These switches decide what JARVIS prepares when you open the app or a screen.</p><ul class="ai-feats">' +
      R.FEATURES.map(function (f) { return '<li><label class="ai-switch"><input type="checkbox" data-ai-feature="' + f.key + '"' + (s.features[f.key] ? " checked" : "") + (s.master ? "" : " disabled") + '> <span><strong>' + esc(f.label) + '</strong><br><span class="ai-dim">' + esc(f.hint) + '</span></span></label></li>'; }).join("") + '</ul>';
    h += '<h3 class="ai-h">Protected times</h3><p class="ai-dim">JARVIS never schedules over these (sleep, meals, family, rest…). Calendar events, time blocks and locked tasks are protected too.</p>';
    h += s.protected.length ? '<ul class="ai-prot">' + s.protected.map(function (p) { return '<li><span><strong>' + esc(p.label) + '</strong> · ' + esc(p.start) + '–' + esc(p.end) + (p.days.length === 7 ? "" : " · " + p.days.map(function (d) { return "SMTWTFS".charAt(d); }).join(" ")) + '</span><button type="button" class="ai-link" data-sheet-act="del-prot" data-id="' + esc(p.id) + '" aria-label="Remove ' + esc(p.label) + '">Remove</button></li>'; }).join("") + '</ul>' : '<p class="ai-dim">None yet. Add your sleep, meals and family time so plans leave them alone.</p>';
    h += '<div class="ai-prot-form"><label class="ai-f"><span>Name</span><input type="text" id="aiPtLabel" maxlength="30" placeholder="Sleep"></label><label class="ai-f"><span>From</span><input type="time" id="aiPtStart"></label><label class="ai-f"><span>To</span><input type="time" id="aiPtEnd"></label>' +
      '<fieldset class="ai-days"><legend class="ai-label">Days</legend>' + ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(function (n, i) { return '<label class="ai-day"><input type="checkbox" data-ai-day-pick="' + i + '" checked> ' + n + '</label>'; }).join("") + '</fieldset>' +
      '<p class="ai-err" data-ai-pt-err role="alert"></p><button type="button" class="btn btn-secondary" data-sheet-act="add-prot">Add protected time</button></div>';
    h += '<h3 class="ai-h">What JARVIS has learned</h3>' + (s.insights.length ? '<ul class="ai-prot">' + s.insights.map(function (x) { return '<li><span>' + esc(x.text) + '</span><button type="button" class="ai-link" data-sheet-act="del-insight" data-id="' + esc(x.id) + '">Forget</button></li>'; }).join("") + '</ul>' : '<p class="ai-dim">Nothing yet. After a review, tap “Remember this” on a pattern you agree with and later plans will use it.</p>');
    const done = a.applied();
    h += '<h3 class="ai-h">Plans JARVIS made for you</h3>' + (done.length ? '<ul class="ai-prot">' + done.map(function (r) {
      const c = r.applied.counts || {}, parts = [];
      if (c.goals) parts.push(c.goals + " goal" + (c.goals === 1 ? "" : "s")); if (c.nodes) parts.push(c.nodes + " plan item" + (c.nodes === 1 ? "" : "s")); if (c.weekGoals) parts.push(c.weekGoals + " weekly goal" + (c.weekGoals === 1 ? "" : "s")); if (c.tasks) parts.push(c.tasks + " task" + (c.tasks === 1 ? "" : "s")); if (c.habits) parts.push(c.habits + " habit" + (c.habits === 1 ? "" : "s")); if (c.changed) parts.push(c.changed + " change" + (c.changed === 1 ? "" : "s"));
      return '<li><span><strong>' + esc(review().titleFor(r)) + '</strong><br><span class="ai-dim">' + esc(new Date(r.applied.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })) + ' · ' + esc(parts.join(", ") || "no changes") + '</span></span><button type="button" class="ai-link" data-sheet-act="undo-run" data-id="' + esc(r.id) + '" aria-label="Undo ' + esc(review().titleFor(r)) + '">Undo</button></li>';
    }).join("") + '</ul><p class="ai-dim">Undo removes what a plan added and puts back what it changed. A task you have since finished is kept.</p>' : '<p class="ai-dim">Nothing yet. When you approve a plan, it is listed here so you can undo it later.</p>');
    h += '<h3 class="ai-h">Connection</h3><p class="ai-dim" data-ai-conn>' + connText() + '</p><button type="button" class="btn btn-secondary" data-sheet-act="test">Test the connection</button>';
    h += '<h3 class="ai-h">When plans are prepared</h3><p class="ai-dim">Monthly and weekly plans are prepared the first time you open JARVIS in a new month or week, and the daily plan when you open the Daily plan. They are not prepared by a timer on the server: your goals, tasks and calendar live on your phone, and a timer would have to read your backup and spend money while you sleep. You can ask for any plan yourself at any time.</p>';
    return h;
  }
  function connText() {
    const st = AI().state(), a = AI();
    if (!a.signedIn()) return "Sign in to JARVIS to use AI planning.";
    if (st.backend === "ready") return "Connected. Last checked " + new Date(st.checkedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + ".";
    if (st.backend === "notSetup") return "Not set up yet: " + esc(st.lastError || "the server has no AI key") + ".";
    if (st.backend === "error") return "The last request failed: " + esc(st.lastError) + ".";
    return "Not checked yet.";
  }
  function settingsSheet() {
    const P = app(); if (!P) return;
    P.openSheet({
      title: "Automation Settings", submit: "", body: '<div data-ai-set>' + settingsBody() + '</div>',
      onChange: function (el, root) {
        if (el.hasAttribute("data-ai-master")) { AI().setMaster(el.checked); redrawSettings(root); }
        else if (el.hasAttribute("data-ai-feature")) AI().setFeature(el.getAttribute("data-ai-feature"), el.checked);
      },
      onAct: function (act, btn, root) {
        if (act === "del-prot") { AI().removeProtected(btn.getAttribute("data-id")); redrawSettings(root); }
        else if (act === "undo-run") { const r = AI().undo(btn.getAttribute("data-id")); toast(r.ok ? "Undone." + (r.kept && r.kept.length ? " " + r.kept.length + " finished task" + (r.kept.length === 1 ? " was" : "s were") + " kept." : "") : r.error.message); redrawSettings(root); }
        else if (act === "del-insight") { AI().removeInsight(btn.getAttribute("data-id")); redrawSettings(root); }
        else if (act === "add-prot") {
          const days = Array.prototype.filter.call(root.querySelectorAll("[data-ai-day-pick]"), function (i) { return i.checked; }).map(function (i) { return Number(i.getAttribute("data-ai-day-pick")); });
          const r = AI().addProtected({ label: root.querySelector("#aiPtLabel").value, start: root.querySelector("#aiPtStart").value, end: root.querySelector("#aiPtEnd").value, days: days });
          if (!r.ok) { root.querySelector("[data-ai-pt-err]").textContent = r.error; return; }
          redrawSettings(root);
        } else if (act === "test") {
          const c = root.querySelector("[data-ai-conn]"); c.textContent = "Checking…"; btn.disabled = true;
          AI().check().then(function (r) {
            btn.disabled = false;
            c.textContent = r.ok ? (r.status.configured ? "Connected. Model: " + r.status.model + ". Requests today: " + r.status.usedToday + " of " + r.status.limit + "." : "The server answered, but no Anthropic key is set. Add the ANTHROPIC_API_KEY secret and redeploy (functions/README.md, step B3).") : r.error.message;
          });
        }
      },
      onClose: function () { renderCards(); renderGoals(); }
    });
  }
  function redrawSettings(root) { const b = root.querySelector("[data-ai-set]"); if (b) b.innerHTML = settingsBody(); }

  /* ---------------- clicks ---------------- */

  function onClick(e) {
    const day = e.target.closest && e.target.closest("[data-ai-day]");
    if (day) { e.preventDefault(); dayClick(day.getAttribute("data-ai-day"), day.getAttribute("data-date")); return; }
    const b = e.target.closest && e.target.closest("[data-ai]");
    if (!b) return;
    const act = b.getAttribute("data-ai");
    if (act === "ask") assistant();
    else if (act === "new-goal") goalSheet();
    else if (act === "settings") settingsSheet();
    else if (act === "review") { const r = AI().run(b.getAttribute("data-id")); if (r && r.result) review().open(r); }
    else if (act === "reschedule") { toast("JARVIS is looking at your missed tasks…"); AI().request("reschedule", {}, { regenerate: true }).then(function (r) { if (!r.ok) toast(r.error.message); else review().open(r.run); }); }
    else if (act === "review-week") { toast("JARVIS is reading your week…"); AI().request("review", { kind: "weekly", date: today() }, { regenerate: true }).then(function (r) { if (!r.ok) toast(r.error.message); else review().open(r.run); }); }
    else if (act === "goal-steps") { const id = b.getAttribute("data-id"); toast("JARVIS is looking at this goal\u2026"); AI().request("progress", { goalIds: [id] }, { regenerate: true }).then(function (r) { if (!r.ok) toast(r.error.message); else review().open(r.run); }); }
    else if (act === "progress") { toast("JARVIS is checking your goals…"); AI().request("progress", {}, { regenerate: true }).then(function (r) { if (!r.ok) toast(r.error.message); else review().open(r.run); }); }
  }

  function onWeekGoalEvent(e) {
    const t = e.target;
    if (e.type === "submit" && t.hasAttribute && t.hasAttribute("data-ai-wg-form")) {
      e.preventDefault();
      const input = t.querySelector("input"), r = weekGoalChange(function (weeks, ws) { return aA().addWeekGoal(weeks, ws, input.value, { now: Date.now(), makeId: function (p) { return core().uid(p); } }); });
      if (!r.ok) { t.querySelector("[data-ai-wg-err]").textContent = r.error; return; }
      input.value = ""; renderCards(); return;
    }
    if (e.type === "change" && t.getAttribute && t.getAttribute("data-ai-wg")) {
      const kind = t.getAttribute("data-ai-wg"), id = t.getAttribute("data-id");
      if (kind === "done") weekGoalChange(function (weeks, ws) { return aA().setWeekGoalDone(weeks, ws, id, t.checked, { now: Date.now() }); });
      else if (kind === "step") weekGoalChange(function (weeks, ws) { return aA().setWeekStepDone(weeks, ws, id, t.getAttribute("data-step"), t.checked, { now: Date.now() }); });
    }
  }
  function onWeekGoalClick(e) {
    const b = e.target.closest && e.target.closest('[data-ai-wg="remove"]');
    if (!b) return;
    const id = b.getAttribute("data-id");
    weekGoalChange(function (weeks, ws) { return aA().removeWeekGoal(weeks, ws, id, { now: Date.now() }); });
  }

  function refresh() { renderCards(); renderGoals(); renderDayBars(); }
  function init() {
    document.addEventListener("click", function (e) { onClick(e); onWeekGoalClick(e); noteDayShown(); });
    document.addEventListener("change", onWeekGoalEvent);
    document.addEventListener("submit", onWeekGoalEvent);
    document.addEventListener("toggle", function (e) { const d = e.target; if (d && d.classList && d.classList.contains("ai-gd")) openGoals[d.getAttribute("data-gid")] = d.open; }, true);
    const P = pstore(); if (P && P.subscribe) P.subscribe(function (kind) { if (kind === "weeks") renderCards(); });

    document.addEventListener("jarvis-ai-changed", refresh);
    ["jarvis-goals-changed", "jarvis-tasks-changed"].forEach(function (ev) { document.addEventListener(ev, function () { renderGoals(); renderCards(); }); });
    refresh();
    window.setTimeout(refresh, 800);
  }
  document.addEventListener("jarvis-ready-to-start", init, { once: true });

  window.JarvisAIUI = { dayToolbarHtml: dayToolbarHtml, assistant: assistant, goalSheet: goalSheet, settings: settingsSheet, refresh: refresh };
})();
