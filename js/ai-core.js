/* ==========================================================================
   JARVIS — AI planning (the engine in the app). The screens are in ai-ui.js; the rules are in ai-schemas.js, ai-context-logic.js,
   ai-apply-logic.js and ai-run-logic.js; the AI itself is on your JARVIS server (functions/lib/ai.js), reached through the same
   signed-in Cloud Functions connection Reminders use. The Anthropic key never reaches this page.

   What this file does:
     request(kind, input)        builds the context from your saved data, asks the server, checks the answer again, and keeps it as a
                                 PROPOSAL (nothing in your data changes). One plan per period: asking again for the same month, week,
                                 day or goal gives back the plan that exists, unless you ask to regenerate.
     apply(runId, ops, picked)   makes the approved parts of a proposal in your real goals, plan, tasks, weekly and daily records, using the
                                 same stores the screens use (so Home, Planning, Habits, Goals, Calendar and Review all see it at once),
                                 all or nothing, and keeps what Undo needs.
     undo(runId)                 takes a whole applied proposal back.
     auto(kind, input)           the "on open" automation: prepares a proposal when it is allowed and not yet done for that period. It
                                 never applies anything.

   A request that was in flight when the page was refreshed is asked for again with the SAME request id, and the server returns the
   same answer instead of generating a second one.
   ========================================================================== */

