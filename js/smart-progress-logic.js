/* ==========================================================================
   JARVIS — SMART goals: how far along a goal is, whether that is where it should be, and what to do next (pure functions: no page, storage or network).

   Progress is counted from what matters: the numbers you track (metrics) and the checkpoints you reach. Finished tasks are never counted by themselves;
   a task counts only through the checkpoint it is linked to (goals-logic.js: progress()).

   Whether a goal is on track, ahead, behind or needs a review is worked out in the open, from rules that are shown with the answer:

     done          every metric is at its target and every checkpoint is done (or you completed the goal)
     review        the target date has passed and the goal is not done, OR a starting number is still missing (progress can't be judged), OR nothing has
                   been recorded for 30 days
     behind        a checkpoint is overdue, or progress is 10 or more points below where the time and the checkpoints say it should be
     ahead         progress is 10 or more points above that, with nothing overdue
     on track      everything else (also a goal that started less than two weeks ago: too early to say)

   "Where it should be" is the weighted average of: the share of the time that has passed (for each metric) and the share of checkpoints whose date has
   passed (for the checkpoints), weighted the same way as the progress itself. Nothing is estimated beyond that.
   ========================================================================== */

(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./goals-logic.js"));
  else root.JarvisSmartProgress = factory(root.JarvisGoalsLogic);
})(typeof self !== "undefined" ? self : this, function (GL) {
  "use strict";

  const STALE_DAYS = 30, EARLY_DAYS = 14, GAP = 10;
  const STATES = { done: "Done", review: "Needs review", behind: "Behind", ahead: "Ahead", ontrack: "On track", notstarted: "Not started yet" };

  // The questions asked at each kind of review. The weekly ones are the four you asked for; the others look at measurable progress.
  const REVIEW_QUESTIONS = {
    weekly: [["progress", "What progress did I make toward my SMART goals?"], ["blocked", "What prevented me from progressing?"], ["next", "What should I prioritize next week?"], ["adjust", "Do any goals or deadlines need adjusting?"]],
    monthly: [["progress", "What measurable progress did I make this month?"], ["blocked", "What got in the way?"], ["next", "What should next month focus on?"], ["adjust", "Does the roadmap need adjusting?"]],
    quarterly: [["progress", "Which checkpoints and numbers moved this quarter?"], ["blocked", "What got in the way?"], ["next", "What is the focus of the next quarter?"], ["adjust", "Does the roadmap, a deadline or a target need adjusting?"]],
    yearly: [["progress", "How far did the goal move this year, in numbers and checkpoints?"], ["blocked", "What held it back?"], ["next", "What is the one objective for next year?"], ["adjust", "Is the goal, its target or its date still right?"]]
  };

  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function isDate(d) { return GL.isDate(d); }
  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
  function diff(a, b) { return GL.diffDays(a, b); }
  function shortDate(d) { return isDate(d) ? new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : ""; }
  function longDate(d) { return isDate(d) ? new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : ""; }
  function fmt(n) { return Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 }); }

  /* ---------------- checkpoints ---------------- */

  // The checkpoints with what is true of each today: done, overdue, ready (everything it comes after is done), what holds it up. In the order they have to
  // happen: dependencies first, then by date. -> [ { id, text, due, requirement, priority, dependsOn, steps, taskId, done, overdue, ready, blockedBy: [checkpoint], daysUntil } ]
  function checkpoints(g, tasks, today) {
    const raw = GL.milestones(g), by = {};
    raw.forEach(function (m, i) { by[m.id] = Object.assign({}, m, { done: GL.milestoneDone(m, tasks), index: i }); });
    const out = [], seen = {};
    function visit(m) {
      if (seen[m.id]) return; seen[m.id] = true;
      m.dependsOn.map(function (d) { return by[d]; }).filter(Boolean).sort(cmp).forEach(visit);
      out.push(m);
    }
    function cmp(a, b) { const da = a.due || "9999", db = b.due || "9999"; return da < db ? -1 : da > db ? 1 : a.index - b.index; }
    Object.keys(by).map(function (k) { return by[k]; }).sort(cmp).forEach(visit);
    return out.map(function (m) {
      const blockedBy = m.dependsOn.map(function (d) { return by[d]; }).filter(function (d) { return d && !d.done; });
      return Object.assign({}, m, { overdue: !m.done && isDate(m.due) && isDate(today) && m.due < today, ready: !m.done && blockedBy.length === 0, blockedBy: blockedBy, daysUntil: isDate(m.due) && isDate(today) ? diff(today, m.due) : null });
    });
  }
  function split(g, tasks, today) {
    const all = checkpoints(g, tasks, today);
    return { all: all, done: all.filter(function (c) { return c.done; }), upcoming: all.filter(function (c) { return !c.done; }), overdue: all.filter(function (c) { return c.overdue; }) };
  }

  /* ---------------- time ---------------- */

  // -> { days, text, over, share (0..1 of the time that has passed), started }
  function timeLeft(g, today) {
    const end = g && isDate(g.targetDate) ? g.targetDate : "", start = GL.startOf(g);
    if (!end || !isDate(today)) return { days: null, text: "No target date", over: false, share: null, started: true };
    const days = diff(today, end), total = start && end > start ? diff(start, end) : 0, gone = start ? diff(start, today) : 0;
    const share = total > 0 ? clamp(gone / total, 0, 1) : null;
    let text;
    if (days < 0) text = (-days === 1 ? "1 day" : -days + " days") + " past the target date";
    else if (days === 0) text = "Due today";
    else if (days < 14) text = days + (days === 1 ? " day left" : " days left");
    else if (days < 70) text = Math.round(days / 7) + " weeks left";
    else if (days < 700) text = Math.round(days / 30.44) + " months left";
    else { const y = Math.round(days / 365.25 * 10) / 10; text = (y % 1 === 0 ? y : y.toFixed(1)) + " years left"; }
    return { days: days, text: text, over: days < 0, share: share, started: !start || start <= today };
  }

  /* ---------------- on track? ---------------- */

  function lastActivity(g) {
    let at = 0;
    (Array.isArray(g.history) ? g.history : []).forEach(function (h) { if (isObj(h) && typeof h.at === "number" && h.at > at) at = h.at; });
    GL.milestones(g).forEach(function (m) { if (m.doneAt > at) at = m.doneAt; });
    return at;
  }
  // -> { state, label, reasons: [text], expected, actual, gap }
  function status(g, tasks, today, ctx) {
    const p = GL.progress(g, tasks), tl = timeLeft(g, today), cps = split(g, tasks, today), reasons = [];
    const out = function (state) { return { state: state, label: STATES[state], reasons: reasons, expected: expected, actual: p.pct, gap: expected === null ? null : p.pct - expected }; };
    let expected = null;
    if (g && g.completed) { reasons.push("You marked it complete."); return out("done"); }
    if (p.reached) { reasons.push("Every number is at its target and every checkpoint is done."); return out("done"); }
    if (!tl.started) { reasons.push("It starts on " + longDate(GL.startOf(g)) + "."); return out("notstarted"); }
    // expected progress
    const comps = [];
    if (p.mode === "metrics") {
      (p.metrics || []).forEach(function (m) { if (m.pct !== null && tl.share !== null) comps.push({ w: m.weight, e: Math.round(100 * tl.share), pct: m.pct, name: m.name }); });
      const dated = cps.all.filter(function (c) { return c.due; });
      if (cps.all.length && dated.length) comps.push({ w: GL.CHECKPOINT_WEIGHT, e: Math.round(100 * dated.filter(function (c) { return c.due <= today; }).length / cps.all.length), pct: Math.round(100 * cps.done.length / cps.all.length), name: "checkpoints" });
    } else {
      // checkpoints with dates say where a goal should be: the share of them whose date has passed. Without dates, the share of the time that has passed.
      const dated = cps.all.filter(function (c) { return c.due; });
      if (p.mode === "milestones" && cps.all.length && dated.length === cps.all.length) comps.push({ w: 1, e: Math.round(100 * dated.filter(function (c) { return c.due <= today; }).length / cps.all.length), pct: p.pct, name: "checkpoints" });
      else if (tl.share !== null) comps.push({ w: 1, e: Math.round(100 * tl.share), pct: p.pct, name: "progress" });
    }
    const wsum = comps.reduce(function (a, c) { return a + c.w; }, 0);
    if (wsum) expected = Math.round(comps.reduce(function (a, c) { return a + c.w * c.e; }, 0) / wsum);
    const gap = expected === null ? 0 : p.pct - expected;
    const overdue = cps.overdue, activity = lastActivity(g), started = GL.startOf(g), sinceStart = started ? diff(started, today) : 0;
    const stale = sinceStart >= STALE_DAYS && (activity ? diff(new Date(activity).toISOString().slice(0, 10), today) >= STALE_DAYS : true);
    if (tl.over) { reasons.push("The target date has passed and the goal is not done."); return out("review"); }
    if (overdue.length) { reasons.push(overdue.length === 1 ? "“" + overdue[0].text + "” was due " + shortDate(overdue[0].due) + " and is not done." : overdue.length + " checkpoints are overdue, the first is “" + overdue[0].text + "” (" + shortDate(overdue[0].due) + ")."); }
    if (!overdue.length && sinceStart < EARLY_DAYS) { reasons.push("It only started " + (sinceStart <= 0 ? "today" : sinceStart + " days ago") + ", so it is too early to say."); return out("ontrack"); }
    if (gap <= -GAP || overdue.length) {
      comps.filter(function (c) { return c.pct - c.e <= -GAP; }).slice(0, 2).forEach(function (c) { reasons.push(c.name === "checkpoints" ? "Checkpoints: " + c.pct + "% done, " + c.e + "% of them were due by now." : cap(c.name) + " is at " + c.pct + "% while " + c.e + "% of the time has passed."); });
      if (!reasons.length) reasons.push("Overall " + p.pct + "% against " + expected + "% expected.");
      return out("behind");
    }
    if (p.needsStart) { reasons.push(p.needsStart === 1 ? "A starting number is missing, so that part can't be judged." : p.needsStart + " starting numbers are missing, so those parts can't be judged."); return out("review"); }
    if (stale) { reasons.push("Nothing has been recorded for " + STALE_DAYS + " days or more."); return out("review"); }
    if (gap >= GAP) { reasons.push("Overall " + p.pct + "% against " + expected + "% expected."); return out("ahead"); }
    reasons.push(expected === null ? "No target date to compare with." : "Overall " + p.pct + "% against " + expected + "% expected.");
    return out("ontrack");
  }
  function cap(s) { return String(s || "").charAt(0).toUpperCase() + String(s || "").slice(1); }

  /* ---------------- what to do next ---------------- */

  // The most useful things to do now, most important first, each with the reason. Reading this changes nothing. -> [ { kind, text, why, checkpointId, metricId } ]
  function nextActions(g, tasks, today, limit) {
    const out = [], p = GL.progress(g, tasks), cps = split(g, tasks, today);
    if (!g || g.completed) return out;
    (p.metrics || []).filter(function (m) { return m.needsStart; }).forEach(function (m) { out.push({ kind: "start", text: "Enter where you are now on “" + m.name + "”", why: "Progress on it can't be measured without a starting number.", metricId: m.id }); });
    cps.overdue.filter(function (c) { return c.ready; }).forEach(function (c) { out.push({ kind: "overdue", text: "Finish “" + c.text + "”", why: "It was due " + shortDate(c.due) + (c.requirement ? ". Done when: " + c.requirement : "") + ".", checkpointId: c.id }); });
    const ready = cps.upcoming.filter(function (c) { return c.ready && !c.overdue; });
    ready.slice(0, 2).forEach(function (c) { out.push({ kind: "checkpoint", text: "Work toward “" + c.text + "”", why: (c.daysUntil === null ? "" : c.daysUntil === 0 ? "Due today. " : "Due " + shortDate(c.due) + " (" + c.daysUntil + (c.daysUntil === 1 ? " day" : " days") + "). ") + (c.requirement ? "Done when: " + c.requirement + "." : ""), checkpointId: c.id }); });
    const blocked = cps.upcoming.filter(function (c) { return !c.ready; })[0];
    if (blocked && !ready.length) out.push({ kind: "unblock", text: "Finish “" + blocked.blockedBy[0].text + "” first", why: "“" + blocked.text + "” comes after it.", checkpointId: blocked.blockedBy[0].id });
    const tl = timeLeft(g, today);
    if (tl.share !== null) (p.metrics || []).filter(function (m) { return m.pct !== null && m.pct - Math.round(100 * tl.share) <= -GAP; }).slice(0, 1).forEach(function (m) { out.push({ kind: "metric", text: "Move “" + m.name + "”", why: "It is at " + m.pct + "% (" + fmt(m.current) + " of " + fmt(m.target) + ") while " + Math.round(100 * tl.share) + "% of the time has passed.", metricId: m.id }); });
    if (!out.length && !cps.all.length && !(p.metrics || []).length) out.push({ kind: "setup", text: "Add a number to track or a checkpoint", why: "Without one JARVIS can't tell how far along the goal is." });
    const act = lastActivity(g);
    if (!out.length && (!act || diff(new Date(act).toISOString().slice(0, 10), today) >= 14)) out.push({ kind: "log", text: "Record where you are", why: "Nothing has been recorded for a while." });
    return out.slice(0, limit || 3);
  }

  /* ---------------- history, notes, obstacles ---------------- */

  function patchGoal(goals, id, fn) {
    const list = Array.isArray(goals) ? goals : [], cur = list.filter(function (g) { return isObj(g) && g.id === id; })[0];
    if (!cur) return { ok: false, goals: list };
    const next = fn(cur);
    return next ? { ok: true, goals: list.map(function (g) { return g === cur ? next : g; }), goal: next } : { ok: false, goals: list };
  }
  function idOf(c, p, list) { const now = typeof c.now === "number" ? c.now : Date.now(); return c.makeId ? c.makeId(p) : p + "_" + now + "_" + list.length; }
  function addNote(goals, goalId, text, ctx, tasks) {
    const c = ctx || {}, now = typeof c.now === "number" ? c.now : Date.now(), t = String(text || "").replace(/\s+/g, " ").trim().slice(0, 500);
    if (!t) return { ok: false, goals: goals, error: "Write the note first." };
    return patchGoal(goals, goalId, function (g) {
      const notes = Array.isArray(g.notes) ? g.notes : [];
      return GL.withHistory(Object.assign({}, g, { notes: notes.concat([{ id: idOf(c, "note", notes), at: now, text: t }]).slice(-100), updatedAt: now }), { kind: "note", text: t.slice(0, 120) }, now, tasks);
    });
  }
  // An obstacle is something in the way now. It stays on the dashboard until you say it is resolved, and the adaptation suggestions read it.
  function addObstacle(goals, goalId, text, ctx, tasks) {
    const c = ctx || {}, now = typeof c.now === "number" ? c.now : Date.now(), t = String(text || "").replace(/\s+/g, " ").trim().slice(0, 300);
    if (!t) return { ok: false, goals: goals, error: "Say what is in the way." };
    return patchGoal(goals, goalId, function (g) {
      const list = Array.isArray(g.obstacles) ? g.obstacles : [];
      return GL.withHistory(Object.assign({}, g, { obstacles: list.concat([{ id: idOf(c, "obstacle", list), at: now, text: t, resolved: false }]).slice(-50), updatedAt: now }), { kind: "note", text: "Obstacle: " + t.slice(0, 110) }, now, tasks);
    });
  }
  function resolveObstacle(goals, goalId, obstacleId, resolved, ctx, tasks) {
    const now = ctx && typeof ctx.now === "number" ? ctx.now : Date.now();
    return patchGoal(goals, goalId, function (g) {
      let hit = null;
      const list = (Array.isArray(g.obstacles) ? g.obstacles : []).map(function (o) { if (isObj(o) && o.id === obstacleId) { hit = o; return Object.assign({}, o, { resolved: !!resolved, resolvedAt: resolved ? now : 0 }); } return o; });
      return hit ? GL.withHistory(Object.assign({}, g, { obstacles: list, updatedAt: now }), { kind: "note", text: (resolved ? "Resolved: " : "Reopened: ") + String(hit.text).slice(0, 100) }, now, tasks) : null;
    });
  }
  function removeNote(goals, goalId, noteId, ctx) {
    const now = ctx && typeof ctx.now === "number" ? ctx.now : Date.now();
    return patchGoal(goals, goalId, function (g) { const l = (g.notes || []).filter(function (n) { return !(isObj(n) && n.id === noteId); }); return l.length === (g.notes || []).length ? null : Object.assign({}, g, { notes: l, updatedAt: now }); });
  }

  /* ---------------- reviews ---------------- */

  function monthKey(d) { return d.slice(0, 7); }
  function quarterKey(d) { return d.slice(0, 4) + "-Q" + (Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1); }
  function monthEnd(key) { return new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)), 0)).toISOString().slice(0, 10); }
  function quarterEnd(key) { return monthEnd(key.slice(0, 4) + "-" + String(Number(key.slice(6)) * 3).padStart(2, "0")); }
  function monthName(key) { return new Date(key + "-15T12:00:00Z").toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }); }
  function quarterStart(key) { return key.slice(0, 4) + "-" + String((Number(key.slice(6)) - 1) * 3 + 1).padStart(2, "0") + "-01"; }
  // The reviews that are due now: the last finished month, quarter and year that overlap the goal and that you have not reviewed.
  // -> [ { kind, period, label, endsOn } ]
  function reviewsDue(g, today) {
    const out = [], start = GL.startOf(g);
    if (!g || g.completed || !start || !isDate(today)) return out;
    const done = {}; (Array.isArray(g.reviews) ? g.reviews : []).forEach(function (r) { if (isObj(r)) done[r.kind + "|" + r.period] = true; });
    const m = monthKey(GL.addDays(monthKey(today) + "-01", -1));
    if (m >= monthKey(start) && !done["monthly|" + m] && diff(start, monthEnd(m)) >= 14) out.push({ kind: "monthly", period: m, label: "Monthly review: " + monthName(m), endsOn: monthEnd(m) });
    const q = quarterKey(GL.addDays(quarterStart(quarterKey(today)), -1));
    if (q >= quarterKey(start) && !done["quarterly|" + q] && diff(start, quarterEnd(q)) >= 45) out.push({ kind: "quarterly", period: q, label: "Quarterly review: " + q.slice(5) + " " + q.slice(0, 4), endsOn: quarterEnd(q) });
    const y = String(Number(today.slice(0, 4)) - 1);
    if (y >= start.slice(0, 4) && !done["yearly|" + y] && diff(start, y + "-12-31") >= 120) out.push({ kind: "yearly", period: y, label: "Yearly review: " + y, endsOn: y + "-12-31" });
    return out;
  }
  // What the numbers say at the time of a review, and how that compares with the last review of the same kind. Reading only.
  function snapshot(g, tasks, today) {
    const p = GL.progress(g, tasks), st = status(g, tasks, today);
    return { at: today, pct: p.pct, state: st.state, metrics: (p.metrics || []).map(function (m) { return { id: m.id, name: m.name, current: m.current, target: m.target, pct: m.pct }; }), checkpointsDone: p.done || 0, checkpointsTotal: p.total || 0 };
  }
  function addReview(goals, goalId, review, ctx, tasks) {
    const c = ctx || {}, now = typeof c.now === "number" ? c.now : Date.now(), r = isObj(review) ? review : {};
    if (["weekly", "monthly", "quarterly", "yearly"].indexOf(r.kind) === -1 || !r.period) return { ok: false, goals: goals, error: "That review isn't for a period." };
    const a = isObj(r.answers) ? r.answers : {}, answers = {};
    ["progress", "blocked", "next", "adjust"].forEach(function (k) { answers[k] = String(a[k] === undefined || a[k] === null ? "" : a[k]).replace(/\s+/g, " ").trim().slice(0, 600); });
    if (!answers.progress && !answers.blocked && !answers.next && !answers.adjust) return { ok: false, goals: goals, error: "Answer at least one question." };
    return patchGoal(goals, goalId, function (g) {
      const list = Array.isArray(g.reviews) ? g.reviews.filter(function (x) { return !(isObj(x) && x.kind === r.kind && x.period === r.period); }) : [];
      const entry = { id: idOf(c, "review", list), kind: r.kind, period: String(r.period), at: now, answers: answers, snapshot: snapshot(g, tasks, isDate(c.today) ? c.today : new Date(now).toISOString().slice(0, 10)), adjust: r.needsAdjusting === undefined ? /^(yes|y)\b/i.test(answers.adjust) : r.needsAdjusting === true };
      return GL.withHistory(Object.assign({}, g, { reviews: list.concat([entry]).slice(-80), updatedAt: now }), { kind: "review", text: (r.kind.charAt(0).toUpperCase() + r.kind.slice(1)) + " review saved" }, now, tasks);
    });
  }
  // The weekly review of the Planning page asks the four weekly questions once, for all SMART goals. Each SMART goal that has started and is not complete
  // keeps that week's answers in its own review history (with where it stood at the time), and only the goals picked as needing an adjustment are
  // marked so, which is what makes the dashboard suggest one. -> goals
  function weeklyGoals(goals, weekStart) {
    const end = isDate(weekStart) ? GL.addDays(weekStart, 6) : "";
    return (Array.isArray(goals) ? goals : []).filter(function (g) { return isObj(g) && g.id && g.framework && !g.completed && end && (!GL.startOf(g) || GL.startOf(g) <= end); });
  }
  function applyWeekly(goals, weekStart, answers, adjustIds, ctx, tasks) {
    let out = Array.isArray(goals) ? goals : [], n = 0;
    const adj = {}; (Array.isArray(adjustIds) ? adjustIds : []).forEach(function (id) { adj[id] = true; });
    weeklyGoals(out, weekStart).forEach(function (g) {
      const r = addReview(out, g.id, { kind: "weekly", period: weekStart, answers: answers, needsAdjusting: !!adj[g.id] }, ctx, tasks);
      if (r.ok) { out = r.goals; n++; }
    });
    return { goals: out, count: n };
  }
  // How much the goal moved since a date (from its history): { from, to, delta } in points of progress.
  function movedSince(g, date) {
    const h = (Array.isArray(g.history) ? g.history : []).filter(function (x) { return isObj(x) && isDate(x.date) && typeof x.pct === "number"; });
    if (!h.length) return null;
    const before = h.filter(function (x) { return x.date < date; }).pop(), last = h[h.length - 1];
    const from = before ? before.pct : 0;
    return { from: from, to: last.pct, delta: last.pct - from };
  }

  return { STATES: STATES, REVIEW_QUESTIONS: REVIEW_QUESTIONS, checkpoints: checkpoints, split: split, timeLeft: timeLeft, status: status, nextActions: nextActions, lastActivity: lastActivity,
    addNote: addNote, removeNote: removeNote, addObstacle: addObstacle, resolveObstacle: resolveObstacle, reviewsDue: reviewsDue, snapshot: snapshot, addReview: addReview, weeklyGoals: weeklyGoals, applyWeekly: applyWeekly, movedSince: movedSince, quarterKey: quarterKey, monthName: monthName };
});
