/* ==========================================================================
   JARVIS — Goal planning: from a goal to a plan you approve.

   When you enter a goal with a date, JARVIS works out the whole plan from it (goal-planner-logic.js): quarterly goals, monthly goals, weekly goals, daily
   tasks, a habit, and a deadline on each. It works without the AI, without signing in, and costs nothing. The plan is shown on the same review screen as
   an AI plan: every row can be edited, left out, removed or locked (a locked item is never changed when the plan is adjusted later), the whole plan can
   be regenerated with different settings, and nothing exists until you approve it. Approving it can be undone.

   The tasks are given times at the same moment, hardest (deep work) first, around your calendar, your protected times (sleep, meals), your planner hours
   and the break you set (energy-schedule-logic.js), so what you approve is already a schedule.

   Later, when your progress changes, "Adjust my plan" works the same plan out again from where you are now and proposes only wording and deadline changes
   for what JARVIS made and you did not lock, plus anything new. Anything you made yourself is left alone.

     JarvisGoalPlan.plan(goalId, { auto, options })    works the plan out and opens the review (auto: the goal was just entered)
     JarvisGoalPlan.adjust(goalId)                      the same plan from where you are now, as changes to the plan that exists
     JarvisGoalPlan.regenerate(run, root, opts)         asks for new settings, then a new proposal for the same goal
     JarvisGoalPlan.hasPlan(goalId)                     is there a plan under this goal already?
     JarvisGoalPlan.driftOf(goalId)                     { state, text, ... } ahead of, level with or behind the time used
     JarvisGoalPlan.afterProgress(goalId)               said once, right after a change of progress, when the plan should be looked at
   ========================================================================== */