(function () {
  "use strict";

  const S = window.JarvisAiSchemas, X = window.JarvisAiContext, A = window.JarvisAiApply, R = window.JarvisAiRun, PL = window.JarvisPlanLogic;
  if (!S || !X || !A || !R || !PL) return;
  const K = R.KEYS;

  let settings = R.readSettings(null), runs = [], state = R.readState(null), chat = [];
  let started = false;
  const inflight = {}, listeners = [], tried = {};

  function core() { return window.JarvisCore; }
  function now() { return Date.now(); }
  function habits() { return window.JarvisHabits && window.JarvisHabits.getTasks ? window.JarvisHabits : null; }
  function store() { const P = window.JarvisPlanStore; if (P && P.init) P.init(); return P || null; }
  function cloud() { return window.JarvisCloud || null; }
  function signedIn() { const c = cloud(); return !!(c && c.isSignedIn && c.isSignedIn()); }
  function today() { return core().todayISODate(); }
  function emit(what) { listeners.slice().forEach(function (fn) { try { fn(what); } catch (e) { if (window.console) console.error(e); } }); try { document.dispatchEvent(new CustomEvent("jarvis-ai-changed", { detail: { what: what } })); } catch (e) { /* nothing listens */ } }

  /* ---------------- storage ---------------- */

  function readKey(key, fallback) { try { const v = window.localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); } catch (e) { return fallback; } }
  function saveSettings(next) { if (core().saveJSON(K.settings, next)) { settings = next; emit("settings"); return true; } return false; }
  function saveRuns(next) { const pruned = R.prune(next, now()); if (core().saveJSON(K.runs, pruned)) { runs = pruned; return true; } return false; }
  function saveState(next) { state = next; core().saveJSON(K.state, state); }
  function saveChat(next) { chat = next; core().saveJSON(K.chat, chat); }
  function load() {
    settings = R.readSettings(readKey(K.settings, null));
    runs = R.prune(R.readRuns(readKey(K.runs, [])), now());
    state = R.readState(readKey(K.state, null));
    chat = R.readChat(readKey(K.chat, []));
  }

  /* ---------------- what the AI is shown ---------------- */

  function zone() { try { const c = window.JarvisCalendar; return c && c.zone ? c.zone() : ""; } catch (e) { return ""; } }
  function nowHm() {
    try { const C = window.JarvisCalendarLogic, z = zone(); if (C && C.instantToWall && z) return C.instantToWall(Date.now(), z).time; } catch (e) { /* fall through */ }
    const d = new Date(); return (d.getHours() < 10 ? "0" : "") + d.getHours() + ":" + (d.getMinutes() < 10 ? "0" : "") + d.getMinutes();
  }
  function planLists() { const P = store(); return P ? { nodes: P.all("nodes"), links: P.all("links"), weeks: P.all("weeks"), days: P.all("days") } : { nodes: [], links: [], weeks: [], days: [] }; }
  // The saved records, as the logic modules expect them.
  function readState() {
    const h = habits(), pl = planLists();
    return { goals: h ? h.getGoals() : [], tasks: h ? h.getTasks() : [], nodes: pl.nodes, links: pl.links, weeks: pl.weeks, days: pl.days, habits: h && h.getHabits ? h.getHabits() : [] };
  }
  function collect(kind, input) {
    const st = readState(), h = habits(), P = store(), SC = window.JarvisSchedule;
    const t = today(), win = X.windowFor(kind, input, t);
    let items = [];
    try { if (SC && SC.items) items = SC.items(PL.addDays(win.from, -1), PL.addDays(win.to, 1)); } catch (e) { items = []; }
    const vis = window.JarvisVision && window.JarvisVision.summary ? window.JarvisVision.summary() : null;
    return Object.assign({}, st, { today: t, nowHm: nowHm(), zone: zone(), vision: vis, habits: h && h.getHabits ? h.getHabits() : [], items: items, planSettings: P ? P.settings() : {}, aiSettings: settings });
  }
  function contextFor(kind, input) { return X.build(kind, collect(kind, input), { input: input }); }

  /* ---------------- asking the server ---------------- */

  function fail(kind, message, extra) { return Object.assign({ ok: false, error: { kind: kind, message: message } }, extra || {}); }
  function setRun(run) { runs = R.put(runs, run); saveRuns(runs); }
  function patchRun(id, p) { runs = R.patch(runs, id, p, now()); saveRuns(runs); return R.byId(runs, id); }

  function call(run, context) {
    const c = cloud();
    return c.call("ai", { action: "run", task: run.kind, requestId: run.id, input: run.input, context: context, today: run.today }, { timeout: 175000 });
  }
  function finish(run, context, answer) {
    const checked = S.validateResult(run.kind, answer && answer.result, { today: run.today, ids: S.collectIds(context) });
    if (!checked.ok) { const e = R.friendlyError({ kind: "invalid", message: "The AI's answer didn't pass JARVIS's checks, so nothing was proposed. Try again." }); saveState(R.noteSuccess(state, now())); return { ok: false, run: patchRun(run.id, { status: "failed", error: e.message }), error: e }; }
    // what the server already left out (it checks first) is kept, so the review can say so
    const serverDropped = answer && answer.result && Array.isArray(answer.result.dropped) ? answer.result.dropped.filter(function (x) { return x && typeof x.reason === "string"; }) : [];
    const result = Object.assign({}, checked.result, { ops: R.filterOps(checked.result.ops, settings), dropped: serverDropped.concat(checked.result.dropped || []).slice(0, 30) });
    saveState(R.noteSuccess(state, now()));
    const done = patchRun(run.id, { status: "proposed", result: result, summary: result.summary, model: answer.meta && answer.meta.model, tokens: answer.meta ? (answer.meta.inputTokens || 0) + (answer.meta.outputTokens || 0) : 0, fallback: !!(answer.meta && answer.meta.fallback), error: "" });
    emit("runs");
    return { ok: true, run: done };
  }
  function handleError(run, err) {
    const e = R.friendlyError(err);
    if (e.kind === "aborted" || (err && /aborted$/.test(String(err.code || "")))) { return { ok: false, run: R.byId(runs, run.id), error: { kind: "pending", message: e.message }, pending: true }; }
    saveState(R.noteFailure(state, e, now()));
    const done = patchRun(run.id, { status: "failed", error: e.message });
    emit("runs");
    return { ok: false, run: done, error: e };
  }

  // kind, input, opts: { auto, regenerate }  -> Promise<{ ok, run, reused?, error? }>
  function request(kind, input, opts) {
    const o = opts || {}, inp = input || {};
    if (!S.TASKS[kind]) return Promise.resolve(fail("invalid", "That kind of request doesn't exist."));
    if (!R.enabled(settings, kind)) return Promise.resolve(fail("off", "This is turned off in Automation Settings."));
    if (!signedIn()) return Promise.resolve(fail("signedOut", "Sign in to JARVIS to use AI planning."));
    const t = today(), key = X.periodKey(kind, inp, t);
    if (!o.regenerate) {
      const hit = R.findReusable(runs, key, now());
      if (hit && hit.status !== "running") return Promise.resolve({ ok: true, run: hit, reused: true });
      if (hit && hit.status === "running" && inflight[hit.id]) return inflight[hit.id];
    }
    if (o.regenerate && key) { runs.filter(function (r) { return r.key === key && r.status === "proposed"; }).forEach(function (r) { patchRun(r.id, { status: "dismissed" }); }); }
    const run = R.newRun({ id: core().uid("ai"), kind: kind, key: key, input: inp, now: now(), auto: !!o.auto, today: t });
    setRun(run); emit("runs");
    const context = contextFor(kind, inp);
    const p = call(run, context).then(function (answer) { return finish(run, context, answer); }, function (err) { return handleError(run, err); }).then(function (r) { delete inflight[run.id]; return r; });
    inflight[run.id] = p;
    return p;
  }

  // A proposal made by JARVIS's own planner (planner-logic: your dates and numbers, no AI model asked), put through the same checks and the same
  // review screen as one from the AI. It needs no sign-in and no server, and costs nothing. -> { ok, run } | { ok: false, error }
  function propose(kind, input, result, meta) {
    const m = meta || {}, inp = input || {};
    if (!S.TASKS[kind]) return fail("invalid", "That kind of plan doesn't exist.");
    const t = today(), key = m.key || X.periodKey(kind, inp, t), st = readState(), ids = [];
    st.goals.forEach(function (g) { if (g && g.id) { ids.push(g.id); (g.milestones || []).forEach(function (m) { if (m && m.id) ids.push(m.id); }); } });
    st.tasks.forEach(function (x) { if (x && x.id) ids.push(x.id); });
    (st.nodes || []).forEach(function (n) { if (n && n.id && !n.deletedAt) ids.push(n.id); });
    (st.weeks || []).forEach(function (w) { (w && w.goals || []).forEach(function (g) { if (g && g.id) ids.push(g.id); }); });
    const checked = S.validateResult(kind, result, { today: t, ids: ids });
    if (!checked.ok) return fail("invalid", (checked.errors && checked.errors[0]) || "That plan didn't pass JARVIS's checks.");
    runs.filter(function (r) { return r.key === key && r.status === "proposed"; }).forEach(function (r) { patchRun(r.id, { status: "dismissed" }); });
    const run = R.newRun({ id: core().uid("ai"), kind: kind, key: key, input: inp, now: now(), auto: false, today: t });
    setRun(run);
    const res = Object.assign({}, checked.result, { ops: R.filterOps(checked.result.ops, settings) });
    const done = patchRun(run.id, { status: "proposed", result: res, summary: res.summary, source: m.source || "rules", model: "", tokens: 0 });
    emit("runs");
    return { ok: true, run: done };
  }

  // A request that was in flight when the page closed: ask again with the same id (the server returns the same answer if it finished).
  function resume() {
    if (!signedIn()) return;
    runs.filter(function (r) { return r.status === "running" && now() - r.updatedAt < R.RUNNING_STALE_MS && !inflight[r.id]; }).forEach(function (r) {
      const context = contextFor(r.kind, r.input);
      inflight[r.id] = call(r, context).then(function (a) { return finish(r, context, a); }, function (e) { return handleError(r, e); }).then(function (x) { delete inflight[r.id]; return x; });
    });
  }

  /* ---------------- the "on open" automation ---------------- */

  // Prepares a proposal when it is allowed and not already done for this period. Applies nothing. -> Promise<run|null>
  function auto(kind, input) {
    const t = today(), key = X.periodKey(kind, input || {}, t), tk = kind + "|" + key;
    if (tried[tk]) return Promise.resolve(null);
    const d = R.autoDecision({ kind: kind, key: key, settings: settings, runs: runs, state: state, signedIn: signedIn(), now: now() });
    if (!d.go) return Promise.resolve(null);
    tried[tk] = true;
    return request(kind, input || {}, { auto: true }).then(function (r) { return r && r.ok ? r.run : null; });
  }
  function autoStart() {
    if (!signedIn()) return;
    auto("monthly", {}); auto("weekly", {});
    resume();
  }

  /* ---------------- applying and undoing ---------------- */

  // Writes the lists the change touched (`touched`: { goals, tasks, nodes, links, weeks, days }). All or nothing: if a later one is refused,
  // the earlier ones are put back.
  function commit(before, after, touched) {
    const h = habits(), P = store();
    const t = touched || {};
    if (!h || !P) return { ok: false, error: "The app isn't ready yet." };
    const planKinds = ["nodes", "links", "weeks", "days"].filter(function (k) { return t[k]; });
    const prevPlan = {}, nextPlan = {};
    planKinds.forEach(function (k) { prevPlan[k] = before[k]; nextPlan[k] = after[k]; });
    if (planKinds.length && !P.replaceMany(nextPlan)) return { ok: false, error: P.error() || "The plan couldn't be saved." };
    // Tasks are written before goals: a goal's checkpoint that points at a new task is let go by the goals reconcile if it is saved while the task doesn't exist yet.
    if (t.tasks) {
      try { h.commitTasks(after.tasks); } catch (e) {
        if (planKinds.length) P.replaceMany(prevPlan);
        return { ok: false, error: "Your tasks couldn't be saved." };
      }
    }
    if (t.goals) {
      if (!h.commitGoals(after.goals)) { if (t.tasks) h.commitTasks(before.tasks); if (planKinds.length) P.replaceMany(prevPlan); return { ok: false, error: "Your goals couldn't be saved. The browser may be full or blocking storage." }; }
    }
    return { ok: true };
  }
  function ctxFor(run) {
    const c = { now: now(), today: today(), runId: run.id, makeId: function (p) { return core().uid(p); } };
    if (run.source === "rules") c.src = "rules";
    if (run.kind === "breakdown" && run.input && run.input.goalId && run.result && run.result.roadmap) c.attach = { goalId: run.input.goalId, roadmap: run.result.roadmap };
    return c;
  }
  // What a proposed time is checked against: the calendar, protected times and the day limit (so a plan can't quietly land on top of them).
  function envFor(ops) {
    const dates = []; (ops || []).forEach(function (o) { if (o && typeof o.date === "string") dates.push(o.date); });
    const st = readState();
    st.tasks.forEach(function (t) { if (t && t.date && (ops || []).some(function (o) { return o && o.op === "task.update" && o.id === t.id; })) dates.push(t.date); });
    if (!dates.length) return null;
    dates.sort();
    const from = dates[0], to = dates[dates.length - 1], SC = window.JarvisSchedule, P = store();
    let items = [];
    try { if (SC && SC.items) items = SC.items(PL.addDays(from, -1), PL.addDays(to, 1)); } catch (e) { items = []; }
    const lim = P && P.settings ? Number(P.settings().dailyLimitHours) : 0;
    return { busy: X.busyList(items, st.tasks, from, to), protected: settings.protected, limitMin: lim > 0 ? Math.round(lim * 60) : 0 };
  }

  function runEffects(effects, run) {
    const h = habits(), made = [], notes = [];
    effects.forEach(function (e) {
      if (e.kind !== "habit.create" || !h) return;
      const days = e.days && e.days.length ? e.days : null;
      const r = h.addHabit({ name: e.name, targetDays: days ? days.length : 7, ai: e.ai, goalId: e.goalId, locked: e.locked });
      if (!r || !r.ok) { notes.push("Habit “" + e.name + "”: " + ((r && r.error) || "couldn't be added")); return; }
      if (r.existed) { notes.push("You already had a habit called “" + e.name + "”."); return; }
      made.push(r.habit.id);
      if (e.time && h.planHabit) { const p = h.planHabit(r.habit.id, { time: e.time, times: e.times && e.times.length ? [e.time].concat(e.times) : undefined, days: days || [0, 1, 2, 3, 4, 5, 6], from: today(), duration: e.durationMin || "" }); if (p && p.ok === false && p.error) notes.push("Habit “" + e.name + "”: " + p.error); }
    });
    return { made: made, notes: notes };
  }

  // ops: the proposal's changes (you may have edited some); picked: the indexes you approved.
  function apply(runId, ops, picked) {
    const run = R.byId(runs, runId);
    if (!run || run.status !== "proposed") return fail("invalid", "That plan has already been dealt with.");
    const clean = [];
    for (let i = 0; i < ops.length; i++) {
      const v = S.checkOp(ops[i].op, ops[i]);
      clean.push(v.ok ? v.op : Object.assign({}, ops[i], { op: "invalid" }));
    }
    const before = readState();
    const res = A.apply(clean, picked, before, ctxFor(run));
    const st = res.state;
    let eff = { made: [], notes: [] };
    const c = commit(before, st, res.touched);
    if (!c.ok) return fail("save", c.error + " Nothing was changed.");
    eff = runEffects(res.effects, run);
    const summary = { counts: res.counts, skipped: res.skipped, notes: eff.notes };
    patchRun(runId, { status: "applied", applied: { at: now(), picked: picked.slice(), counts: res.counts, skipped: res.skipped.length, undo: res.undo, habitIds: eff.made, notes: eff.notes } });
    emit("runs");
    return { ok: true, summary: summary, run: R.byId(runs, runId) };
  }

  function undo(runId) {
    const run = R.byId(runs, runId);
    if (!run || run.status !== "applied" || !run.applied || !run.applied.undo) return fail("invalid", "There is nothing to undo for that plan.");
    const before = readState(), u = A.undo(before, run.applied.undo, { now: now() });
    const c = commit(before, u.state, u.touched);
    if (!c.ok) return fail("save", c.error + " Nothing was changed.");
    const h = habits();
    (run.applied.habitIds || []).forEach(function (id) { if (h && h.removeCreatedHabit) h.removeCreatedHabit(id); });
    patchRun(runId, { status: "undone", undoneAt: now() });
    emit("runs");
    return { ok: true, kept: u.kept, removed: u.removed };
  }
  // Plans you approved, newest first, that can still be taken back.
  function applied() { return runs.filter(function (r) { return r.status === "applied" && r.applied && r.applied.undo; }).sort(function (a, b) { return b.updatedAt - a.updatedAt; }).slice(0, 8); }
  function dismiss(runId) { const run = R.byId(runs, runId); if (!run) return; patchRun(runId, { status: "dismissed" }); emit("runs"); }

  /* ---------------- the server connection ---------------- */

  function check() {
    if (!signedIn()) return Promise.resolve(fail("signedOut", "Sign in to JARVIS to use AI planning."));
    return cloud().call("ai", { action: "status" }, { timeout: 25000 }).then(function (s) {
      saveState(R.noteSuccess(state, now())); emit("state");
      return { ok: true, status: s };
    }, function (err) {
      const e = R.friendlyError(err); saveState(R.noteFailure(state, e, now())); emit("state");
      return { ok: false, error: e };
    });
  }

  /* ---------------- the small things the screens need ---------------- */

  function setFeature(key, on) { return saveSettings(R.setFeature(settings, key, on, now())); }
  function setMaster(on) { return saveSettings(R.setMaster(settings, on, now())); }
  function addProtected(p) { const r = R.addProtected(settings, p, now(), core().uid); if (!r.ok) return r; return saveSettings(r.settings) ? r : { ok: false, error: "This phone couldn't save that." }; }
  function removeProtected(id) { return saveSettings(R.removeProtected(settings, id, now())); }
  function addInsight(text) { const next = R.addInsight(settings, text, now(), core().uid); return next === settings || saveSettings(next); }
  function removeInsight(id) { return saveSettings(R.removeInsight(settings, id, now())); }
  function setLock(taskId, on) {
    const h = habits(); if (!h) return false;
    const tasks = h.getTasks();
    if (!tasks.some(function (t) { return t.id === taskId; })) return false;
    h.commitTasks(tasks.map(function (t) { if (t.id !== taskId) return t; const n = Object.assign({}, t); if (on) n.locked = true; else delete n.locked; return n; }));
    emit("locks");
    return true;
  }
  function appendChat(msg) { saveChat(R.appendChat(chat, Object.assign({ at: now() }, msg))); }

  // After you finish a weekly review (or write a day's reflection), prepare the analysis. Never applies anything.
  function watchReviews() {
    const P = store(); if (!P || !P.subscribe) return;
    const seenW = {}, seenD = {}; let dayTimer = 0;
    const baseline = function () {
      P.all("weeks").forEach(function (w) { if (w && w.id) seenW[w.id] = Number(w.reviewedAt) || 0; });
      P.all("days").forEach(function (d) { if (d && d.id) seenD[d.id] = String(d.reflection || ""); });
    };
    baseline();
    P.subscribe(function (kind) {
      if (kind === "weeks") {
        P.all("weeks").forEach(function (w) {
          if (!w || !w.id || w.deletedAt) return;
          const r = Number(w.reviewedAt) || 0;
          if (r && r !== seenW[w.id]) { seenW[w.id] = r; if (w.weekStart) auto("review", { kind: "weekly", date: w.weekStart }); }
          else seenW[w.id] = r;
        });
      } else if (kind === "days") {
        let changedDate = "";
        P.all("days").forEach(function (d) {
          if (!d || !d.id || d.deletedAt) return;
          const t = String(d.reflection || "");
          if (t.trim() && t !== seenD[d.id] && d.date <= today()) changedDate = d.date;
          seenD[d.id] = t;
        });
        if (changedDate) { window.clearTimeout(dayTimer); dayTimer = window.setTimeout(function () { auto("review", { kind: "daily", date: changedDate }); }, 15000); }
      }
    });
  }

  function init() {
    if (started) return;
    started = true;
    load();
    window.setTimeout(watchReviews, 1500);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) { autoStart(); } });
    window.setTimeout(autoStart, 2500);
    window.setTimeout(autoStart, 9000);       // sign-in may complete a moment after the app starts
  }
  document.addEventListener("jarvis-ready-to-start", init);

  window.JarvisAI = {
    init: init, request: request, propose: propose, apply: apply, undo: undo, dismiss: dismiss, auto: auto, resume: resume, check: check,
    settings: function () { return settings; }, runs: function () { return runs.slice(); }, run: function (id) { return R.byId(runs, id); }, pending: function () { return R.pending(runs, now()); },
    applied: applied, state: function () { return state; }, chat: function () { return chat.slice(); }, appendChat: appendChat,
    contextFor: contextFor, readState: readState, preview: function (ops) { return A.preview(ops, readState(), { now: now(), today: today() }, envFor(ops)); },
    setFeature: setFeature, setMaster: setMaster, addProtected: addProtected, removeProtected: removeProtected, addInsight: addInsight, removeInsight: removeInsight, setLock: setLock,
    signedIn: signedIn, onChange: function (fn) { listeners.push(fn); return function () { const i = listeners.indexOf(fn); if (i !== -1) listeners.splice(i, 1); }; }
  };
})();
