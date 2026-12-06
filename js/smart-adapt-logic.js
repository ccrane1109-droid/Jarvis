/* ==========================================================================
   JARVIS — SMART goals: suggested adjustments (pure functions: no page, storage or network, so they can be tested outside the browser).

   NOTHING HERE CHANGES AN APPROVED GOAL OR PLAN. suggest() only reads, and returns what looks worth adjusting, each with the reason and what approving it
   would do. apply() is called only when the person approves one, and it returns the changed lists for the page to save (and offer Undo for). A suggestion
   the person dismisses is remembered on the goal (goal.dismissed) and is not offered again. It is rule-based, not an AI: every suggestion is the same
   few rules applied to the person's own dates, numbers and notes, and where a date or number is needed that the rules cannot know, the field is empty
   or the suggestion says plainly that the value is an assumption to be changed.

   What it notices, and what it suggests:

     done      every number is at target and every checkpoint is done      -> mark the goal complete
     early     a checkpoint was finished at least 7 days before its date   -> bring the checkpoints that come after it forward by the days saved
                                                                              (never before today, never before something else they wait for)
     overdue   a checkpoint is past its date and not done                  -> a new date (a week from today is filled in and flagged as an assumption);
                                                                              what comes after it moves only as far as it must, keeping the gap you set
     target    the target date has passed, or checkpoints run past it      -> a new target date (the last checkpoint's date when there is one)
     obstacle  an obstacle is open                                         -> a checkpoint "Clear: ..." with a date and the checkpoint it blocks
     priority  the goal's priority was changed                             -> the same priority on the open plan items that still have the old one
     missed    open tasks of the goal are past their day                   -> the next days that have room (existing commitments, school, work and rest
                                                                              are respected through the free minutes of each day, when they are given)
     sync      a task no longer matches its checkpoint's date              -> the task follows the checkpoint
     review    a review said something needs adjusting                     -> you pick the checkpoint and the date
     repace    a number is behind, and at its pace so far it would arrive    -> a new target date at that estimate (flagged as a guess)
               after the target date
     pace      well behind where the time says it should be, nothing       -> no automatic change: open the SMART steps to review dates and targets
               overdue

   A locked task or plan item is never changed; the suggestion says how many were left alone.
   ========================================================================== */

