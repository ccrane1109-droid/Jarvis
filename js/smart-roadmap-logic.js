/* ==========================================================================
   JARVIS — SMART goals: the roadmap, built a period at a time (pure functions: no page, storage or network, so they can be tested outside the browser).

   THIS IS A RULE-BASED PLANNER, NOT AN AI. It organises what the person wrote: the checkpoints of the goal (what has to happen, by when, how you will
   know it is done, and what comes after what). It does not know what a clothing brand or a book needs; it cannot propose phases, steps or numbers.
   It never makes up a date, a number, a requirement or a step. Where one is missing it says so and asks. (The AI route, when it is on, is what proposes
   checkpoints, dependencies and assumptions; everything it proposes is flagged and needs the person's approval. See ai-schemas.js / ai-prompts.js.)

   The hierarchy, and what each level is made of:

     SMART goal
       Yearly objective     one for each year that holds checkpoints: reach those checkpoints          made when the goal is approved (the whole span)
         Quarterly goal     the checkpoints in play this quarter                                        made for the quarter that is coming up
           Monthly goal     the checkpoints in play this month                                          made for the month that is coming up
             Weekly goal    the checkpoint being worked on and the steps the person gave for it         made for the week that is coming up
               Task         the person's own steps, time to work on the checkpoint, the day a            made for the week that is coming up, on days that have room
                            checkpoint is due, and a weekly note of where the numbers are

   Rolling: only the coming periods are detailed. As a period gets close (a quarter within 21 days, a month within 10, a week within 2) it shows up in
   missing() and the person is offered its plan. Nothing is made until it is approved on the review screen.

   Every plan item carries: an objective (its title), a measurable completion requirement (criteria: the checkpoints' own requirements), a deadline (due),
   a priority, its parent, what it comes after (dependsOn) and the checkpoints it works toward. A checkpoint that depends on another is only "in play"
   once the one before it is done, or is in play with it.
   ========================================================================== */

