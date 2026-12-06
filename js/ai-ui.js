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
  function list(v) { return Array.isArray(v) ? v : []; }
  function aA() { return window.JarvisAiApply; }

  /* ---------------- the compact button and its menu ---------------- */

  // One small button (a star and the word JARVIS, with a count of plans waiting) in the Planner's toolbar and on Home. It opens a menu; nothing
  // else of JARVIS takes room on those screens. When the AI is not connected the menu says so and offers the settings; the planner works without it.
  function available() { const a = AI(); return !!(a && a.signedIn() && a.settings().master && a.state().backend !== "notSetup"); }
  function pendingRuns() { return AI().pending().filter(function (r) { return r.kind !== "smart_goal"; }); }
  function buttonHtml() {
    const a = AI(); if (!a) return "";
    const n = pendingRuns().length, busy = a.runs().some(function (r) { return r.status === "running"; });
    return '<button type="button" class="btn btn-secondary ai-btn" data-ai="menu" aria-haspopup="dialog" aria-label="JARVIS' + (n ? ", " + n + (n === 1 ? " plan" : " plans") + " ready to review" : busy ? ", working" : "") + '">' +
      '<span class="ai-btn-i" aria-hidden="true">\u2726</span><span class="ai-btn-t">JARVIS</span>' + (n ? ' <span class="ai-btn-n" aria-hidden="true">' + n + '</span>' : busy ? ' <span class="ai-btn-n is-busy" aria-hidden="true">&hellip;</span>' : "") + '</button>';
  }
  function dayRunOf(date) { return AI().runs().filter(function (r) { return r.kind === "daily" && r.key === "daily|" + date; }).sort(function (x, y) { return y.updatedAt - x.updatedAt; })[0] || null; }
  // A slim line at the top of a day in the Planner, only while a plan for that day is being prepared or waits for you.
  function dayStripHtml(date) {
    const a = AI(); if (!a) return "";
    const run = dayRunOf(date);
    if (!run) return "";
    if (run.status === "running") return '<p class="ai-strip" role="status">JARVIS is preparing this day\u2026</p>';
    if (run.status === "proposed") return '<p class="ai-strip"><span>A plan for this day is ready to review.</span> <button type="button" class="btn btn-primary" data-ai="review" data-id="' + esc(run.id) + '">Review</button></p>';
    return "";
  }
  function openMenu(opener) {
    const a = AI(), P = window.JarvisPlanner, ctx = P && P.context ? P.context() : null, rows = [], notice = setupNotice();
    if (notice) rows.push({ key: "settings", label: "JARVIS isn\u2019t ready", sub: notice });
    else {
      rows.push({ key: "ask", label: "Ask JARVIS", sub: "Questions about your plan, answered from your saved data" });
      rows.push({ key: "new-goal", label: "New SMART goal", sub: "Describe a goal and JARVIS shapes it" });
      if (ctx && ctx.tab === "daily" && R.enabled(a.settings(), "daily")) {
        const run = dayRunOf(ctx.date);
        if (run && run.status === "proposed") rows.push({ key: "day-approve", label: "Review the plan for this day", sub: "Approve what you want; nothing is applied until you do" });
        else rows.push({ key: "day-generate", label: "Plan this day with JARVIS", sub: "A proposal for the top three and the schedule" });
        if (run && (run.status === "proposed" || run.status === "applied" || run.status === "dismissed")) rows.push({ key: "day-regen", label: "Make a new plan for this day" });
        rows.push({ key: "day-adjust", label: "Adjust the workload", sub: "Lighter, tired, heavier" });
        rows.push({ key: "day-locks", label: "Lock tasks", sub: "Tasks JARVIS must not move" });
      }
      pendingRuns().slice(0, 6).forEach(function (r) { const n = r.result && r.result.ops ? r.result.ops.length : 0; rows.push({ key: "review:" + r.id, label: "Review: " + kindLabel(r), sub: n ? n + " change" + (n === 1 ? "" : "s") + " to approve" : "Insights" }); });
      if (R.enabled(a.settings(), "review")) rows.push({ key: "review-week", label: "Analyze this week", sub: "What went well, what got in the way, what to change" });
      const od = overdueCount();
      if (od && R.enabled(a.settings(), "rescheduling")) rows.push({ key: "reschedule", label: "Suggest what to do with earlier tasks (" + od + ")", sub: "Move, split or put away; you approve each" });
      if (R.enabled(a.settings(), "progress")) rows.push({ key: "progress", label: "How am I doing?", sub: "Your goals against their dates" });
    }
    rows.push({ key: "settings", label: "Automation Settings", sub: "Switches, protected times, connection test", minor: true });
    window.JarvisMenu.open({
      title: "JARVIS", opener: opener, rows: rows,
      onPick: function (key) {
        const date = ctx && ctx.date ? ctx.date : today();
        if (key === "ask") assistant();
        else if (key === "new-goal") goalSheet();
        else if (key === "settings") settingsSheet();
        else if (key.indexOf("day-") === 0) dayClick(key.slice(4), date);
        else if (key.indexOf("review:") === 0) { const r = AI().run(key.slice(7)); if (r && r.result) review().open(r); }
        else if (key === "review-week") { toast("JARVIS is reading your week\u2026"); AI().request("review", { kind: "weekly", date: today() }, { regenerate: true }).then(function (r) { if (!r.ok) toast(r.error.message); else review().open(r.run); }); }
        else if (key === "reschedule") { toast("JARVIS is looking at your earlier tasks\u2026"); AI().request("reschedule", {}, { regenerate: true }).then(function (r) { if (!r.ok) toast(r.error.message); else review().open(r.run); }); }
        else if (key === "progress") { toast("JARVIS is checking your goals\u2026"); AI().request("progress", {}, { regenerate: true }).then(function (r) { if (!r.ok) toast(r.error.message); else review().open(r.run); }); }
      }
    });
  }
  // Home's slot: the same button on a slim line.
  function renderSlots() {
    const el = $("hmAiCard"); if (!el || !AI()) return;
    el.innerHTML = '<span class="hm-ai-t">Plan with JARVIS</span>' + buttonHtml();
    el.classList.remove("hidden");
  }

  /* ---------------- Goals strip ---------------- */

  function paceOf(g, expected) {
    if (g.progressPct === undefined) return "";
    if (g.smart && g.smart.needsStart) return "Add your starting number to track this";
    if (expected === null || expected === undefined) return "No target date to compare with";
    const d = g.progressPct - expected;
    return d >= -10 ? "On track" : d >= -25 ? "A little behind" : "Behind";
  }
  // Every goal's progress against the share of its time that has passed: { goalId: { pct, expected, label } }. Strategy draws it on the SMART goal cards.
  function paceMap() {
    const out = {};
    try {
      const a = AI(), st = a.readState();
      (window.JarvisAiContext.build("progress", Object.assign({}, st, { today: today(), habits: [], items: [] }), { input: {} }).goals || []).forEach(function (b) { out[b.id] = { pct: b.progressPct, expected: b.expectedPct, label: paceOf(b, b.expectedPct) }; });
    } catch (e) { /* no comparison is shown */ }
    return out;
  }

  /* ---------------- the day (the buttons are rows in the JARVIS menu) ---------------- */

  let dayTimer = 0, dayShown = "";
  // Opening the Daily Planner on TODAY prepares a proposal on its own when that is switched on (never applied without approval). Only when the
  // Daily Planner is really on screen for today: browsing other days or drawing in the background never starts a (paid) request.
  function checkDayVisible() {
    const t = today(), P = window.JarvisPlanner, ctx = P && P.context ? P.context() : null;
    if (dayShown === t || !ctx || !ctx.active || ctx.tab !== "daily" || ctx.date !== t) return;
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
      onClose: function () { refresh(); }
    });
  }

  /* ---------------- toast ---------------- */

  function toast(text) { try { core().showToast(text); } catch (e) { /* no toast available */ } }

  /* ---------------- New goal with JARVIS ---------------- */

  function speech() { return window.SpeechRecognition || window.webkitSpeechRecognition || null; }
  // draft: true -> the answer is not saved as a goal: it opens in the SMART steps (smart-wizard-ui.js) as a draft to read, change and approve.
  function goalSheet(prefill, answers, draft) {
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
          const gop = draft && res.ops ? res.ops.filter(function (o) { return o.op === "goal.create"; })[0] : null, W = window.JarvisSmartWizard, SGx = window.JarvisSmartGoal;
          if (gop && W && SGx && SGx.fromAiGoal) {
            AI().dismiss(r.run.id);
            P.closeSheet(true);
            W.open({ draft: SGx.fromAiGoal(gop, core().todayISODate()), note: "Drafted by JARVIS AI from your sentence. It is a draft: read every answer, change what is wrong and fill what is empty. Nothing is saved until you approve it on the last step." });
            return;
          }
          review().open(r.run, { onApplied: function (g) { planGoal(g); } });
        });
      }
    });
  }
  // After a SMART goal is approved: prepare its roadmap (when that is switched on).
  // onFail: what to do instead when the AI can't plan it (the planner that follows your own checkpoints, for a goal made in the steps).
  function planGoal(g, onFail) {
    if (!R.enabled(AI().settings(), "breakdown")) { toast("Planning a goal is turned off in Automation Settings. You can add quarterly, monthly and weekly goals yourself."); if (onFail) onFail(); return; }
    toast("JARVIS is planning “" + g.name + "”…");
    AI().request("breakdown", { goalId: g.id }, {}).then(function (r) { if (!r.ok) { toast(r.error.message + (onFail ? " Planning it with your own checkpoints instead." : "")); if (onFail) onFail(); return; } review().open(r.run); });
  }
  // Is JARVIS AI on, signed in, and allowed to plan goals? (A new goal is then planned by it automatically, for your approval.)
  function canPlan() { try { return available() && R.enabled(AI().settings(), "breakdown"); } catch (e) { return false; } }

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
      onClose: function () { refresh(); }
    });
  }
  function redrawSettings(root) { const b = root.querySelector("[data-ai-set]"); if (b) b.innerHTML = settingsBody(); }

  /* ---------------- clicks ---------------- */

  function onClick(e) {
    const b = e.target.closest && e.target.closest("[data-ai]");
    if (!b) return;
    const act = b.getAttribute("data-ai");
    if (act === "menu") openMenu(b);
    else if (act === "ask") assistant();
    else if (act === "new-goal") goalSheet();
    else if (act === "settings") settingsSheet();
    else if (act === "review") { const r = AI().run(b.getAttribute("data-id")); if (r && r.result) review().open(r); }
    else if (act === "reschedule") { toast("JARVIS is looking at your missed tasks\u2026"); AI().request("reschedule", {}, { regenerate: true }).then(function (r) { if (!r.ok) toast(r.error.message); else review().open(r.run); }); }
    else if (act === "review-week") { toast("JARVIS is reading your week\u2026"); AI().request("review", { kind: "weekly", date: today() }, { regenerate: true }).then(function (r) { if (!r.ok) toast(r.error.message); else review().open(r.run); }); }
    else if (act === "goal-steps") { const id = b.getAttribute("data-id"); toast("JARVIS is looking at this goal\u2026"); AI().request("progress", { goalIds: [id] }, { regenerate: true }).then(function (r) { if (!r.ok) toast(r.error.message); else review().open(r.run); }); }
    else if (act === "progress") { toast("JARVIS is checking your goals\u2026"); AI().request("progress", {}, { regenerate: true }).then(function (r) { if (!r.ok) toast(r.error.message); else review().open(r.run); }); }
  }

  function refresh() { renderSlots(); document.dispatchEvent(new CustomEvent("jarvis-ai-ui-changed")); }
  function init() {
    document.addEventListener("click", function (e) { onClick(e); });
    document.addEventListener("jarvis-ai-changed", refresh);
    ["jarvis-goals-changed", "jarvis-tasks-changed"].forEach(function (ev) { document.addEventListener(ev, renderSlots); });
    refresh();
    window.setTimeout(refresh, 800);
  }
  document.addEventListener("jarvis-ready-to-start", init, { once: true });

  window.JarvisAIUI = { buttonHtml: buttonHtml, openMenu: openMenu, available: available, dayStripHtml: dayStripHtml, dayShown: noteDayShown, paceMap: paceMap, assistant: assistant, goalSheet: goalSheet, draftGoal: function (t) { goalSheet(t, undefined, true); }, planGoal: planGoal, canPlan: canPlan, settings: settingsSheet, refresh: refresh };
})();
