/* ==========================================================================
   JARVIS — SMART goals: the guided creation (the screens; the rules are in smart-goal-logic.js).

   One sheet, one step at a time, so no page is a wall of fields:

     1  The basics        name, category, start, duration and target date, priority, where you are now
     2  SMART             Specific, Measurable, Achievable, Relevant, Time-bound: each its own page with guiding questions and examples
     3  Your SMART goal   the answers written as one statement you can read, change and approve

   Nothing is saved until step 3 is approved. The same steps open for an existing goal, filled in with what it has; saving keeps its progress, ticks, linked
   tasks and history, and never changes the plan that was approved from it (what the change means for the plan is offered as suggestions afterwards).

     JarvisSmartWizard.open({ goalId })      a new goal, or edit that goal
   ========================================================================== */

(function () {
  "use strict";

  const SG = window.JarvisSmartGoal, GL = window.JarvisGoalsLogic;
  if (!SG || !GL) return;

  function A() { return window.JarvisPlanApp || null; }
  function core() { return window.JarvisCore; }
  function esc(s) { return core().escapeHtml(s); }
  function H() { return window.JarvisHabits && window.JarvisHabits.getGoals ? window.JarvisHabits : null; }
  function today() { return core().todayISODate(); }

  let wz = null;          // { fw, step, goalId, errors, warnings, cpN, warned }
  const STEP_LABEL = { basics: "The basics", specific: "Specific", measurable: "Measurable", achievable: "Achievable", relevant: "Relevant", timebound: "Time-bound", statement: "Your SMART goal" };

  /* ---------------- small builders ---------------- */

  function err(key) { return wz && wz.errors && wz.errors[key] ? '<p class="sp-err" role="alert">' + esc(wz.errors[key]) + '</p>' : ""; }
  function field(id, label, control, hint, key) {
    return '<div class="form-row' + (wz.errors && wz.errors[key || id] ? " has-error" : "") + '"><label for="' + id + '">' + label + '</label>' + control + (hint ? '<p class="field-hint" id="' + id + '_h">' + esc(hint) + '</p>' : "") + err(key || id) + '</div>';
  }
  function text(id, label, value, o) {
    o = o || {};
    return field(id, label, '<input type="' + (o.type || "text") + '" id="' + id + '" name="' + id + '" value="' + esc(value === undefined || value === null ? "" : value) + '"' + (o.max ? ' maxlength="' + o.max + '"' : "") + (o.placeholder ? ' placeholder="' + esc(o.placeholder) + '"' : "") + (o.mode ? ' inputmode="' + o.mode + '"' : "") + ' autocomplete="off"' + (o.hint ? ' aria-describedby="' + id + '_h"' : "") + '>', o.hint, o.key);
  }
  function area(id, label, value, o) {
    o = o || {};
    return field(id, label, '<textarea id="' + id + '" name="' + id + '" rows="' + (o.rows || 3) + '" maxlength="' + (o.max || 600) + '" placeholder="' + esc(o.placeholder || "") + '"' + (o.hint ? ' aria-describedby="' + id + '_h"' : "") + '>' + esc(value || "") + '</textarea>', o.hint, o.key);
  }
  function select(id, label, options, value, hint, key) {
    return field(id, label, '<select id="' + id + '" name="' + id + '">' + options.map(function (x) { return '<option value="' + esc(x[0]) + '"' + (String(x[0]) === String(value) ? " selected" : "") + '>' + esc(x[1]) + '</option>'; }).join("") + '</select>', hint, key);
  }
  function lines(a) { return (a || []).join("\n"); }
  function steps() {
    const order = ["basics", "specific", "measurable", "achievable", "relevant", "timebound"];
    const at = wz.step === "statement" ? 3 : wz.step === "basics" ? 1 : 2;
    return '<ol class="wz-steps" aria-label="Steps"><li class="' + (at === 1 ? "is-on" : "is-done") + '">1 Basics</li><li class="' + (at === 2 ? "is-on" : at > 2 ? "is-done" : "") + '">2 SMART</li><li class="' + (at === 3 ? "is-on" : "") + '">3 Your goal</li></ol>' +
      (wz.step !== "basics" && wz.step !== "statement" ? '<div class="wz-smart" role="group" aria-label="SMART pages">' + SG.SMART_STEPS.map(function (s) { return '<button type="button" class="wz-chip' + (s === wz.step ? " is-on" : "") + '" data-sheet-act="wz-goto" data-step="' + s + '" aria-label="' + esc(STEP_LABEL[s]) + '"' + (s === wz.step ? ' aria-current="step"' : "") + '>' + SG.GUIDE[s].letter + '</button>'; }).join("") + '</div>' : "") + (order ? "" : "");
  }
  function warnings() { return wz.warnings && wz.warnings.length ? '<ul class="wz-warn" role="status">' + wz.warnings.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join("") + '</ul>' : ""; }

  /* ---------------- the pages ---------------- */

  function basicsHtml() {
    const b = wz.fw.basics, cats = GL.CATEGORIES.map(function (c) { return [c[0], c[1]]; }), key = GL.categoryKey(b.category), isStd = cats.some(function (c) { return c[0] === key; }) && key.indexOf("c:") !== 0;
    const dur = SG.durationKey(b.startDate, b.targetDate), label = SG.durationLabel(b.startDate, b.targetDate);
    return '<p class="wz-intro">' + esc(SG.GUIDE.basics.intro) + '</p>' +
      text("wz_name", "Goal name", b.name, { max: 80, placeholder: "e.g. Launch and grow my clothing brand", key: "name" }) +
      select("wz_category", "Category", [["", "Choose a category…"]].concat(cats).concat([["__custom", "My own category…"]]), isStd ? key : (b.category ? "__custom" : ""), "", "category") +
      '<div data-wz-custom class="' + (!isStd && b.category ? "" : "hidden") + '">' + text("wz_custom", "Your category", isStd ? "" : b.category, { max: 40, placeholder: "e.g. Travel", key: "category" }) + '</div>' +
      '<div class="form-row two-col"><div>' + text("wz_start", "Starting date", b.startDate, { type: "date", key: "startDate" }) + '</div><div>' + select("wz_duration", "Goal duration", SG.DURATIONS.map(function (d) { return [d.key, d.label]; }).concat([["custom", "Another length (set the date)"]]), dur, "") + '</div></div>' +
      text("wz_target", "Target date", b.targetDate, { type: "date", key: "targetDate", hint: label ? "That is " + label + " from the start." : "The day you want it finished by." }) +
      select("wz_priority", "Priority", [["high", "High"], ["medium", "Medium"], ["low", "Low"]], b.priority, "") +
      area("wz_situation", "Current situation or starting point", b.situation, { rows: 3, placeholder: "e.g. No product yet, $1,200 saved, weekends free", hint: "Where are you now? Say it in your own words." }) + picturesHtml(b.imageIds || []);
  }
  // Pictures from the Vision Board that stand for this goal (up to four). Nothing is uploaded here: the board is where pictures are added.
  function picturesHtml(selected) {
    const V = window.JarvisVision, pics = V && V.pictures ? V.pictures() : [];
    if (!pics.length) return "";
    return '<fieldset class="wz-pics"><legend>Pictures from your Vision Board (optional)</legend><p class="field-hint">Pick up to four that stand for this goal. They are shown with it.</p><div class="wz-pic-grid">' + pics.map(function (p) {
      return '<label class="wz-pic"><input type="checkbox" class="visually-hidden" name="wz_img" value="' + esc(p.id) + '"' + (selected.indexOf(p.id) !== -1 ? " checked" : "") + '><span class="wz-pic-img">' + (p.src ? '<img src="' + esc(p.src) + '" alt="' + esc(p.label) + '" loading="lazy">' : '<span class="wz-pic-none">' + esc(p.label) + '</span>') + '</span></label>';
    }).join("") + '</div></fieldset>';
  }
  // New goal, first page, nothing typed yet: JARVIS AI can draft the answers from a sentence (when it is on). The draft opens in these same steps, to read, change and approve.
  function aiStartHtml() {
    const U = window.JarvisAIUI;
    if (wz.step !== "basics" || wz.goalId || wz.note || wz.fw.basics.name || !U || !U.available || !U.available() || !U.draftGoal) return "";
    return '<div class="wz-ai"><button type="button" class="btn btn-secondary" data-sheet-act="wz-ai">Describe it in a sentence: JARVIS AI drafts the steps</button><p class="field-hint">You read and change every answer before anything is saved.</p></div>';
  }
  function guideFields(step) {
    return SG.GUIDE[step].fields.map(function (q) {
      return { q: q, id: "wz_" + step + "_" + q.key };
    });
  }
  function qArea(step, q, value, o) {
    const id = "wz_" + step + "_" + q.key;
    return area(id, '<span class="wz-q">' + esc(q.q) + '</span>', value, Object.assign({ rows: q.rows || 3, placeholder: q.example.replace(/^e\.g\. /, ""), key: q.key, hint: q.example.indexOf("e.g.") === 0 ? "" : "" }, o || {}));
  }
  function specificHtml() {
    const s = wz.fw.specific, g = SG.GUIDE.specific;
    return '<p class="wz-intro">' + esc(g.intro) + '</p>' + qArea("specific", g.fields[0], s.what) + qArea("specific", g.fields[1], s.success) + qArea("specific", g.fields[2], lines(s.outcomes), { hint: "One per line." });
  }
  // The exercises and books a metric can read its number from (JARVIS's own records: nothing to copy in).
  function exerciseChoices() {
    const E = window.JarvisExercises; let all = [];
    try { all = E && E.getExercises ? E.getExercises() : []; } catch (e) { all = []; }
    return [["", "Choose an exercise…"]].concat(all.map(function (x) { return [x.id, x.name]; }).sort(function (a, b) { return a[1] < b[1] ? -1 : 1; }));
  }
  function bookChoices() {
    const L = window.JarvisLearning; let all = [];
    try { if (L && L.store && L.store.init) { L.store.init(); all = L.store.list("books"); } } catch (e) { all = []; }
    return [["", "Choose a book…"]].concat(all.filter(function (b) { return b && b.id && b.status !== "completed"; }).map(function (b) { return [b.id, b.title + (b.totalPages ? " (" + b.totalPages + " pages)" : "")]; }));
  }
  function metricRow(m, i) {
    const GS = window.JarvisGoalSources, k = m.kind, kinds = SG.METRIC_KINDS, habits = H() && H().getHabits ? H().getHabits().filter(function (h) { return h && h.id && !h.archivedAt && !h.archived; }) : [];
    const src = m.source ? m.source.type : "manual", sourced = src !== "manual", isRec = k === "recurring" && !sourced, unitless = k === "money" || k === "percent" || isRec;
    return '<fieldset class="wz-row" data-row="metric" data-i="' + i + '"><legend>Metric ' + (i + 1) + '</legend>' +
      text("wz_m" + i + "_name", "What do you track?", m.name, { max: 60, placeholder: "e.g. Total sales", key: "metric_" + i + "_name" }) +
      (GS ? select("wz_m" + i + "_src", "Where does the number come from?", GS.TYPES, src, src === "tasks" ? "Each task you assign to this goal counts for points (small tasks 1, big ones more). Progress is the points done." : src === "workout" ? "Read from your workout records: you never type it." : src === "reading" ? "Read from the page you are on in a book." : "") : "") +
      (src === "workout" ? select("wz_m" + i + "_ex", "Which exercise?", exerciseChoices(), m.source.exerciseId || "", "", "metric_" + i + "_source") + select("wz_m" + i + "_measure", "Which number?", GS.MEASURES, m.source.measure || "heaviest", "") : "") +
      (src === "reading" ? select("wz_m" + i + "_book", "Which book?", bookChoices(), m.source.bookId || "", "Its total pages is the target unless you give one.", "metric_" + i + "_source") : "") +
      (sourced ? "" : select("wz_m" + i + "_kind", "What kind of number?", kinds, k, "")) +
      ((k === "number" || sourced) && src !== "tasks" ? text("wz_m" + i + "_unit", "Unit (optional)", m.unit, { max: 20, placeholder: src === "workout" ? "lb" : src === "reading" ? "pages" : "e.g. orders, lb, followers" }) : "") +
      '<div class="form-row two-col">' + (isRec || src === "tasks" || src === "reading" ? "" : '<div>' + text("wz_m" + i + "_start", k === "percent" ? "Starts at (%)" : "Starting point", m.start, { mode: "decimal", placeholder: k === "money" ? "e.g. 1200" : src === "workout" ? "your best now (optional)" : "", key: "metric_" + i + "_start" }) + '</div>') +
        '<div>' + text("wz_m" + i + "_target", isRec ? "How many times in total?" : src === "tasks" ? "Target points (optional)" : src === "reading" ? "Target page (optional)" : "Target", m.target, { mode: "decimal", placeholder: isRec ? "e.g. 48" : src === "tasks" ? "all the points assigned so far" : src === "reading" ? "the book's total pages" : "", key: "metric_" + i + "_target" }) + '</div></div>' +
      (!sourced && !isRec ? text("wz_m" + i + "_now", "Where I am now (optional)", m.current === undefined || m.current === m.start ? "" : m.current, { mode: "decimal", placeholder: "same as the starting point" }) : "") +
      (isRec && habits.length ? select("wz_m" + i + "_habit", "Count a habit's done days (optional)", [["", "No: I will log it myself"]].concat(habits.map(function (h) { return [h.id, h.name]; })), m.habitId || "", "The days that habit is ticked since the goal started are counted for you.") : "") +
      '<button type="button" class="btn btn-secondary" data-sheet-act="wz-del-metric" data-i="' + i + '" aria-label="Remove metric ' + (i + 1) + '">Remove this metric</button></fieldset>';
  }
  function measurableHtml() {
    const g = SG.GUIDE.measurable, m = wz.fw.measurable;
    return '<p class="wz-intro">' + esc(g.intro) + '</p>' + qArea("measurable", g.fields[0], m.how) + qArea("measurable", g.fields[1], m.startingPoint) +
      '<h3 class="wz-h">What metrics should I track?</h3><p class="field-hint">A goal can have several: money, a number, a percentage, or something you repeat. Each is tracked on its own, and progress is the average. Leave the list empty to measure by checkpoints alone.</p>' +
      m.metrics.map(metricRow).join("") + '<button type="button" class="btn btn-secondary" data-sheet-act="wz-add-metric">+ Add a metric</button>';
  }
  function achievableHtml() {
    const g = SG.GUIDE.achievable, a = wz.fw.achievable;
    return '<p class="wz-intro">' + esc(g.intro) + '</p>' + qArea("achievable", g.fields[0], lines(a.resources), { hint: "One per line." }) + qArea("achievable", g.fields[1], lines(a.skills), { hint: "One per line." }) +
      qArea("achievable", g.fields[2], lines(a.obstacles), { hint: "One per line." }) + qArea("achievable", g.fields[3], a.realistic);
  }
  function relevantHtml() {
    const g = SG.GUIDE.relevant, r = wz.fw.relevant;
    return '<p class="wz-intro">' + esc(g.intro) + '</p>' + qArea("relevant", g.fields[0], r.why) + qArea("relevant", g.fields[1], r.alignment) + qArea("relevant", g.fields[2], r.impact);
  }
  function cpRow(c, i) {
    const others = wz.fw.timebound.checkpoints.filter(function (x, j) { return j !== i; });
    return '<fieldset class="wz-row" data-row="cp" data-i="' + i + '"><legend>Checkpoint ' + (i + 1) + '</legend>' +
      text("wz_c" + i + "_text", "What has to be reached?", c.text, { max: 80, placeholder: "e.g. Samples approved", key: "cp_" + i + "_text" }) +
      text("wz_c" + i + "_due", "By when?", c.due, { type: "date", key: "cp_" + i + "_due" }) +
      text("wz_c" + i + "_req", "How will you know it is done?", c.requirement, { max: 200, placeholder: "e.g. 3 samples approved by the manufacturer", key: "cp_" + i + "_requirement" }) +
      select("wz_c" + i + "_pri", "Priority", [["", "Same as the goal"], ["high", "High"], ["medium", "Medium"], ["low", "Low"]], c.priority, "") +
      (others.length ? '<fieldset class="wz-after"><legend>Comes after (optional)</legend>' + others.map(function (o) { return '<label class="pw-check"><input type="checkbox" name="wz_c' + i + '_dep" value="' + esc(o.key) + '"' + (c.dependsOn.indexOf(o.key) !== -1 ? " checked" : "") + '> <span>' + esc(o.text || "Checkpoint " + (wz.fw.timebound.checkpoints.indexOf(o) + 1)) + '</span></label>'; }).join("") + '</fieldset>' : "") +
      '<details class="wz-more"' + (c.steps.length ? " open" : "") + '><summary>Steps toward it (optional)</summary>' + area("wz_c" + i + "_steps", "Your own steps, one per line", lines(c.steps), { rows: 3, max: 600, hint: "JARVIS turns these into weekly goals and tasks. It will not invent steps for you." }) + '</details>' +
      '<button type="button" class="btn btn-secondary" data-sheet-act="wz-del-cp" data-i="' + i + '" aria-label="Remove checkpoint ' + (i + 1) + '">Remove this checkpoint</button></fieldset>';
  }
  function timeboundHtml() {
    const g = SG.GUIDE.timebound, t = wz.fw.timebound, b = wz.fw.basics;
    return '<p class="wz-intro">' + esc(g.intro) + '</p>' +
      '<div class="form-row"><span class="wz-q">' + esc(g.fields[0].q) + '</span><p class="wz-fact">' + esc(b.targetDate ? SG.longDate(b.targetDate) + (SG.durationLabel(b.startDate, b.targetDate) ? " (" + SG.durationLabel(b.startDate, b.targetDate) + ")" : "") : "Not set yet") + ' <button type="button" class="ai-link" data-sheet-act="wz-goto" data-step="basics">Change</button></p></div>' +
      '<h3 class="wz-h">' + esc(g.fields[1].q) + '</h3><p class="field-hint">' + esc(g.fields[1].example) + '</p>' + err("checkpoints") +
      t.checkpoints.map(cpRow).join("") + '<button type="button" class="btn btn-secondary" data-sheet-act="wz-add-cp">+ Add a checkpoint</button>' +
      select("wz_review", g.fields[2].q, SG.REVIEW_EVERY, t.reviewEvery, "Weekly goal reviews happen in Planning. Monthly, quarterly and yearly reviews of this goal are on its dashboard.");
  }
  function statementHtml() {
    const q = SG.followUps(wz.fw), all = SG.validateAll(wz.fw, today());
    const bad = SG.STEPS.filter(function (s) { return s !== "statement" && !all.results[s].ok; });
    return '<p class="wz-intro">' + esc(SG.GUIDE.statement.intro) + ' It is written from your answers. It is not an AI.</p>' +
      (bad.length ? '<div class="wz-todo" role="alert"><strong>Before you can approve it:</strong><ul>' + bad.map(function (s) { return '<li>' + esc(STEP_LABEL[s]) + ': ' + esc(Object.keys(all.results[s].errors).map(function (k) { return all.results[s].errors[k]; })[0]) + ' <button type="button" class="ai-link" data-sheet-act="wz-goto" data-step="' + s + '">Fix it</button></li>'; }).join("") + '</ul></div>' : "") +
      area("wz_statement", "Your SMART goal", wz.fw.statement, { rows: 10, max: 1600, key: "statement", hint: "Change any word. What you approve here is saved as your goal." }) +
      '<button type="button" class="btn btn-secondary" data-sheet-act="wz-rebuild">Write it again from my answers</button>' +
      (q.length ? '<div class="wz-asks"><h3 class="wz-h">Still open</h3><p class="field-hint">JARVIS will not guess these. You can approve the goal now and answer them later.</p><ul>' + q.map(function (x) { return '<li>' + esc(x.text) + ' <button type="button" class="ai-link" data-sheet-act="wz-goto" data-step="' + x.step + '">Answer it</button></li>'; }).join("") + '</ul></div>' : "") +
      '<p class="field-hint">Approving saves the goal and then shows the roadmap built from your checkpoints for you to review. Nothing in it exists until you approve that too.</p>';
  }

  /* ---------------- reading the page back ---------------- */

  function val(root, id) { const e = root.querySelector("#" + id); return e ? e.value : ""; }
  // changed: the id of the field that was just changed (the three date fields move together), or "".
  function collect(root, changed) {
    const fw = wz.fw;
    if (!root) return;
    if (wz.step === "basics") {
      const b = fw.basics, cat = val(root, "wz_category"), oldDur = SG.durationKey(b.startDate, b.targetDate);
      b.name = val(root, "wz_name"); b.category = cat === "__custom" ? val(root, "wz_custom") : cat;
      const start = val(root, "wz_start"), typed = val(root, "wz_target"), dur = val(root, "wz_duration");
      b.startDate = start; b.priority = val(root, "wz_priority") || "medium"; b.situation = val(root, "wz_situation");
      if (changed === "wz_duration" && dur !== "custom") b.targetDate = SG.targetFromDuration(start, dur) || typed;
      else if (changed === "wz_start" && oldDur !== "custom") b.targetDate = SG.targetFromDuration(start, oldDur) || typed;
      else b.targetDate = typed;
      b.duration = SG.durationKey(b.startDate, b.targetDate);
      if (root.querySelector('input[name="wz_img"]')) b.imageIds = Array.prototype.map.call(root.querySelectorAll('input[name="wz_img"]:checked'), function (e) { return e.value; }).slice(0, 4);
    } else if (wz.step === "specific") {
      fw.specific.what = val(root, "wz_specific_what"); fw.specific.success = val(root, "wz_specific_success"); fw.specific.outcomes = val(root, "wz_specific_outcomes").split(/\r?\n/);
    } else if (wz.step === "measurable") {
      fw.measurable.how = val(root, "wz_measurable_how"); fw.measurable.startingPoint = val(root, "wz_measurable_startingPoint");
      fw.measurable.metrics.forEach(function (m, i) {
        m.name = val(root, "wz_m" + i + "_name"); m.kind = val(root, "wz_m" + i + "_kind") || m.kind;
        const sr = root.querySelector("#wz_m" + i + "_src"), st = sr ? sr.value : (m.source ? m.source.type : "manual");
        if (st === "tasks") m.source = { type: "tasks" };
        else if (st === "workout") m.source = { type: "workout", exerciseId: val(root, "wz_m" + i + "_ex"), measure: val(root, "wz_m" + i + "_measure") || "heaviest" };
        else if (st === "reading") m.source = { type: "reading", bookId: val(root, "wz_m" + i + "_book") };
        else delete m.source;
        if (m.source) m.kind = "number";
        const u = root.querySelector("#wz_m" + i + "_unit"); if (u) m.unit = u.value; else if (m.kind === "money") m.unit = "$"; else if (m.kind === "percent") m.unit = "%";
        const s = root.querySelector("#wz_m" + i + "_start"); if (s) m.start = s.value.trim(); else if (m.kind === "recurring" || (m.source && m.source.type !== "workout")) m.start = "";
        const nw = root.querySelector("#wz_m" + i + "_now"); if (nw) { const v = nw.value.trim(); if (v !== "") m.current = v; else delete m.current; }
        m.target = val(root, "wz_m" + i + "_target").trim();
        const h = root.querySelector("#wz_m" + i + "_habit"); if (h) m.habitId = h.value || undefined;
      });
    } else if (wz.step === "achievable") {
      const a = fw.achievable; a.resources = val(root, "wz_achievable_resources").split(/\r?\n/); a.skills = val(root, "wz_achievable_skills").split(/\r?\n/); a.obstacles = val(root, "wz_achievable_obstacles").split(/\r?\n/); a.realistic = val(root, "wz_achievable_realistic");
    } else if (wz.step === "relevant") {
      fw.relevant.why = val(root, "wz_relevant_why"); fw.relevant.alignment = val(root, "wz_relevant_alignment"); fw.relevant.impact = val(root, "wz_relevant_impact");
    } else if (wz.step === "timebound") {
      fw.timebound.reviewEvery = val(root, "wz_review") || "weekly";
      fw.timebound.checkpoints.forEach(function (c, i) {
        c.text = val(root, "wz_c" + i + "_text"); c.due = val(root, "wz_c" + i + "_due"); c.requirement = val(root, "wz_c" + i + "_req"); c.priority = val(root, "wz_c" + i + "_pri");
        c.dependsOn = Array.prototype.map.call(root.querySelectorAll('input[name="wz_c' + i + '_dep"]:checked'), function (x) { return x.value; });
        c.steps = val(root, "wz_c" + i + "_steps").split(/\r?\n/);
      });
    } else if (wz.step === "statement") {
      const t = val(root, "wz_statement"); if (t !== wz.fw.statement) wz.fw.statementEdited = true; wz.fw.statement = t;
    }
    wz.fw = SG.clean(wz.fw);
    // clean() drops the editing keys; put them back so the rows keep their identity
    keepKeys();
  }
  let KEYS = { cp: [], m: [] };
  function keepKeys() {
    wz.fw.timebound.checkpoints.forEach(function (c, i) { if (!c.key) c.key = (KEYS.cp[i] || "k" + (++wz.cpN)); });
    wz.fw.measurable.metrics.forEach(function (m, i) { if (!m.key) m.key = KEYS.m[i] || "m" + (++wz.cpN); });
  }
  function rememberKeys() { KEYS.cp = wz.fw.timebound.checkpoints.map(function (c) { return c.key; }); KEYS.m = wz.fw.measurable.metrics.map(function (m) { return m.key; }); }

  /* ---------------- drawing ---------------- */

  function titleFor() { return wz.step === "statement" ? (wz.goalId ? "Review your SMART goal" : "Your SMART goal") : (wz.goalId ? "Edit SMART goal" : "New SMART goal") + " · " + STEP_LABEL[wz.step]; }
  function pageHtml() {
    return { basics: basicsHtml, specific: specificHtml, measurable: measurableHtml, achievable: achievableHtml, relevant: relevantHtml, timebound: timeboundHtml, statement: statementHtml }[wz.step]();
  }
  function navHtml() {
    const order = SG.STEPS, i = order.indexOf(wz.step), last = wz.step === "statement";
    return '<div class="wz-nav">' + (i > 0 ? '<button type="button" class="btn btn-secondary" data-sheet-act="wz-back">Back</button>' : "") +
      (last ? '<button type="button" class="btn btn-primary" data-sheet-act="wz-approve">' + (wz.goalId ? "Approve and save" : "Approve and create goal") + '</button>' : '<button type="button" class="btn btn-primary" data-sheet-act="wz-next">' + (wz.step === "timebound" ? "Write my SMART goal" : "Next") + '</button>') + '</div>';
  }
  function draw(root) {
    const body = root.querySelector("[data-wz-body]");
    if (!body) return;
    body.innerHTML = steps() + (wz.note ? '<p class="wz-note" role="status">' + esc(wz.note) + '</p>' : "") + '<div class="wz-page">' + pageHtml() + aiStartHtml() + '</div>' + warnings() + navHtml();
    const t = root.querySelector("#spSheetTitle"); if (t) t.textContent = titleFor();
    const custom = root.querySelector("[data-wz-custom]"), sel = root.querySelector("#wz_category");
    if (custom && sel) custom.classList.toggle("hidden", sel.value !== "__custom");
  }
  function go(root, step) {
    collect(root);
    wz.step = step; wz.errors = {}; wz.warnings = [];
    if (step === "statement" && !wz.fw.statementEdited) wz.fw.statement = SG.statement(wz.fw);
    rememberKeys(); draw(root);
    const body = root.querySelector(".sp-sheet"); if (body) body.scrollTop = 0;
    const first = root.querySelector(".wz-page input:not([type=checkbox]), .wz-page textarea, .wz-page select"); if (first) first.focus();
  }
  function next(root) {
    collect(root);
    const v = SG.validate(wz.fw, wz.step, today());
    if (!v.ok) { wz.errors = v.errors; wz.warnings = v.warnings; draw(root); const bad = root.querySelector(".has-error input, .has-error textarea, .has-error select"); if (bad) bad.focus(); return; }
    // warnings are shown once; moving on again goes through
    if (v.warnings.length && wz.warned !== wz.step + "|" + v.warnings.join("|")) { wz.warned = wz.step + "|" + v.warnings.join("|"); wz.warnings = v.warnings.concat(["Press Next again to continue anyway."]); wz.errors = {}; draw(root); return; }
    wz.warned = "";
    const i = SG.STEPS.indexOf(wz.step); go(root, SG.STEPS[Math.min(SG.STEPS.length - 1, i + 1)]);
  }
  function back(root) { const i = SG.STEPS.indexOf(wz.step); go(root, SG.STEPS[Math.max(0, i - 1)]); }

  /* ---------------- approving ---------------- */

  function approve(root) {
    collect(root);
    const a = A(), h = H(); if (!a || !h) return;
    const all = SG.validateAll(wz.fw, today());
    if (!all.ok) { wz.errors = all.results[all.firstBad].errors; wz.warnings = []; wz.step = all.firstBad; draw(root); const bad = root.querySelector(".has-error input, .has-error textarea, .has-error select"); if (bad) bad.focus(); return; }
    wz.fw.approvedAt = Date.now();
    const goals = h.getGoals().slice(), before = goals;
    const r = SG.save(goals, wz.fw, { now: Date.now(), makeId: function (p) { return core().uid(p); } }, wz.goalId || "");
    if (!r.ok) { wz.errors = r.errors || {}; wz.step = r.firstBad || wz.step; draw(root); return; }
    if (!h.commitGoals(r.goals)) { wz.errors = { statement: "The browser would not save that. Nothing was changed." }; draw(root); return; }
    const id = r.goal.id, changes = r.changes, editing = !!wz.goalId, name = r.goal.name;
    a.closeSheet(true, true);
    wz = null;
    document.dispatchEvent(new CustomEvent("jarvis-goals-changed"));
    if (window.JarvisGoals && window.JarvisGoals.afterSmartSaved) window.JarvisGoals.afterSmartSaved({ goalId: id, name: name, editing: editing, changes: changes, undo: function () { return h.commitGoals(before); } });
  }

  /* ---------------- the sheet ---------------- */

  function open(o) {
    const a = A(), h = H();
    if (!a || !h) return;
    const g = o && o.goalId ? h.getGoals().filter(function (x) { return x.id === o.goalId; })[0] : null;
    if (o && o.goalId && !g) { core().showToast("That goal isn't there any more."); return; }
    const fw = g ? SG.fromGoal(g, today()) : (o && o.draft ? o.draft : SG.blank(today()));
    wz = { fw: fw, step: o && SG.STEPS.indexOf(o.step) !== -1 ? o.step : "basics", goalId: g ? g.id : "", errors: {}, warnings: [], cpN: 0, warned: "", note: o && o.note ? String(o.note) : "" };
    fw.timebound.checkpoints.forEach(function (c, i) { c.key = c.key || "k" + (++wz.cpN); });
    fw.measurable.metrics.forEach(function (m) { m.key = m.key || "m" + (++wz.cpN); });
    rememberKeys();
    a.openSheet({
      title: titleFor(), body: '<div data-wz-body class="wz"></div>', submit: "", focus: "#wz_name",
      onOpen: function (root) {
        draw(root);
        root.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target && e.target.tagName === "INPUT" && e.target.type !== "checkbox" && wz) { e.preventDefault(); if (wz.step === "statement") return; next(root); } });
      },
      onChange: function (el, root) {
        if (!wz) return;
        if (el.id === "wz_category") { const c = root.querySelector("[data-wz-custom]"); if (c) c.classList.toggle("hidden", el.value !== "__custom"); if (el.value === "__custom") { const f = root.querySelector("#wz_custom"); if (f) f.focus(); } return; }
        if (el.id === "wz_duration" || el.id === "wz_start" || el.id === "wz_target") { collect(root, el.id); draw(root); const f = root.querySelector("#" + el.id); if (f) f.focus(); return; }
        if (/^wz_m\d+_(kind|src)$/.test(el.id)) { collect(root); draw(root); const f = root.querySelector("#" + el.id); if (f) f.focus(); }
      },
      onAct: function (act, el, root) {
        if (!wz) return;
        if (act === "wz-next") next(root);
        else if (act === "wz-back") back(root);
        else if (act === "wz-goto") go(root, el.getAttribute("data-step"));
        else if (act === "wz-approve") approve(root);
        else if (act === "wz-ai") { const U = window.JarvisAIUI; if (U && U.draftGoal) U.draftGoal(""); }
        else if (act === "wz-rebuild") { collect(root); wz.fw.statement = SG.statement(wz.fw); wz.fw.statementEdited = false; draw(root); }
        else if (act === "wz-add-metric") { collect(root); wz.fw.measurable.metrics.push({ key: "m" + (++wz.cpN), name: "", kind: "number", unit: "", start: "", target: "", weight: 1 }); rememberKeys(); draw(root); const f = root.querySelector("#wz_m" + (wz.fw.measurable.metrics.length - 1) + "_name"); if (f) f.focus(); }
        else if (act === "wz-del-metric") { collect(root); wz.fw.measurable.metrics.splice(Number(el.getAttribute("data-i")), 1); rememberKeys(); draw(root); }
        else if (act === "wz-add-cp") { collect(root); wz.fw.timebound.checkpoints.push({ key: "k" + (++wz.cpN), text: "", due: "", requirement: "", priority: "", dependsOn: [], steps: [] }); rememberKeys(); draw(root); const f = root.querySelector("#wz_c" + (wz.fw.timebound.checkpoints.length - 1) + "_text"); if (f) f.focus(); }
        else if (act === "wz-del-cp") { collect(root); const i = Number(el.getAttribute("data-i")), key = wz.fw.timebound.checkpoints[i] && wz.fw.timebound.checkpoints[i].key; wz.fw.timebound.checkpoints.splice(i, 1); wz.fw.timebound.checkpoints.forEach(function (c) { c.dependsOn = c.dependsOn.filter(function (d) { return d !== key; }); }); rememberKeys(); draw(root); }
      },
      onClose: function () { wz = null; }
    });
  }

  window.JarvisSmartWizard = { open: open };
})();