(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./goals-logic.js"), require("./smart-progress-logic.js"));
  else root.JarvisSmartRoadmap = factory(root.JarvisGoalsLogic, root.JarvisSmartProgress);
})(typeof self !== "undefined" ? self : this, function (GL, SP) {
  "use strict";

  const AHEAD = { quarter: 21, month: 10, week: 2 };      // how close a period has to be before its plan is offered (days)
  const DEFAULTS = { sessionsPerWeek: 2, sessionMin: 60, days: [1, 2, 3, 4, 5], maxPerDay: 1 };
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function list(v) { return Array.isArray(v) ? v : []; }
  function isDate(d) { return GL.isDate(d); }
  function pad(n) { return String(n).padStart(2, "0"); }
  function oneLine(s, max) { return String(s === undefined || s === null ? "" : s).replace(/\s+/g, " ").trim().slice(0, max); }
  function rank(p) { return p === "high" ? 0 : p === "low" ? 2 : 1; }
  function best(ps, fallback) { let r = 3, out = ""; ps.forEach(function (p) { if (p && rank(p) < r) { r = rank(p); out = p; } }); return out || fallback || "medium"; }

  /* ---------------- periods ---------------- */

  function quarterOf(d) { return Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1; }
  function quarterRange(y, q) { const m = (q - 1) * 3 + 1; return { start: y + "-" + pad(m) + "-01", end: new Date(Date.UTC(y, m + 2, 0)).toISOString().slice(0, 10) }; }
  function monthRange(key) { return { start: key + "-01", end: new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)), 0)).toISOString().slice(0, 10) }; }
  function mondayOf(d) { const t = new Date(d + "T12:00:00Z"), k = (t.getUTCDay() + 6) % 7; return GL.addDays(d, -k); }
  function nextMonth(key) { const y = Number(key.slice(0, 4)), m = Number(key.slice(5, 7)); return m === 12 ? (y + 1) + "-01" : y + "-" + pad(m + 1); }
  function qLabel(y, q) { return "Q" + q + " " + y; }
  function mLabel(key) { return MONTHS[Number(key.slice(5, 7)) - 1] + (key.slice(0, 4) ? " " + key.slice(0, 4) : ""); }
  function shortDate(d) { return isDate(d) ? new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : ""; }

  // The periods the goal needs detail for now, within the goal's own span. The current one always; the next one when it is close.
  // -> { quarters: [{ year, quarter, key, start, end }], months: [{ key, start, end }], weeks: [{ start, end }], years: [year...] }
  function window(g, today) {
    const start = GL.startOf(g) || today, end = isDate(g.targetDate) ? g.targetDate : "9999-12-31", from = start > today ? start : today;
    const out = { quarters: [], months: [], weeks: [], years: [] };
    if (!isDate(today) || from > end) return out;
    const inSpan = function (r) { return r.end >= from && r.start <= end; };
    const y0 = Number(from.slice(0, 4)), y1 = Number(end.slice(0, 4));
    for (let y = y0; y <= y1 && y <= y0 + 10; y++) out.years.push(y);
    const q0 = { year: y0, quarter: quarterOf(from) }, qr = quarterRange(q0.year, q0.quarter);
    out.quarters.push(Object.assign({ key: q0.year + "-Q" + q0.quarter }, q0, qr));
    const nq = q0.quarter === 4 ? { year: q0.year + 1, quarter: 1 } : { year: q0.year, quarter: q0.quarter + 1 }, nqr = quarterRange(nq.year, nq.quarter);
    if (GL.diffDays(today, nqr.start) <= AHEAD.quarter) out.quarters.push(Object.assign({ key: nq.year + "-Q" + nq.quarter }, nq, nqr));
    const m0 = from.slice(0, 7), mr = monthRange(m0), nm = nextMonth(m0), nmr = monthRange(nm);
    out.months.push(Object.assign({ key: m0 }, mr));
    if (GL.diffDays(today, nmr.start) <= AHEAD.month) out.months.push(Object.assign({ key: nm }, nmr));
    const w0 = mondayOf(from), w1 = GL.addDays(w0, 7);
    out.weeks.push({ start: w0, end: GL.addDays(w0, 6) });
    if (GL.diffDays(today, w1) <= AHEAD.week) out.weeks.push({ start: w1, end: GL.addDays(w1, 6) });
    out.quarters = out.quarters.filter(inSpan); out.months = out.months.filter(inSpan); out.weeks = out.weeks.filter(inSpan);
    return out;
  }

  /* ---------------- what the plan holds now ---------------- */

  function mine(n, g) { return isObj(n) && !n.deletedAt && n.status !== "dropped" && n.smartGoalId === g.id; }
  function nodesOf(g, state) { return list(state && state.nodes).filter(function (n) { return mine(n, g); }); }
  function weekGoalsOf(g, state) {
    const out = [];
    list(state && state.weeks).forEach(function (w) { if (isObj(w) && !w.deletedAt) list(w.goals).forEach(function (x) { if (isObj(x) && x.goalId === g.id) out.push(Object.assign({}, x, { weekStart: w.weekStart || (typeof w.id === "string" ? w.id.slice(3) : "") })); }); });
    return out;
  }
  // The periods of the window that have no plan item yet (so no plan is offered twice). -> { years: [year], quarters: [window quarter], months: [..], weeks: [..] }
  function missing(g, state, today) {
    const w = window(g, today), nodes = nodesOf(g, state), wgs = weekGoalsOf(g, state);
    const hasQ = function (q) { return nodes.some(function (n) { return n.type === "priority" && n.year === q.year && n.quarter === q.quarter; }); };
    const hasM = function (m) { return nodes.some(function (n) { return n.type === "milestone" && n.month === m.key; }); };
    const hasW = function (k) { return wgs.some(function (x) { return mondayOf(x.weekStart) === k.start; }); };
    const cps = SP.checkpoints(g, state && state.tasks, today);
    const yearsWithCps = {}; cps.forEach(function (c) { if (c.due) yearsWithCps[c.due.slice(0, 4)] = true; });
    return { years: w.years.filter(function (y) { return yearsWithCps[String(y)] && !nodes.some(function (n) { return n.type === "objective" && n.year === y; }); }),
      quarters: w.quarters.filter(function (q) { return !hasQ(q); }), months: w.months.filter(function (m) { return !hasM(m); }), weeks: w.weeks.filter(function (k) { return !hasW(k); }) };
  }
  // The next things that are ready to be planned, as short messages for the dashboard: only a period that is close, and that has nothing yet.
  function offers(g, state, today) {
    if (!g || g.completed) return [];
    const m = missing(g, state, today), out = [];
    if (!SP.checkpoints(g, state && state.tasks, today).some(function (c) { return !c.done; })) return out;
    m.quarters.forEach(function (q) { out.push({ level: "quarter", key: q.key, label: qLabel(q.year, q.quarter), text: qLabel(q.year, q.quarter) + " has no quarterly goal yet." }); });
    m.months.forEach(function (x) { out.push({ level: "month", key: x.key, label: mLabel(x.key), text: mLabel(x.key) + " has no monthly goal yet." }); });
    m.weeks.forEach(function (k) { out.push({ level: "week", key: k.start, label: "Week of " + shortDate(k.start), text: "The week of " + shortDate(k.start) + " has no weekly goal yet." }); });
    if (!out.length && m.years.length) m.years.forEach(function (y) { out.push({ level: "year", key: String(y), label: String(y), text: y + " has checkpoints but no yearly objective yet." }); });
    return out;
  }

  /* ---------------- which checkpoints are "in play" ---------------- */

  function title(cps, max) {
    const names = cps.map(function (c) { return c.text; });
    let s = names.slice(0, 2).join(" and "); if (names.length > 2) s = names[0] + ", " + names[1] + " +" + (names.length - 2);
    return oneLine(s, max || 100);
  }
  // The checkpoints being worked on during a period: not done, due in or before it (overdue ones too), and ready (what they come after is done or is in the
  // period too). When nothing is due yet, the next ready one, so there is always something to work toward.
  function inPlay(all, range, today) {
    const open = all.filter(function (c) { return !c.done; });
    const inIds = {};
    let due = open.filter(function (c) { return c.due && c.due <= range.end; });
    due.forEach(function (c) { inIds[c.id] = true; });
    due = due.filter(function (c) { return c.dependsOn.every(function (d) { const dep = all.filter(function (x) { return x.id === d; })[0]; return !dep || dep.done || inIds[dep.id]; }); });
    if (due.length) return { cps: due.slice(0, 4), reason: "due" };
    const next = open.filter(function (c) { return c.ready; })[0];
    return next ? { cps: [next], reason: "next" } : { cps: [], reason: "none" };
  }
  function criteriaOf(cps) {
    return oneLine(cps.map(function (c) { return c.requirement ? c.text + ": " + c.requirement : "Reach “" + c.text + "”" + (c.due ? " by " + shortDate(c.due) : ""); }).join("; "), 480);
  }

  /* ---------------- making the ops ---------------- */

  function findNode(nodes, f) { return nodes.filter(f)[0] || null; }
  // The plan for a goal, as ops for the review screen. state: { nodes, weeks, tasks }; o: { sessionsPerWeek, sessionMin, days, free: { date: minutes }, maxPerDay, only: ["year","quarter","month","week"] }.
  // -> { ok, summary, notes, questions, ops, roadmap, stats } | { ok: false, error, needs }
  function plan(g, state, today, o) {
    const opt = Object.assign({}, DEFAULTS, o || {}), st = state || {}, notes = [], questions = [], ops = [];
    if (!isObj(g) || !g.id) return { ok: false, error: "That goal isn't there any more.", needs: "goal" };
    if (!isDate(g.targetDate)) return { ok: false, error: "The goal needs a target date.", needs: "date" };
    if (g.targetDate < today) return { ok: false, error: "The target date has already passed. Move it to plan further.", needs: "date" };
    const all = SP.checkpoints(g, st.tasks, today);
    if (!all.length) return { ok: false, error: "This goal has no checkpoints yet. A rule-based plan can only organise checkpoints you write; it can't tell what has to happen first. Add checkpoints, or ask JARVIS AI to propose some for your approval.", needs: "checkpoints",
      questions: ["What has to happen first, and by when? Add checkpoints with dates and how you will know each is done."] };
    if (!all.some(function (c) { return !c.done; })) return { ok: false, error: "Every checkpoint is done. Add the next ones to keep planning.", needs: "checkpoints" };
    const only = Array.isArray(opt.only) && opt.only.length ? opt.only : ["year", "quarter", "month", "week"];
    const want = function (l) { return only.indexOf(l) !== -1; };
    const win = window(g, today), miss = missing(g, st, today), nodes = nodesOf(g, st), gref = g.id;
    const used = {}; let n = 0; const ref = function (p) { return p + (++n); };
    const priority = function (cps) { return best(cps.map(function (c) { return c.priority; }), GL.priorityOf(g)); };
    const idMap = {};                       // checkpoint id -> the ids it is (or will be) worked on by, per level, so "comes after" can be written between plan items
    const nodeFor = { year: {}, quarter: {}, month: {} };
    nodes.forEach(function (x) {
      const cpIds = list(x.checkpointIds);
      if (x.type === "objective") nodeFor.year[x.year] = x.id; else if (x.type === "priority") nodeFor.quarter[x.year + "-Q" + x.quarter] = x.id; else if (x.type === "milestone") nodeFor.month[x.month] = x.id;
      cpIds.forEach(function (c) { (idMap[x.type + "|" + c] = idMap[x.type + "|" + c] || []).push(x.id); });
    });
    const depsFor = function (cps, type) {
      const out = [], ids = {}; cps.forEach(function (c) { ids[c.id] = true; });
      cps.forEach(function (c) { c.dependsOn.forEach(function (d) { if (!ids[d]) list(idMap[type + "|" + d]).forEach(function (x) { if (out.indexOf(x) === -1) out.push(x); }); }); });
      return out.slice(0, 4);
    };
    const remember = function (type, cps, id) { cps.forEach(function (c) { (idMap[type + "|" + c.id] = idMap[type + "|" + c.id] || []).push(id); }); };

    /* yearly objectives: one for each year that has checkpoints */
    const byYear = {}; all.forEach(function (c) { if (c.due) (byYear[c.due.slice(0, 4)] = byYear[c.due.slice(0, 4)] || []).push(c); });
    const yearsSorted = Object.keys(byYear).sort();
    yearsSorted.forEach(function (y) {
      const yr = Number(y);
      if (!want("year") || miss.years.indexOf(yr) === -1) return;
      const cps = byYear[y].filter(function (c) { return !c.done; });
      if (!cps.length) return;
      const r = ref("y"), due = y === g.targetDate.slice(0, 4) ? g.targetDate : y + "-12-31";
      const op = { op: "node.create", ref: r, nodeType: "objective", title: oneLine(y + ": " + title(cps, 120), 140), criteria: criteriaOf(cps), successMetric: oneLine("Reach " + cps.length + (cps.length === 1 ? " checkpoint" : " checkpoints") + " by " + shortDate(due), 140),
        goal: gref, year: yr, due: due, priority: priority(cps), checkpoints: cps.map(function (c) { return c.id; }).slice(0, 6), why: "The checkpoints you set for " + y + "." };
      const dep = depsFor(cps, "objective"); if (dep.length) op.dependsOn = dep;
      ops.push(op); nodeFor.year[yr] = r; remember("objective", cps, r);
    });
    if (want("year") && miss.years.length) notes.push("Yearly objectives are built from the checkpoints dated in each year. A year with no checkpoint has no objective: nothing was made up for it.");

    /* quarterly goals */
    const pending = win.quarters.filter(function (q) { return want("quarter") && miss.quarters.some(function (m) { return m.key === q.key; }); });
    pending.forEach(function (q) {
      const play = inPlay(all, q, today);
      if (!play.cps.length) { notes.push(qLabel(q.year, q.quarter) + ": every checkpoint that could be worked on now is waiting for something else, so no quarterly goal was made."); return; }
      const r = ref("q"), due = play.reason === "due" ? q.end : q.end;
      const op = { op: "node.create", ref: r, nodeType: "priority", title: oneLine(qLabel(q.year, q.quarter) + ": " + (play.reason === "next" ? "start " : "") + title(play.cps, 110), 140), criteria: criteriaOf(play.cps),
        successMetric: oneLine(play.cps.length === 1 ? "Reach “" + play.cps[0].text + "”" + (play.cps[0].due ? " by " + shortDate(play.cps[0].due) : "") : "Reach " + play.cps.length + " checkpoints", 140), goal: gref, year: q.year, quarter: q.quarter, due: due,
        priority: priority(play.cps), checkpoints: play.cps.map(function (c) { return c.id; }), why: play.reason === "next" ? "Nothing is due this quarter, so this is the next checkpoint you can work toward." : "The checkpoints due by the end of the quarter." };
      const yp = nodeFor.year[q.year]; if (yp) op.parent = yp;
      const dep = depsFor(play.cps, "priority"); if (dep.length) op.dependsOn = dep;
      ops.push(op); nodeFor.quarter[q.key] = r; remember("priority", play.cps, r);
    });

    /* monthly goals */
    win.months.filter(function (m) { return want("month") && miss.months.some(function (x) { return x.key === m.key; }); }).forEach(function (m) {
      const play = inPlay(all, m, today);
      if (!play.cps.length) { notes.push(mLabel(m.key) + ": nothing can be worked on yet (everything is waiting for an earlier checkpoint)."); return; }
      const r = ref("m"), due = play.reason === "due" ? m.end : m.end, qk = m.key.slice(0, 4) + "-Q" + quarterOf(m.key + "-01");
      const op = { op: "node.create", ref: r, nodeType: "milestone", title: oneLine(mLabel(m.key).replace(/ \d{4}$/, "") + ": " + (play.reason === "next" ? "start " : "") + title(play.cps, 110), 140), criteria: criteriaOf(play.cps),
        successMetric: oneLine(play.cps.length === 1 ? "Reach “" + play.cps[0].text + "”" + (play.cps[0].due ? " by " + shortDate(play.cps[0].due) : "") : "Reach " + play.cps.length + " checkpoints", 140), goal: gref, month: m.key, due: due, priority: priority(play.cps),
        checkpoints: play.cps.map(function (c) { return c.id; }), why: play.reason === "next" ? "Nothing is due this month, so this is the next checkpoint you can work toward." : "The checkpoints due by the end of the month." };
      const qp = nodeFor.quarter[qk]; if (qp) op.parent = qp;
      const dep = depsFor(play.cps, "milestone"); if (dep.length) op.dependsOn = dep;
      ops.push(op); nodeFor.month[m.key] = r; remember("milestone", play.cps, r);
    });

    /* weekly goals and the tasks of each */
    const taken = {};                       // dates this plan already used, so two weeks of tasks never stack on one day
    const existingTexts = {}; list(st.tasks).forEach(function (t) { if (isObj(t) && t.goalId === g.id && !t.completed) existingTexts[(t.date || "") + "|" + String(t.text || "").toLowerCase()] = true; });
    const free = isObj(opt.free) ? opt.free : null;
    const days = Array.isArray(opt.days) && opt.days.length ? opt.days : DEFAULTS.days;
    const need = Number(opt.sessionMin) + 15;
    const wkPending = win.weeks.filter(function (w) { return want("week") && miss.weeks.some(function (x) { return x.start === w.start; }); });
    let skippedDays = 0;
    wkPending.forEach(function (w) {
      // a week with no planner day left in it (it is already Saturday) is not planned: the next week is
      const left = []; for (let i = 0; i < 7; i++) { const d = GL.addDays(w.start, i), wd = new Date(d + "T12:00:00Z").getUTCDay(); if (d >= today && days.indexOf(wd) !== -1) left.push(d); }
      if (!left.length) return;
      const play = inPlay(all, { start: w.start, end: w.end }, today);
      const focus = (play.reason === "due" ? play.cps.slice().sort(function (a, b) { return (a.due || "9999") < (b.due || "9999") ? -1 : 1; }) : play.cps)[0];
      if (!focus) { notes.push("Week of " + shortDate(w.start) + ": nothing can be worked on yet."); return; }
      const ms = w.start.slice(0, 7), mp = nodeFor.month[ms] || nodeFor.month[w.end.slice(0, 7)];
      const wr = ref("w"), steps = list(focus.steps).slice(0, 6);
      const due = focus.due && focus.due >= w.start && focus.due <= w.end ? focus.due : w.end;
      const wop = { op: "weekgoal.create", ref: wr, weekStart: w.start, title: oneLine("Work toward “" + focus.text + "”", 140), goal: gref, steps: steps.length ? steps : undefined, criteria: focus.requirement || undefined, due: due, priority: focus.priority || GL.priorityOf(g),
        why: focus.due ? "“" + focus.text + "” is due " + shortDate(focus.due) + "." : "The checkpoint you can work on now." };
      if (mp) wop.parent = mp;
      ops.push(wop);
      // which days: the planner days that are still ahead, with room, the roomiest first
      const dates = []; for (let i = 0; i < 7; i++) { const d = GL.addDays(w.start, i), wd = new Date(d + "T12:00:00Z").getUTCDay(); if (d >= today && days.indexOf(wd) !== -1) dates.push(d); }
      const roomy = dates.filter(function (d) { return !taken[d] && (!free || free[d] === undefined || free[d] >= need); });
      skippedDays += dates.length - roomy.length;
      const slots = Math.min(Number(opt.sessionsPerWeek) || 0, roomy.length);
      const chosen = roomy.slice().sort(function (a, b) { return (free ? (free[b] || 0) - (free[a] || 0) : 0) || (a < b ? -1 : 1); }).slice(0, slots).sort();
      const stepTasks = steps.filter(function (s) { return !existingTexts[chosen[0] + "|" + s.toLowerCase()]; });
      chosen.forEach(function (d, i) {
        taken[d] = true;
        const text = stepTasks[i] ? stepTasks[i] : "Work session: " + focus.text;
        const op = { op: "task.create", ref: ref("t"), text: oneLine(text, 140), date: d, priority: focus.priority || GL.priorityOf(g), goal: gref, parent: wr, why: stepTasks[i] ? "Your own step for “" + focus.text + "”." : "Time reserved for “" + focus.text + "”. Add steps to the checkpoint to get specific tasks." };
        if (!stepTasks[i]) { op.energy = "deep"; op.durationMin = Number(opt.sessionMin) || 60; }
        ops.push(op);
      });
      if (chosen.length && list(g.metrics).length) {
        const d = chosen[chosen.length - 1];
        ops.push({ op: "task.create", ref: ref("t"), text: "Record where you are on " + list(g.metrics).slice(0, 2).map(function (m) { return m.name; }).join(" and "), date: d, durationMin: 10, priority: "medium", energy: "light", goal: gref, parent: wr, why: "Progress counts the numbers you record." });
      }
      if (!chosen.length) notes.push("Week of " + shortDate(w.start) + ": no day has room for a " + opt.sessionMin + "-minute session around your calendar, so no tasks were made. Move something, or plan a shorter session.");
    });
    // a task for each checkpoint that is due before the end of the window and has no task: the task is what ticks the checkpoint off
    const windowEnd = win.months.length ? win.months[win.months.length - 1].end : today;
    all.filter(function (c) { return !c.done && c.due && c.due <= windowEnd && !c.taskId; }).slice(0, 6).forEach(function (c) {
      const d = c.due < today ? today : c.due;
      if (existingTexts[d + "|checkpoint: " + c.text.toLowerCase()]) return;
      ops.push({ op: "task.create", ref: ref("t"), text: oneLine("Checkpoint: " + c.text, 140), date: d, priority: c.priority || GL.priorityOf(g), goal: gref, checkpoint: c.id, why: c.due < today ? "It was due " + shortDate(c.due) + ". Finishing this task reaches the checkpoint." : "Its due date. Finishing this task reaches the checkpoint." });
    });
    // a supporting habit for each repeated-action metric that follows no habit yet: how often is arithmetic on your own count and date (what is left, over the weeks left)
    const haveHabit = {}; list(st.habits).forEach(function (h) { if (isObj(h) && h.name) haveHabit[oneLine(h.name, 60).toLowerCase()] = true; });
    GL.metrics(g).filter(function (m) { return m.kind === "recurring" && !m.habitId; }).slice(0, 2).forEach(function (m) {
      const name = oneLine(m.name, 60), left = Math.max(0, m.target - m.current), weeksLeft = Math.max(1, Math.round(GL.diffDays(today, g.targetDate) / 7));
      if (!name || haveHabit[name.toLowerCase()] || !(left > 0)) return;
      const perWeek = Math.min(7, Math.max(1, Math.ceil(left / weeksLeft))), pool = days.slice().sort(function (a, b) { return a - b; }), pick = [];
      for (let i = 0; i < perWeek && pool.length; i++) { const k = Math.min(pool.length - 1, Math.floor(i * pool.length / perWeek)); if (pick.indexOf(pool[k]) === -1) pick.push(pool[k]); }
      ops.push({ op: "habit.create", ref: ref("h"), name: name, durationMin: 15, days: pick.length >= 7 ? null : pick.sort(function (a, b) { return a - b; }), goal: gref, why: "“" + name + "” counts " + left + " more " + (m.unit || "times") + " by " + shortDate(g.targetDate) + ": about " + perWeek + " a week (what is left over the weeks left). Link it to the metric in the goal's steps to count it automatically." });
    });
    if (skippedDays > 0 && free) notes.push(skippedDays + (skippedDays === 1 ? " day was" : " days were") + " left out because there was not enough free time around your calendar, or another task of this plan was already there.");

    /* what was assumed, and what is still missing */
    all.forEach(function (c) {
      if (c.done) return;
      if (!c.requirement) questions.push("How will you know “" + c.text + "” is done? It has no completion requirement, so the plan only says “Reach it”.");
      if (!c.due) questions.push("“" + c.text + "” has no date, so it is not in any period yet.");
    });
    list(g.metrics).forEach(function (m) { if (m.kind !== "recurring" && m.kind !== "percent" && (m.start === undefined || m.start === null || m.start === "")) questions.push("Where are you now on “" + m.name + "”?"); });
    if (list(g.metrics).length) notes.push("Yearly and quarterly numbers are not set. The planner does not split your target evenly or guess figures; write them into a checkpoint’s requirement, or ask JARVIS AI to propose them (they will be flagged as assumptions).");
    if (ops.some(function (op) { return op.op === "task.create" && op.durationMin && op.energy === "deep"; })) notes.push("“Work session” tasks reserve time for a checkpoint; they are not a list of steps. They are treated as deep work (change it on the row if it is lighter).");
    notes.unshift("Rule-based plan from your " + all.length + (all.length === 1 ? " checkpoint" : " checkpoints") + ", not an AI: every date, requirement and step here is yours, arranged by period. Nothing is made until you approve it.");
    const counts = { year: 0, quarter: 0, month: 0, week: 0, task: 0, habit: 0 };
    ops.forEach(function (op) { if (op.op === "node.create") counts[{ objective: "year", priority: "quarter", milestone: "month" }[op.nodeType]]++; else if (op.op === "weekgoal.create") counts.week++; else if (op.op === "task.create") counts.task++; else if (op.op === "habit.create") counts.habit++; });
    if (!ops.length) return { ok: false, error: "There is nothing new to plan right now: every coming period already has its plan.", needs: "nothing", notes: notes, questions: questions };
    const summary = "Plan for “" + oneLine(g.name, 60) + "”: " + [counts.year && counts.year + (counts.year === 1 ? " yearly objective" : " yearly objectives"), counts.quarter && counts.quarter + (counts.quarter === 1 ? " quarterly goal" : " quarterly goals"), counts.month && counts.month + (counts.month === 1 ? " monthly goal" : " monthly goals"),
      counts.week && counts.week + (counts.week === 1 ? " weekly goal" : " weekly goals"), counts.task && counts.task + (counts.task === 1 ? " task" : " tasks"), counts.habit && counts.habit + (counts.habit === 1 ? " habit" : " habits")].filter(Boolean).join(", ") + ".";
    return { ok: true, summary: oneLine(summary, 500), notes: notes.slice(0, 6), questions: questions.slice(0, 4), ops: ops.map(strip), roadmap: roadmapOf(all), counts: counts, source: "rules" };
  }
  function strip(op) { const o = {}; Object.keys(op).forEach(function (k) { if (op[k] !== undefined) o[k] = op[k]; }); return o; }

  // The high-level roadmap as the review screen shows it: the checkpoints in the order they have to happen.
  function roadmapOf(all) {
    return all.slice(0, 24).map(function (c) { return { label: oneLine(c.text, 60), period: c.due ? shortDate(c.due) + " " + c.due.slice(0, 4) : "no date", outcome: oneLine(c.requirement || "No completion requirement yet", 200) }; });
  }

  /* ---------------- what the dashboard shows ---------------- */

  // The goal's plan as a tree for the dashboard: years -> quarters -> months -> weeks -> tasks, each with its checkpoints, deadline, priority and what it comes after.
  // state: { nodes, weeks, tasks }. -> [ { year, objective, quarters: [ { node, months: [ { node, weeks: [ { goal, tasks } ] } ] } ] , loose } ]
  function tree(g, state, today) {
    const nodes = nodesOf(g, state), wgs = weekGoalsOf(g, state), tasks = list(state && state.tasks).filter(function (t) { return isObj(t) && t.goalId === g.id; });
    const by = {}; nodes.forEach(function (n) { by[n.id] = n; });
    const kids = function (id, type) { return nodes.filter(function (n) { return n.parentId === id && n.type === type; }).sort(order); };
    function order(a, b) { return (a.year || 0) - (b.year || 0) || (a.quarter || 0) - (b.quarter || 0) || String(a.month || "").localeCompare(String(b.month || "")) || (a.order || 0) - (b.order || 0); }
    const weekFor = function (monthNode) { return wgs.filter(function (x) { return x.parentId === monthNode.id; }).sort(function (a, b) { return String(a.weekStart).localeCompare(String(b.weekStart)); }).map(function (x) { return { goal: x, tasks: tasks.filter(function (t) { return t.weekGoalId === x.id; }) }; }); };
    const seenWk = {}, years = {};
    nodes.filter(function (n) { return n.type === "objective"; }).forEach(function (n) { years[n.year] = years[n.year] || { year: n.year, objective: n, quarters: [] }; years[n.year].objective = n; });
    nodes.filter(function (n) { return n.type === "priority"; }).forEach(function (q) { years[q.year] = years[q.year] || { year: q.year, objective: null, quarters: [] }; });
    Object.keys(years).forEach(function (y) {
      const Y = years[y], objId = Y.objective ? Y.objective.id : "";
      const qs = nodes.filter(function (q) { return q.type === "priority" && q.year === Number(y) && (objId ? q.parentId === objId || !q.parentId : true); }).sort(order);
      Y.quarters = qs.map(function (q) {
        const ms = kids(q.id, "milestone").map(function (m) { const w = weekFor(m); w.forEach(function (x) { seenWk[x.goal.id] = true; }); return { node: m, weeks: w }; });
        return { node: q, months: ms };
      });
    });
    const loose = wgs.filter(function (x) { return !seenWk[x.id]; }).sort(function (a, b) { return String(a.weekStart).localeCompare(String(b.weekStart)); }).map(function (x) { return { goal: x, tasks: tasks.filter(function (t) { return t.weekGoalId === x.id; }) }; });
    return { years: Object.keys(years).sort().map(function (y) { return years[y]; }), loose: loose };
  }

  return { AHEAD: AHEAD, DEFAULTS: DEFAULTS, window: window, missing: missing, offers: offers, plan: plan, inPlay: inPlay, tree: tree, roadmapOf: roadmapOf, mondayOf: mondayOf, quarterOf: quarterOf, quarterRange: quarterRange, monthRange: monthRange, nodesOf: nodesOf, weekGoalsOf: weekGoalsOf, mLabel: mLabel, qLabel: qLabel };
});