(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./goals-logic.js"), require("./smart-progress-logic.js"));
  else root.JarvisSmartAdaptLogic = factory(root.JarvisGoalsLogic, root.JarvisSmartProgress);
})(typeof self !== "undefined" ? self : this, function (GL, SP) {
  "use strict";

  const EARLY_GAIN = 7, EARLY_MOVE = 3, EARLY_WINDOW = 30, REVIEW_WINDOW = 60, SLIP_DAYS = 7, MISSED_DAYS = 14, MISSED_MAX = 8, PER_DAY = 2, BREAK_MIN = 15, SHOW_MAX = 6, DISMISSED_MAX = 200;

  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function list(v) { return Array.isArray(v) ? v : []; }
  function isDate(d) { return GL.isDate(d); }
  function diff(a, b) { return GL.diffDays(a, b); }
  function dayOf(ts) { return new Date(ts).toISOString().slice(0, 10); }
  function one(s, max) { return String(s === undefined || s === null ? "" : s).replace(/\s+/g, " ").trim().slice(0, max || 200); }
  function plural(n, a, b) { return n + " " + (n === 1 ? a : b); }
  function shortDate(d) { return isDate(d) ? new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : ""; }
  function longDate(d) { return isDate(d) ? new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : ""; }
  function weekday(d) { return new Date(d + "T12:00:00Z").getUTCDay(); }
  function stateOf(st) { const s = st || {}; return { nodes: list(s.nodes), weeks: list(s.weeks), tasks: list(s.tasks) }; }
  function openTask(t, g) { return isObj(t) && !t.deletedAt && t.goalId === g.id && !t.completed; }

  /* ---------------- moving checkpoints ---------------- */

  // Moves one checkpoint to a date. A date later than before pushes the checkpoints that come after it only as far as they have to go, keeping the gap you set
  // between them. An earlier date moves only that checkpoint. -> [ { id, text, from, to } ]
  function movesFor(cps, id, to) {
    const by = {}; cps.forEach(function (c) { by[c.id] = c; });
    const first = by[id], out = [];
    if (!first || !isDate(to) || first.done || first.due === to) return out;
    const newDue = {}; newDue[id] = to;
    out.push({ id: id, text: first.text, from: first.due || "", to: to });
    if (first.due && to < first.due) return out;
    const queue = [id], seen = {}; seen[id] = true;
    while (queue.length) {
      const y = by[queue.shift()];
      cps.forEach(function (x) {
        if (x.done || seen[x.id] || x.dependsOn.indexOf(y.id) === -1 || !x.due) return;
        const gap = y.due ? Math.max(0, diff(y.due, x.due)) : 0, want = GL.addDays(newDue[y.id], gap);
        if (want > x.due) { newDue[x.id] = want; seen[x.id] = true; out.push({ id: x.id, text: x.text, from: x.due, to: want }); queue.push(x.id); }
      });
    }
    return out;
  }
  function describeMoves(moves) { return moves.map(function (m) { return "“" + m.text + "”: " + (m.from ? shortDate(m.from) : "no date") + " → " + shortDate(m.to); }); }

  /* ---------------- what to suggest ---------------- */

  function dismissedSet(g) { const s = {}; list(g.dismissed).forEach(function (d) { if (typeof d === "string") s[d] = true; }); return s; }
  function upcoming(cps) { return cps.filter(function (c) { return !c.done; }).sort(function (a, b) { return (a.due || "9999") < (b.due || "9999") ? -1 : (a.due || "9999") > (b.due || "9999") ? 1 : 0; }); }
  function cpOptions(cps) { return upcoming(cps).map(function (c) { return { value: c.id, label: c.text + (c.due ? " (" + shortDate(c.due) + ")" : "") }; }); }

  // Open tasks of the goal that are past their day: the ones a rescheduling would move. Deadline tasks of checkpoints are not here (the checkpoint's own
  // suggestion moves those).
  function missedTasks(g, st, today) {
    return st.tasks.filter(function (t) { return openTask(t, g) && !t.locked && isDate(t.date) && t.date < today && diff(t.date, today) <= MISSED_DAYS * 6 && t.kind !== "deadline" && !t.milestoneId; })
      .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  }
  // The days to put them on: the next planner days with room, no more than two moved tasks on one day. -> { moves: [{ id, text, from, to }], left: [task] }
  function slotsFor(tasks, today, o) {
    const days = Array.isArray(o && o.days) && o.days.length ? o.days : [1, 2, 3, 4, 5], free = isObj(o && o.free) ? o.free : null, used = {}, count = {}, moves = [], left = [];
    tasks.slice(0, MISSED_MAX).forEach(function (t) {
      const need = (Number(t.durationMin) > 0 ? Number(t.durationMin) : 30) + BREAK_MIN;       // a short break after each, as the planner does
      let placed = "";
      for (let i = 0; i < MISSED_DAYS && !placed; i++) {
        const d = GL.addDays(today, i);
        if (days.indexOf(weekday(d)) === -1 || (count[d] || 0) >= PER_DAY) continue;
        if (free && free[d] !== undefined && free[d] - (used[d] || 0) < need) continue;
        placed = d;
      }
      if (!placed) { left.push(t); return; }
      used[placed] = (used[placed] || 0) + need; count[placed] = (count[placed] || 0) + 1;
      moves.push({ id: t.id, text: t.text, from: t.date, to: placed });
    });
    return { moves: moves, left: left };
  }
  // Tasks of a checkpoint that are no longer on the checkpoint's date (it was moved after they were made).
  function outOfStep(g, st, cps) {
    const by = {}; cps.forEach(function (c) { by[c.id] = c; });
    return st.tasks.filter(function (t) { const c = by[t.milestoneId]; return openTask(t, g) && c && !c.done && c.due && isDate(t.date) && t.date !== c.due; })
      .map(function (t) { return { task: t, to: by[t.milestoneId].due }; });
  }
  // The open plan items that still carry the priority the goal had before it was changed.
  function priorityTargets(g, st) {
    const to = GL.priorityOf(g), out = { nodes: [], weeks: [], tasks: [], locked: 0 };
    st.nodes.forEach(function (n) { if (isObj(n) && !n.deletedAt && n.smartGoalId === g.id && n.status !== "dropped" && !n.doneAt && (n.priority || "medium") !== to) { if (n.locked) out.locked++; else out.nodes.push(n); } });
    st.weeks.forEach(function (w) { if (isObj(w) && !w.deletedAt) list(w.goals).forEach(function (x) { if (isObj(x) && x.goalId === g.id && !x.done && (x.priority || "medium") !== to) { if (x.locked) out.locked++; else out.weeks.push({ weekId: w.id, goalId: x.id }); } }); });
    st.tasks.forEach(function (t) { if (openTask(t, g) && (t.priority || "medium") !== to) { if (t.locked) out.locked++; else out.tasks.push(t); } });
    return out;
  }

  function fmtMetric(m, v) {
    const n = Number(v).toLocaleString("en-US", { maximumFractionDigits: 2 });
    return m.kind === "money" ? (m.unit || "$") + n : m.kind === "percent" ? n + "%" : n + (m.unit && m.kind !== "recurring" ? " " + m.unit : "");
  }
  // The number furthest behind where the time says it should be, with the pace it has had and the day it would arrive at that pace.
  // -> { m, days, perWeek, needWeek, projected } | null. Needs a known start, two weeks of time, and some movement toward the target.
  function laggingMetric(g, p, tl, today) {
    const start = GL.startOf(g);
    if (!start || tl.share === null || !isDate(g.targetDate) || tl.days <= 0) return null;
    const days = diff(start, today);
    if (days < 14) return null;
    let best = null;
    GL.metrics(g).forEach(function (m) {
      if (!m.startKnown || m.waiting || m.target === m.start) return;
      const pm = (p.metrics || []).filter(function (x) { return x.id === m.id; })[0];
      if (!pm || pm.pct === null) return;
      const gap = pm.pct - Math.round(100 * tl.share);
      if (gap > -10 || (best && gap >= best.gap)) return;
      const moved = m.current - m.start, span = m.target - m.start;
      const perDay = moved * span > 0 ? moved / days : 0, remaining = m.target - m.current;
      let projected = "";
      if (perDay !== 0 && remaining * perDay > 0) { const need = Math.ceil(remaining / perDay); if (need > 0 && need <= 1826) projected = GL.addDays(today, need); }
      best = { gap: gap, m: m, days: days, perWeek: Math.abs(perDay) * 7, needWeek: Math.abs(remaining) / (tl.days / 7), projected: projected };
    });
    return best;
  }

  // The suggestions for a goal now, most pressing first. o: { free: { date: minutes }, days: [weekday numbers], all: true (include dismissed ones) }.
  // -> [ { id, kind, tone, title, why, assumed, effects: [text], fields: [{ name, label, type, value, options, required, hint }], applyLabel, open } ]
  function suggest(g, state, today, o) {
    const opt = o || {}, st = stateOf(state), out = [];
    if (!isObj(g) || !g.id || g.completed || !isDate(today)) return out;
    const gone = opt.all ? {} : dismissedSet(g), cps = SP.split(g, st.tasks, today), p = GL.progress(g, st.tasks), tl = SP.timeLeft(g, today), stat = SP.status(g, st.tasks, today);
    const add = function (s) { if (!gone[s.id]) out.push(Object.assign({ tone: "info", assumed: "", effects: [], fields: [], applyLabel: "Approve", open: "" }, s)); };

    // everything is reached
    if (p.reached) add({ id: "done:" + g.id, kind: "done", tone: "info", title: "Everything is reached", why: "Every number is at its target and every checkpoint is done.", effects: ["The goal is marked complete. You can reopen it."], applyLabel: "Mark complete" });

    // a checkpoint finished well before its date
    cps.done.forEach(function (c) {
      if (!c.doneAt || !c.due) return;
      const doneDay = dayOf(c.doneAt), saved = diff(doneDay, c.due);
      if (saved < EARLY_GAIN || diff(doneDay, today) > EARLY_WINDOW || diff(doneDay, today) < 0) return;
      const fields = [], effects = [];
      cps.all.filter(function (x) { return !x.done && x.due && x.dependsOn.indexOf(c.id) !== -1; }).forEach(function (x) {
        const floor = x.dependsOn.map(function (d) { const y = cps.all.filter(function (z) { return z.id === d; })[0]; return y && !y.done && y.due ? y.due : ""; }).concat([today]).sort().pop();
        const to = GL.addDays(x.due, -saved) > floor ? GL.addDays(x.due, -saved) : floor;
        if (diff(to, x.due) < EARLY_MOVE) return;
        fields.push({ name: "d_" + x.id, label: "New date for “" + x.text + "”", type: "date", value: to, required: true, hint: "Now " + shortDate(x.due) + ". Brought forward by the " + plural(saved, "day", "days") + " you saved, but not before today." });
        effects.push("“" + x.text + "”: " + shortDate(x.due) + " → " + shortDate(to));
      });
      if (!fields.length) return;
      add({ id: "early:" + c.id, kind: "early", tone: "info", title: "“" + c.text + "” was done " + plural(saved, "day", "days") + " early", why: "It was due " + shortDate(c.due) + " and you finished it on " + shortDate(doneDay) + ". What comes after it could start sooner. Bringing it forward is optional.", effects: effects, fields: fields, applyLabel: "Bring forward" });
    });

    // a checkpoint that was missed
    cps.overdue.slice(0, 3).forEach(function (c) {
      const to = GL.addDays(today, SLIP_DAYS), moves = movesFor(cps.all, c.id, to);
      add({ id: "overdue:" + c.id + ":" + c.due, kind: "overdue", tone: "warn", title: "“" + c.text + "” is past its date", why: "It was due " + shortDate(c.due) + " (" + plural(diff(c.due, today), "day", "days") + " ago) and is not done. Pick the date you can really commit to, or leave it as it is.",
        assumed: "The date filled in is a week from today. That is an assumption, not a recommendation: change it.", effects: describeMoves(moves).concat(moves.length > 1 ? ["Checkpoints after it move only as far as they have to, keeping the gap you set."] : []),
        fields: [{ name: "due", label: "New date for “" + c.text + "”", type: "date", value: to, required: true, hint: "Not before today." }], applyLabel: "Move it" });
    });

    // the target date
    const lastOpen = upcoming(cps.all).filter(function (c) { return c.due; }).pop(), pastTarget = isDate(g.targetDate) ? cps.upcoming.filter(function (c) { return c.due && c.due > g.targetDate; }) : [];
    if (isDate(g.targetDate) && (tl.over || pastTarget.length)) {
      const last = lastOpen && lastOpen.due > today ? lastOpen.due : "";
      add({ id: "target:" + g.targetDate, kind: "target", tone: "warn", title: tl.over ? "The target date has passed" : "Checkpoints run past the target date",
        why: tl.over ? "The target was " + longDate(g.targetDate) + " and the goal is not done. Choose a new date, or mark it complete if it is finished." : plural(pastTarget.length, "checkpoint is", "checkpoints are") + " dated after " + longDate(g.targetDate) + ", the last on " + shortDate(pastTarget[pastTarget.length - 1].due) + ". Move the target date, or move the checkpoints.",
        assumed: last ? "The date filled in is your last checkpoint's date." : "", effects: ["The target date changes. Checkpoints and the plan are not touched."],
        fields: [{ name: "targetDate", label: "New target date", type: "date", value: last, required: true, hint: tl.over && !last ? "Nothing suggests a date, so it is empty: choose one." : "" }], applyLabel: "Change target date" });
    }

    // obstacles
    list(g.obstacles).filter(function (x) { return isObj(x) && x.id && x.text && !x.resolved; }).slice(0, 2).forEach(function (ob) {
      const up = upcoming(cps.all), next = up[0], dueDefault = next && next.due && next.due >= today ? next.due : GL.addDays(today, 14);
      add({ id: "obstacle:" + ob.id, kind: "obstacle", tone: "warn", title: "An obstacle is open: " + one(ob.text, 80), why: "The planner can't tell what it blocks. If it needs dealing with, make that a checkpoint with a date, and say which checkpoint waits for it.",
        assumed: next && next.due && next.due >= today ? "The date filled in is the next checkpoint's date. That is an assumption: change it." : "The date filled in is two weeks from today. That is an assumption: change it.",
        effects: ["A checkpoint “Clear: " + one(ob.text, 60) + "” is added, with the date you give.", "The checkpoint you pick comes after it."],
        fields: [{ name: "due", label: "Clear it by", type: "date", value: dueDefault, required: true, hint: "Not before today." }, { name: "blocks", label: "Which checkpoint waits for it?", type: "select", value: next ? next.id : "", options: [{ value: "", label: "None" }].concat(cpOptions(cps.all)), required: false }], applyLabel: "Add the checkpoint" });
    });

    // priority changed
    if (isObj(g.priorityShift) && g.priorityShift.at) {
      const t = priorityTargets(g, st), n = t.nodes.length + t.weeks.length + t.tasks.length;
      if (n || t.locked) add({ id: "priority:" + g.priorityShift.at, kind: "priority", tone: "info", title: "Priority changed to " + GL.priorityOf(g), why: "The goal went from " + g.priorityShift.from + " to " + g.priorityShift.to + ". " + plural(n, "open plan item still has", "open plan items still have") + " the old priority.",
        effects: [plural(t.nodes.length, "yearly, quarterly or monthly goal", "yearly, quarterly or monthly goals") + ", " + plural(t.weeks.length, "weekly goal", "weekly goals") + ", " + plural(t.tasks.length, "task", "tasks") + " get " + GL.priorityOf(g) + " priority."].concat(t.locked ? [plural(t.locked, "locked item stays", "locked items stay") + " as it is."] : []), applyLabel: "Update them" });
    }

    // tasks past their day
    const missed = missedTasks(g, st, today);
    if (missed.length) {
      const lockedMissed = st.tasks.filter(function (t) { return openTask(t, g) && t.locked && isDate(t.date) && t.date < today && t.kind !== "deadline" && !t.milestoneId; }).length;
      const s = slotsFor(missed, today, opt), shown = s.moves.slice(0, 5).map(function (m) { return "“" + one(m.text, 50) + "”: " + shortDate(m.from) + " → " + shortDate(m.to); });
      if (s.moves.length) add({ id: "missed:" + missed.slice(0, 5).map(function (t) { return t.id; }).join(","), kind: "missed", tone: "warn", title: plural(missed.length, "task is", "tasks are") + " past " + (missed.length === 1 ? "its" : "their") + " day",
        why: "They are open and their day has passed. They can move to the next days with room" + (opt.free ? ", around your calendar, school, work and rest" : "") + ", keeping their link to the goal." + (opt.free ? "" : " Your calendar was not checked: change a day afterwards if it clashes."),
        effects: shown.concat(s.moves.length > 5 ? ["and " + (s.moves.length - 5) + " more"] : []).concat(s.left.length ? [plural(s.left.length, "task has", "tasks have") + " no day with room in the next " + MISSED_DAYS + " days and stays where it is."] : []).concat(lockedMissed ? [plural(lockedMissed, "locked task stays", "locked tasks stay") + " where " + (lockedMissed === 1 ? "it is" : "they are") + "."] : []), applyLabel: "Reschedule them" });
    }

    // tasks that no longer match their checkpoint
    const stray = outOfStep(g, st, cps.all);
    if (stray.length) add({ id: "sync:" + stray.map(function (x) { return x.task.id + "@" + x.to; }).join(",").slice(0, 120), kind: "sync", tone: "info", title: plural(stray.length, "task no longer matches", "tasks no longer match") + " its checkpoint's date", why: "A checkpoint's date was changed after its task was made.",
      effects: stray.slice(0, 5).map(function (x) { return "“" + one(x.task.text, 50) + "”: " + shortDate(x.task.date) + " → " + shortDate(x.to); }), applyLabel: "Move the tasks" });

    // a review that said something needs adjusting
    const rv = list(g.reviews).filter(function (r) { return isObj(r) && r.adjust && r.id && typeof r.at === "number" && diff(dayOf(r.at), today) <= REVIEW_WINDOW; }).pop();
    if (rv) {
      const open = upcoming(cps.all);
      add({ id: "review:" + rv.id, kind: "review", tone: "info", title: "Your " + rv.kind + " review asked for an adjustment", why: (rv.answers && rv.answers.adjust ? "You wrote: “" + one(rv.answers.adjust, 160) + "”. " : "") + (open.length ? "Pick the checkpoint and the date it should have." : "There is no open checkpoint to move. Open the SMART steps to change the goal."),
        fields: open.length ? [{ name: "checkpoint", label: "Which checkpoint", type: "select", value: "", options: [{ value: "", label: "Choose…" }].concat(cpOptions(cps.all)), required: true }, { name: "due", label: "New date", type: "date", value: "", required: true, hint: "Not before today." }] : [], effects: open.length ? ["Checkpoints after it move only as far as they have to."] : [],
        applyLabel: open.length ? "Move it" : "Open the SMART steps", open: open.length ? "" : "timebound" });
    }

    // a number is behind where the time says it should be: what pace it needs, what pace it has had, and when it would arrive at that pace (an estimate)
    const lag = laggingMetric(g, p, tl, today);
    if (lag && stat.state === "behind" && !cps.overdue.length && isDate(g.targetDate) && !tl.over && !out.some(function (s) { return s.kind === "overdue" || s.kind === "target"; })) {
      const m = lag.m, when = lag.projected, fmt = function (v) { return fmtMetric(m, v); };
      if (when && when > g.targetDate) {
        add({ id: "repace:" + today.slice(0, 7) + ":" + m.id, kind: "repace", tone: "warn", title: "“" + m.name + "” is behind the pace",
          why: "You moved it from " + fmt(m.start) + " to " + fmt(m.current) + " in " + plural(lag.days, "day", "days") + " (about " + fmt(Math.round(lag.perWeek * 10) / 10) + " a week). To reach " + fmt(m.target) + " by " + longDate(g.targetDate) + " it needs about " + fmt(Math.round(lag.needWeek * 10) / 10) + " a week from now. At your pace so far it would arrive around " + longDate(when) + ".",
          assumed: "The date filled in is that estimate. It assumes your pace stays the same, so it is a guess to change, not a promise. You can also keep the date and put in more effort: open the steps to change the target or the dates.",
          effects: ["The target date moves to the day you choose. Nothing else changes: checkpoints, the plan and the numbers stay as they are."],
          fields: [{ name: "targetDate", label: "New target date", type: "date", value: when, required: true, hint: "Today or later." }], applyLabel: "Move the target date" });
      }
    }
    // well behind, nothing overdue: the rules can't say what to change
    if (stat.state === "behind" && !cps.overdue.length && !out.some(function (s) { return s.kind === "overdue" || s.kind === "target" || s.kind === "repace"; })) {
      add({ id: "pace:" + today.slice(0, 7), kind: "pace", tone: "warn", title: "Behind the pace", why: stat.reasons.join(" ") + " There is no automatic fix: the right change depends on whether the target, the date or the effort should move.",
        effects: ["Nothing changes until you edit the goal."], applyLabel: "Review dates and targets", open: "timebound" });
    }
    const rank = { warn: 0, info: 1 };
    return out.sort(function (a, b) { return rank[a.tone] - rank[b.tone]; }).slice(0, SHOW_MAX);
  }

  /* ---------------- acting on one ---------------- */

  function dismissed(g, id) { const l = list(g.dismissed).filter(function (x) { return x !== id; }); l.push(id); return l.slice(-DISMISSED_MAX); }
  function withGoal(goals, id, fn) {
    const l = list(goals), cur = l.filter(function (g) { return isObj(g) && g.id === id; })[0];
    return cur ? { cur: cur, make: function (next) { return l.map(function (g) { return g === cur ? next : g; }); } } : null;
  }
  function moveTasks(tasks, patches) { const by = {}; patches.forEach(function (p) { by[p.id] = p.to; }); return tasks.map(function (t) { return by[t.id] ? Object.assign({}, t, { date: by[t.id] }) : t; }); }

  // Approving one suggestion. values: what the person typed into its fields. state: { nodes, weeks, tasks } now.
  // -> { ok, error, goals, goal, state: { tasks?, nodes?, weeks? } (only the lists that changed), summary, open } ; nothing is saved here.
  function apply(goals, goalId, suggestionId, values, state, today, ctx, o) {
    const c = ctx || {}, now = typeof c.now === "number" ? c.now : Date.now(), v = isObj(values) ? values : {}, st = stateOf(state);
    const w = withGoal(goals, goalId); if (!w) return { ok: false, goals: goals, error: "That goal isn't there any more." };
    const g = w.cur, sug = suggest(g, st, today, Object.assign({}, o || {}, { all: true })).filter(function (s) { return s.id === suggestionId; })[0];
    if (!sug) return { ok: false, goals: goals, error: "That suggestion no longer applies, so nothing was changed." };
    if (sug.open) return { ok: true, goals: goals, goal: g, state: {}, summary: "", open: sug.open };       // it only points at the steps: nothing changes
    const cps = SP.split(g, st.tasks, today), fail = function (m) { return { ok: false, goals: goals, error: m }; };
    const done = function (next, text, changed, summary) {
      const withH = GL.withHistory(Object.assign({}, next, { dismissed: dismissed(next, sug.id), updatedAt: now }), { kind: "adjust", text: one(text, 200) }, now, (changed && changed.tasks) || st.tasks);
      return { ok: true, goals: w.make(withH), goal: withH, state: changed || {}, summary: summary || text, open: "" };
    };
    const dateOf = function (name, floor) {
      const d = String(v[name] === undefined || v[name] === null ? "" : v[name]).trim();
      if (!isDate(d)) return { error: "Choose a date." };
      if (d < (floor || today)) return { error: "Choose today or a later date." };
      return { date: d };
    };

    if (sug.kind === "done") { const r = GL.setCompleted(goals, goalId, true, c); return r.ok ? Object.assign(done(r.goal, "Marked complete", null, "Marked “" + one(g.name, 60) + "” complete."), {}) : fail("That goal isn't there any more."); }

    if (sug.kind === "early" || sug.kind === "overdue" || sug.kind === "review") {
      let moves = [];
      if (sug.kind === "overdue") {
        const cp = cps.all.filter(function (x) { return sug.id.indexOf("overdue:" + x.id + ":") === 0; })[0], d = dateOf("due"); if (d.error) return fail(d.error);
        moves = movesFor(cps.all, cp.id, d.date);
      } else if (sug.kind === "review") {
        const cp = cps.all.filter(function (x) { return x.id === v.checkpoint && !x.done; })[0]; if (!cp) return fail("Choose a checkpoint.");
        const d = dateOf("due"); if (d.error) return fail(d.error);
        moves = movesFor(cps.all, cp.id, d.date);
      } else {
        for (let i = 0; i < sug.fields.length; i++) {
          const f = sug.fields[i], d = dateOf(f.name); if (d.error) return fail(d.error);
          moves = moves.concat(movesFor(cps.all, f.name.slice(2), d.date));
        }
      }
      if (!moves.length) return fail("That date is the one it already has.");
      const mv = {}; moves.forEach(function (m) { mv[m.id] = m; });
      const ms = list(g.milestones).map(function (m) { return isObj(m) && mv[m.id] ? Object.assign({}, m, { due: mv[m.id].to }) : m; });
      // the task of a moved checkpoint goes with it when it was on the old date (and is not locked)
      const patches = [];
      let locked = 0;
      st.tasks.forEach(function (t) {
        const m = moves.filter(function (x) { return openTask(t, g) && (t.milestoneId === x.id || list(g.milestones).some(function (cp) { return cp.id === x.id && cp.taskId === t.id; })) && t.date === x.from; })[0];
        if (!m) return;
        if (t.locked) { locked++; return; }
        patches.push({ id: t.id, to: m.to });
      });
      const text = "Adjusted with your approval (" + sug.kind + "): " + describeMoves(moves).join("; ");
      const r = done(Object.assign({}, g, { milestones: ms }), text, patches.length ? { tasks: moveTasks(st.tasks, patches) } : {}, "Moved " + plural(moves.length, "checkpoint", "checkpoints") + (patches.length ? " and " + plural(patches.length, "task", "tasks") : "") + "." + (locked ? " " + plural(locked, "locked task was", "locked tasks were") + " left where " + (locked === 1 ? "it is" : "they are") + "." : ""));
      r.moves = moves; return r;
    }

    if (sug.kind === "target" || sug.kind === "repace") {
      const d = dateOf("targetDate", GL.startOf(g) && GL.startOf(g) > today ? GL.startOf(g) : today); if (d.error) return fail(d.error);
      if (d.date === g.targetDate) return fail("That is already the target date.");
      return done(Object.assign({}, g, { targetDate: d.date }), "Target date changed from " + longDate(g.targetDate) + " to " + longDate(d.date) + " (you approved it)", null, "Target date is now " + longDate(d.date) + ".");
    }

    if (sug.kind === "obstacle") {
      const ob = list(g.obstacles).filter(function (x) { return isObj(x) && sug.id === "obstacle:" + x.id; })[0], d = dateOf("due"); if (!ob) return fail("That obstacle isn't there any more."); if (d.error) return fail(d.error);
      const cur = list(g.milestones); if (cur.length >= GL.MS_LIMIT) return fail("A goal can have up to " + GL.MS_LIMIT + " checkpoints.");
      const id = c.makeId ? c.makeId("milestone") : "milestone_" + now + "_" + cur.length;
      const added = { id: id, text: ("Clear: " + one(ob.text, 80)).slice(0, GL.MS_MAX), done: false, due: d.date, requirement: "The obstacle is resolved: " + one(ob.text, 150), basis: "adjust" };
      const blocks = String(v.blocks || ""), ms = cur.map(function (m) { return isObj(m) && m.id === blocks && blocks ? Object.assign({}, m, { dependsOn: list(m.dependsOn).concat([id]) }) : m; }).concat([added]);
      return done(Object.assign({}, g, { milestones: ms }), "Added a checkpoint to clear an obstacle: " + added.text + " by " + shortDate(d.date), null, "Added “" + added.text + "” for " + shortDate(d.date) + ".");
    }

    if (sug.kind === "priority") {
      const t = priorityTargets(g, st), to = GL.priorityOf(g);
      const ids = {}; t.nodes.forEach(function (n) { ids[n.id] = true; });
      const wk = {}; t.weeks.forEach(function (x) { wk[x.goalId] = true; });
      const tk = {}; t.tasks.forEach(function (x) { tk[x.id] = true; });
      const changed = {};
      if (t.nodes.length) changed.nodes = st.nodes.map(function (n) { return isObj(n) && ids[n.id] ? Object.assign({}, n, { priority: to, updatedAt: now }) : n; });
      if (t.weeks.length) changed.weeks = st.weeks.map(function (r) { return isObj(r) && list(r.goals).some(function (x) { return wk[x.id]; }) ? Object.assign({}, r, { goals: list(r.goals).map(function (x) { return isObj(x) && wk[x.id] ? Object.assign({}, x, { priority: to, updatedAt: now }) : x; }) }) : r; });
      if (t.tasks.length) changed.tasks = st.tasks.map(function (x) { return tk[x.id] ? Object.assign({}, x, { priority: to }) : x; });
      const n = t.nodes.length + t.weeks.length + t.tasks.length;
      return done(g, "Priority " + to + " applied to " + plural(n, "plan item", "plan items") + " (you approved it)", changed, "Updated " + plural(n, "plan item", "plan items") + " to " + to + " priority.");
    }

    if (sug.kind === "missed") {
      const s = slotsFor(missedTasks(g, st, today), today, o || {}), patches = s.moves;
      if (!patches.length) return fail("There is no day with room, so nothing was moved.");
      const text = "Rescheduled " + plural(patches.length, "missed task", "missed tasks") + " (you approved it)";
      return done(g, text, { tasks: moveTasks(st.tasks, patches) }, "Moved " + plural(patches.length, "task", "tasks") + " to the next days with room. They keep their link to the goal.");
    }

    if (sug.kind === "sync") {
      const patches = outOfStep(g, st, cps.all).map(function (x) { return { id: x.task.id, to: x.to }; }).filter(function (p) { return !st.tasks.some(function (t) { return t.id === p.id && t.locked; }); });
      if (!patches.length) return fail("The tasks are locked, so nothing was moved.");
      return done(g, "Moved " + plural(patches.length, "task", "tasks") + " to match its checkpoint (you approved it)", { tasks: moveTasks(st.tasks, patches) }, "Moved " + plural(patches.length, "task", "tasks") + " to their checkpoint's date.");
    }

    return fail("That suggestion can't be applied.");
  }

  // "Not now": the suggestion is not offered again. Changes nothing else.
  function dismiss(goals, goalId, suggestionId, ctx) {
    const now = ctx && typeof ctx.now === "number" ? ctx.now : Date.now(), w = withGoal(goals, goalId);
    if (!w || typeof suggestionId !== "string" || !suggestionId) return { ok: false, goals: goals };
    const next = Object.assign({}, w.cur, { dismissed: dismissed(w.cur, suggestionId), updatedAt: now });
    return { ok: true, goals: w.make(next), goal: next };
  }
  // Brings every dismissed suggestion back (for "Show dismissed").
  function restore(goals, goalId, ctx) {
    const now = ctx && typeof ctx.now === "number" ? ctx.now : Date.now(), w = withGoal(goals, goalId);
    if (!w) return { ok: false, goals: goals };
    const next = Object.assign({}, w.cur, { dismissed: [], updatedAt: now });
    return { ok: true, goals: w.make(next), goal: next };
  }

  return { EARLY_GAIN: EARLY_GAIN, SLIP_DAYS: SLIP_DAYS, suggest: suggest, apply: apply, dismiss: dismiss, restore: restore, movesFor: movesFor, missedTasks: missedTasks, slotsFor: slotsFor, outOfStep: outOfStep, priorityTargets: priorityTargets };
});