(function () {
  "use strict";

  const GP = window.JarvisGoalPlanner, E = window.JarvisEnergySchedule, SR = window.JarvisSmartRoadmap;
  if (!GP) return;

  function core() { return window.JarvisCore; }
  function esc(s) { return core().escapeHtml(s); }
  function H() { return window.JarvisHabits && window.JarvisHabits.getGoals ? window.JarvisHabits : null; }
  function A() { return window.JarvisPlanApp || null; }
  function AIc() { return window.JarvisAI && window.JarvisAI.propose ? window.JarvisAI : null; }
  function S() { const P = window.JarvisPlanStore; if (P && P.init) P.init(); return P || null; }
  function today() { return core().todayISODate(); }
  function goalById(id) { const h = H(); return h ? h.getGoals().filter(function (g) { return g && g.id === id; })[0] || null : null; }
  function say(text, label, fn) {
    const a = A();
    if (a && a.notice) { a.notice(text, label || "", fn); return; }
    core().showToast(text);
  }

  /* ---------------- the days it may plan on ---------------- */

  // The weekdays the planner is for (Planner hours), else Monday to Friday.
  function plannerDays() {
    try { const c = window.JarvisCalendar && window.JarvisCalendar.settings ? window.JarvisCalendar.settings() : null; const d = c && c.plan && Array.isArray(c.plan.days) ? c.plan.days : null; if (d && d.length) return d; } catch (e) { /* the default */ }
    return [1, 2, 3, 4, 5];
  }
  function remembered() { try { const v = JSON.parse(window.localStorage.getItem("jarvisGoalPlanOptions") || "null"); return v && typeof v === "object" ? v : {}; } catch (e) { return {}; } }
  function remember(o) { try { window.localStorage.setItem("jarvisGoalPlanOptions", JSON.stringify({ sessionsPerWeek: o.sessionsPerWeek, sessionMin: o.sessionMin })); } catch (e) { /* not remembered */ } }

  /* ---------------- times for the tasks ---------------- */

  // Gives every task of the proposal a time, day by day, hardest first. The plan's own tasks on one day are placed together so they do not collide.
  // The plan's habit is a short, light daily check: it is placed with the light work on every day the plan has tasks, so the tasks keep clear of its time,
  // and it takes the time it got on the first of those days.
  function placeTasks(ops) {
    const P = window.JarvisPlanner;
    if (!P || !P.scheduleFor || !E) return { placed: 0, left: 0, habit: "" };
    const byDate = {}, habit = ops.filter(function (op) { return op.op === "habit.create" && !op.time; })[0] || null, HREF = "__habit";
    ops.forEach(function (op) { if (op.op === "task.create" && op.date && !op.checkpoint) (byDate[op.date] = byDate[op.date] || []).push(op); });      // a checkpoint's own task is a deadline: it keeps its day, not a time
    let placed = 0, left = 0, habitAt = "";
    Object.keys(byDate).sort().forEach(function (date) {
      const list = byDate[date], items = list.map(function (op, i) { return { id: op.ref, text: op.text, energy: op.energy, priority: op.priority, order: i + 1, minutes: op.durationMin }; });
      if (habit) items.push({ id: HREF, text: habit.name, energy: "light", priority: "high", order: 0, minutes: Math.max(15, Number(habit.durationMin) || 0) });
      const res = P.scheduleFor(date, items);
      res.placements.forEach(function (x) {
        if (x.id === HREF) { if (!habitAt) habitAt = x.time; return; }
        const op = list.filter(function (o) { return o.ref === x.id; })[0]; if (op) { op.time = x.time; placed++; }
      });
      res.unplaced.forEach(function (u) { if (u.id !== HREF) left++; });
    });
    if (habit && habitAt) habit.time = habitAt;
    return { placed: placed, left: left, habit: habit && habitAt ? habitAt : "" };
  }

  /* ---------------- making a proposal ---------------- */

  function openReview(run) {
    const R = window.JarvisAIReview;
    if (R && run) R.open(run, {});
  }
  function optionsFor(goal, extra) {
    const o = Object.assign({}, remembered(), extra || {});
    return Object.assign({ today: today(), days: plannerDays() }, o);
  }
  // goalId -> { ok, run } | { ok: false, error }
  // A goal made in the steps has its numbers in metrics. The pacing planner reads one number (start, now, target), so it is given the first metric that has all three.
  function pacingGoal(g) {
    if (!isSmart(g) || !window.JarvisGoalsLogic) return g;
    const m = window.JarvisGoalsLogic.metrics(g).filter(function (x) { return x.startKnown && !x.waiting && x.kind !== "recurring" && x.target !== x.start && !(x.source && x.source.type === "tasks"); })[0];
    return m ? Object.assign({}, g, { trackMode: "numeric", hasNumericTarget: true, startValue: m.start, currentValue: m.current, targetValue: m.target, unit: m.unit, pacedBy: m.name }) : g;
  }
  function pacingNumber(g) { return pacingGoal(g) !== g; }
  function build(goalId, opts) {
    const g = goalById(goalId), ai = AIc();
    if (!g) return { ok: false, error: "That goal isn't there any more." };
    if (!ai) return { ok: false, error: "JARVIS planning isn't available right now." };
    const o = optionsFor(g, opts), pg = pacingGoal(g);
    const r = GP.generate(pg, o);
    if (!r.ok) return { ok: false, error: r.error };
    const t = placeTasks(r.ops);
    const notes = r.notes.slice();
    if (pg !== g) notes.unshift("This is a pacing plan for the number “" + pg.pacedBy + "”: the figures go in a straight line from where you are now to your target. It does not know what has to come first. Add checkpoints for a plan that follows your own steps.");
    if (t.placed) notes.push(t.placed + (t.placed === 1 ? " task was" : " tasks were") + " given a time: deep work first, around your calendar, protected times and planner hours.");
    if (t.habit) notes.push("The habit is set for " + E.clock(E.ENERGY ? Number(t.habit.slice(0, 2)) * 60 + Number(t.habit.slice(3)) : 0) + ", in a light-work stretch, so it shows in Planning, the Calendar and Home.");
    if (t.left) notes.push(t.left + (t.left === 1 ? " task" : " tasks") + " did not fit into your planner hours that day, so " + (t.left === 1 ? "it has" : "they have") + " no time yet.");
    const made = ai.propose("breakdown", { goalId: goalId, options: { sessionsPerWeek: GP.options(o).sessionsPerWeek, sessionMin: GP.options(o).sessionMin, quarters: GP.options(o).quarters, weeks: GP.options(o).weeks } },
      { summary: r.summary, questions: [], notes: notes, roadmap: r.roadmap, ops: r.ops }, { source: "rules", key: "breakdown|" + goalId });
    if (!made.ok) return { ok: false, error: made.error && made.error.message ? made.error.message : "That plan couldn't be made." };
    remember(GP.options(o));
    return { ok: true, run: made.run };
  }
  /* ---------------- a SMART goal: the rolling plan, from its checkpoints ---------------- */

  function isSmart(g) { return !!(g && g.framework && g.framework.v === 1); }
  function addDays(d, n) { return core().addDays ? core().addDays(d, n) : new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10); }
  // The longest free stretch on each of the next three weeks' days: what the plan places its sessions by, so it never stacks work on a full day.
  function freeMap() {
    const P = window.JarvisPlanner, out = {};
    if (!P || !P.freeMinutes) return null;
    for (let i = 0; i < 21; i++) { const d = addDays(today(), i), m = P.freeMinutes(d); if (m !== null && m !== undefined) out[d] = m; }
    return out;
  }
  function buildSmart(goalId, opts) {
    const g = goalById(goalId), ai = AIc();
    if (!g) return { ok: false, error: "That goal isn't there any more." };
    if (!ai || !SR) return { ok: false, error: "JARVIS planning isn't available right now." };
    const o = optionsFor(g, opts), cur = GP.options(o);
    const r = SR.plan(g, stateOf(), today(), { sessionsPerWeek: cur.sessionsPerWeek, sessionMin: cur.sessionMin, days: o.days, free: freeMap() || undefined, only: opts && opts.only });
    if (!r.ok) return r;
    const t = placeTasks(r.ops), notes = r.notes.slice();
    if (t.placed) notes.push(t.placed + (t.placed === 1 ? " task was" : " tasks were") + " given a time, around your calendar, protected times and planner hours.");
    if (t.left) notes.push(t.left + (t.left === 1 ? " task" : " tasks") + " did not fit into your planner hours that day, so " + (t.left === 1 ? "it has" : "they have") + " no time yet.");
    const made = ai.propose("breakdown", { goalId: goalId, options: { sessionsPerWeek: cur.sessionsPerWeek, sessionMin: cur.sessionMin }, rolling: true }, { summary: r.summary, questions: r.questions, notes: notes, roadmap: r.roadmap, ops: r.ops }, { source: "rules", key: "rolling|" + goalId });
    if (!made.ok) return { ok: false, error: made.error && made.error.message ? made.error.message : "That plan couldn't be made." };
    remember({ sessionsPerWeek: cur.sessionsPerWeek, sessionMin: cur.sessionMin });
    return { ok: true, run: made.run };
  }
  // A SMART goal with no checkpoints can't be planned by rules: what has to happen first is the person's to say (or the AI's to propose, for approval).
  function needsCheckpoints(goalId) {
    const a = A(), g = goalById(goalId); if (!a || !g) return;
    const ai = window.JarvisAIUI && window.JarvisAIUI.available && window.JarvisAIUI.available();
    a.openSheet({
      title: "What has to happen first?", submit: "", focus: '[data-sheet-act="cp-add"]',
      body: '<p>A plan that follows what must come first needs checkpoints: the things to reach, in order, with dates. JARVIS does not make them up.</p>' +
        '<div class="wz-choices"><button type="button" class="btn btn-primary" data-sheet-act="cp-add">Add checkpoints myself</button>' + (ai ? '<button type="button" class="btn btn-secondary" data-sheet-act="cp-ai">Ask JARVIS AI to propose them</button><p class="field-hint">The AI proposes checkpoints, dates and what comes after what. Anything it assumes is marked, and nothing is added until you approve it.</p>' : "") +
        '<button type="button" class="btn btn-secondary" data-sheet-act="cp-even">Show an even-pace guide instead</button><p class="field-hint">An even-pace guide splits the target evenly over time. It is a pace, not a plan: it does not know what has to come first.</p></div>',
      onAct: function (act) {
        a.closeSheet(true);
        window.setTimeout(function () {
          if (act === "cp-add") { if (window.JarvisSmartWizard) window.JarvisSmartWizard.open({ goalId: goalId, step: "timebound" }); }
          else if (act === "cp-ai") { if (window.JarvisAIUI && window.JarvisAIUI.planGoal) window.JarvisAIUI.planGoal(g); }
          else if (act === "cp-even") planEven(goalId);
        }, 80);
      }
    });
  }
  function planEven(goalId) {
    const r = build(goalId, {});
    if (!r.ok) { say(r.error); return false; }
    openReview(r.run);
    return true;
  }
  function plan(goalId, o) {
    const opts = o || {}, g = goalById(goalId);
    if (isSmart(g) && !opts.even) {
      // A new goal is planned for you: by JARVIS AI when it is on (proposed for your approval), else from your own checkpoints, else at an even pace from your numbers.
      const U = window.JarvisAIUI;
      if (opts.auto && !opts.noAi && U && U.canPlan && U.canPlan() && U.planGoal) { U.planGoal(g, function () { plan(goalId, Object.assign({}, opts, { noAi: true })); }); return true; }
      if (opts.auto && !window.JarvisGoalsLogic.milestones(g).length && pacingNumber(g)) return planEven(goalId);
      const r = buildSmart(goalId, Object.assign({}, opts.options || {}, { only: opts.only }));
      if (!r.ok) { if (r.needs === "checkpoints" && !opts.auto) needsCheckpoints(goalId); else if (r.needs === "checkpoints") say("Your goal is saved. Add checkpoints to plan it: what has to happen first, and by when.", "Add checkpoints", function () { needsCheckpoints(goalId); }); else say(r.error); return false; }
      openReview(r.run);
      return true;
    }
    const r = build(goalId, opts.options);
    if (!r.ok) { say(r.error); return false; }
    openReview(r.run);
    return true;
  }
  // The coming periods that have no plan yet (a quarter within 21 days, a month within 10, a week within 2): offered, never made on their own.
  function offers(goalId) { const g = goalById(goalId); return isSmart(g) && SR ? SR.offers(g, stateOf(), today()) : []; }
  function stateOf() {
    const s = S(), habits = H() && H().getHabits ? H().getHabits() : []; return s ? { nodes: s.all("nodes"), weeks: s.all("weeks"), tasks: H() ? H().getTasks() : [], habits: habits } : { nodes: [], weeks: [], tasks: [], habits: habits };
  }
  function adjust(goalId) {
    const g = goalById(goalId), ai = AIc();
    if (!g || !ai) { say("That goal isn't there any more."); return false; }
    const r = GP.replan(g, stateOf(), optionsFor(g));
    if (!r.ok) { say(r.error); return false; }
    if (!r.ops.length) { say("Your plan already matches where you are now." + (r.kept && r.kept.length ? " Items you changed or locked are kept as they are." : " Nothing needs changing.")); return false; }
    const t = placeTasks(r.ops);
    const notes = r.notes.slice();
    const lockedN = (r.kept || []).filter(function (k) { return k.why === "locked"; }).length, editedN = (r.kept || []).filter(function (k) { return k.why === "edited"; }).length;
    if (lockedN) notes.push(lockedN + (lockedN === 1 ? " item is" : " items are") + " locked and will not change.");
    if (editedN) notes.push(editedN + (editedN === 1 ? " item you changed is" : " items you changed are") + " kept as you wrote " + (editedN === 1 ? "it" : "them") + ".");
    const made = ai.propose("replan", { goalId: goalId }, { summary: r.summary, questions: [], notes: notes, roadmap: r.roadmap, ops: r.ops }, { source: "rules", key: "replan|" + goalId });
    if (!made.ok) { say(made.error && made.error.message ? made.error.message : "That couldn't be worked out."); return false; }
    openReview(made.run);
    return true;
  }
  function hasPlan(goalId) {
    const s = S(); if (!s) return false;
    // a plan is what the planner or the AI made for this goal: quarterly and monthly goals you wrote yourself do not stop you asking for one
    return s.all("nodes").some(function (n) { return n && !n.deletedAt && n.ai && n.smartGoalId === goalId && n.status !== "dropped" && (n.type === "priority" || n.type === "milestone"); });
  }

  /* ---------------- regenerate: new settings, a new proposal ---------------- */

  // Opened from the review screen's Regenerate button for a plan JARVIS made itself.
  function regenerate(run, root, reviewOpts) {
    const a = A(), goalId = run && run.input && run.input.goalId, g = goalById(goalId);
    if (!a || !g) { say("That goal isn't there any more."); return; }
    const cur = GP.options(Object.assign({ days: plannerDays() }, remembered(), run.input && run.input.options || {}));
    const body = '<p class="field-hint">Change how much of the plan you want and JARVIS works it out again. Nothing is applied until you approve it.</p>' +
      a.fSelect("sessionsPerWeek", "Focused sessions a week", [1, 2, 3, 4, 5, 6, 7].map(function (n) { return [String(n), String(n)]; }), String(cur.sessionsPerWeek)) +
      a.fSelect("sessionMin", "Minutes in a session", [15, 30, 45, 60, 90, 120, 180, 240].map(function (n) { return [String(n), n + " minutes"]; }), String(cur.sessionMin)) +
      a.fSelect("quarters", "Quarters to plan", [1, 2, 3, 4, 6, 8].map(function (n) { return [String(n), n + (n === 1 ? " quarter" : " quarters")]; }), String(cur.quarters)) +
      a.fSelect("weeks", "Weeks of daily tasks", [1, 2, 3, 4].map(function (n) { return [String(n), n + (n === 1 ? " week" : " weeks")]; }), String(cur.weeks));
    a.openSheet({
      title: "Plan it again", body: body, submit: "Make a new plan", focus: '[name="sessionsPerWeek"]',
      onSubmit: function (v) {
        const opts = { sessionsPerWeek: Number(v.sessionsPerWeek), sessionMin: Number(v.sessionMin), quarters: Number(v.quarters), weeks: Number(v.weeks) };
        window.setTimeout(function () { plan(goalId, { options: opts }); }, 80);
        return { ok: true };
      }
    });
  }

  /* ---------------- progress and the plan ---------------- */

  function pctOf(g) {
    const GL = window.JarvisGoalsLogic, h = H();
    try { const p = GL.progress(g, h ? h.getTasks() : []); return p && typeof p.pct === "number" ? p.pct : null; } catch (e) { return null; }
  }
  function driftOf(goalId) {
    const g = goalById(goalId);
    if (!g) return { state: "unknown", text: "" };
    return GP.drift(g, today(), pctOf(g));
  }
  // What the goal card says when the plan needs a look: nothing unless the goal has a plan and progress is clearly off the pace.
  function mondayOf(d) { const t = new Date(d + "T12:00:00Z"), k = (t.getUTCDay() + 6) % 7; t.setUTCDate(t.getUTCDate() - k); return t.toISOString().slice(0, 10); }
  // Is there a weekly goal for this goal in this week or a later one? A plan only reaches a few weeks ahead; when it has run out it says so.
  function weeksAhead(goalId) {
    const s = S(), mon = mondayOf(today());
    return !!s && s.all("weeks").some(function (w) { return w && !w.deletedAt && w.weekStart >= mon && (w.goals || []).some(function (x) { return x && x.goalId === goalId; }); });
  }
  function noteFor(goalId) {
    const g = goalById(goalId);
    if (!g || g.completed || !hasPlan(goalId)) return null;
    if (!weeksAhead(goalId) && g.targetDate && g.targetDate > today() && !(g.planNote && g.planNote.weekOf === mondayOf(today()))) {
      return { state: "extend", text: "This plan has no weekly goals or tasks for this week or after. Adjust it to plan the next weeks.", pct: Math.round(pctOf(g) || 0) };
    }
    const d = driftOf(goalId);
    if (d.state !== "behind" && d.state !== "ahead") return null;
    const pct = Math.round(pctOf(g) || 0), seen = g.planNote && typeof g.planNote.pct === "number" ? g.planNote.pct : null;
    if (seen !== null && Math.abs(pct - seen) < 5) return null;                 // you already looked at it (or said not now) at about this progress
    return { state: d.state, text: d.text, pct: pct };
  }
  function dismissNote(goalId) {
    const h = H(), g = goalById(goalId); if (!h || !g) return;
    h.commitGoals(h.getGoals().map(function (x) { return x.id === goalId ? Object.assign({}, x, { planNote: { pct: Math.round(pctOf(x) || 0), weekOf: mondayOf(today()), at: Date.now() } }) : x; }));
  }
  // Said (to screen readers; the goal card shows the same words with an Adjust plan button) right after progress changes put you off the pace of a plan.
  // It never opens anything and never takes the place of an Undo.
  function afterProgress(goalId) {
    const n = noteFor(goalId); if (!n) return;
    const el = document.getElementById("gdLive");
    if (el) { el.textContent = ""; window.setTimeout(function () { el.textContent = n.text + " The goal has an Adjust plan button."; }, 30); }
  }

  window.JarvisGoalPlan = { freeMap: freeMap, days: plannerDays, isSmart: isSmart, offers: offers, needsCheckpoints: needsCheckpoints, planEven: planEven, plan: plan, adjust: adjust, regenerate: regenerate, hasPlan: hasPlan, driftOf: driftOf, noteFor: noteFor, dismissNote: dismissNote, afterProgress: afterProgress, build: build };
})();
