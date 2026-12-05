/* ==========================================================================
   JARVIS — AI planning: what the AI is told about you (pure functions; no page, storage or network, so they can be tested outside
   the browser).

   Every request carries a compact `context` made ONLY from what is saved in JARVIS: your vision, goals (with their real progress),
   plan items, open and recently finished tasks, habits and how consistently you kept them, what is on your calendar, your protected
   times, your reviews and reflections. Nothing is estimated or filled in: where the app has no number (a starting point, a task
   length) the field is simply absent, and the AI is told to say "not enough data".

   Sizes are capped so one request stays small and cheap: the lists are sorted by what matters now (overdue and soonest first) and cut.
   Text you wrote is shortened. Ids are real, so the AI's answer can point at your actual tasks and goals, and anything it points at
   that does not exist is dropped by ai-schemas.js.

   Also here: the "period key" that stops the same plan being generated twice (one monthly plan per month, one weekly plan per week,
   one daily plan per day, one breakdown per goal), and a short hash of what the AI was shown.
   ========================================================================== */

(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./plan-logic.js"), require("./goals-logic.js"), require("./plan-week-logic.js"), require("./day-planner-logic.js"));
  else root.JarvisAiContext = factory(root.JarvisPlanLogic, root.JarvisGoalsLogic, root.JarvisPlanWeekLogic, root.JarvisDayPlannerLogic);
})(typeof self !== "undefined" ? self : this, function (PL, GL, PWL, DPL) {
  "use strict";

  const CAPS = { goals: 20, nodes: 60, tasksOpen: 70, tasksDone: 30, habits: 20, busy: 80, reflections: 7, text: 220 };
  const KINDS = ["smart_goal", "breakdown", "monthly", "weekly", "daily", "reschedule", "review", "progress", "assistant"];

  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function list(v) { return Array.isArray(v) ? v : []; }
  function cut(s, n) { const t = String(s === undefined || s === null ? "" : s).replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; }
  function diff(a, b) { return PL.diffDays(a, b); }
  function mondayOf(date) { return PWL.mondayOf(date); }
  function addDays(d, n) { return PL.addDays(d, n); }
  function nonEmpty(o) { const c = clean(o); return Object.keys(c).length ? c : undefined; }
  function clean(o) { const out = {}; Object.keys(o).forEach(function (k) { const v = o[k]; if (v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length)) return; out[k] = v; }); return out; }
  function minOf(t) { const m = /^(\d{2}):(\d{2})$/.exec(t || ""); return m ? Number(m[1]) * 60 + Number(m[2]) : null; }

  /* ---------------- periods and keys ---------------- */

  // The window a kind of request looks at, from `today`: { from, to }
  function windowFor(kind, input, today, weekStartDay) {
    const i = input || {};
    if (kind === "daily") { const d = PL.isDate(i.date) ? i.date : today; return { from: d, to: d }; }
    if (kind === "weekly") { const w = PL.isDate(i.weekStart) ? mondayOf(i.weekStart) : mondayOf(today); return { from: w, to: addDays(w, 6) }; }
    if (kind === "monthly") { const m = PL.isMonth(i.month) ? i.month : today.slice(0, 7); return { from: PL.monthStart(m), to: PL.monthEnd(m) }; }
    if (kind === "breakdown") return { from: today, to: addDays(today, 13) };
    if (kind === "reschedule") return { from: today, to: addDays(today, 10) };
    if (kind === "review") { const d = PL.isDate(i.date) ? i.date : today; return i.kind === "weekly" ? { from: mondayOf(d), to: addDays(mondayOf(d), 6) } : { from: d, to: d }; }
    return { from: today, to: addDays(today, 7) };
  }
  // One plan per period: the key a stored run is looked up by. "" means "not a periodic plan" (always allowed; the screen decides).
  function periodKey(kind, input, today) {
    const i = input || {};
    if (kind === "monthly") return "monthly|" + (PL.isMonth(i.month) ? i.month : today.slice(0, 7));
    if (kind === "weekly") return "weekly|" + (PL.isDate(i.weekStart) ? mondayOf(i.weekStart) : mondayOf(today));
    if (kind === "daily") return "daily|" + (PL.isDate(i.date) ? i.date : today);
    if (kind === "breakdown") return i.goalId ? "breakdown|" + i.goalId : "";
    if (kind === "review") return "review|" + (i.kind === "weekly" ? "w" : "d") + "|" + (PL.isDate(i.date) ? i.date : today);
    return "";
  }
  // A short stable fingerprint of what the AI is shown (the clock is left out, so reopening the app doesn't change it).
  function hash(value) {
    const s = stable(value);
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h.toString(16) + "-" + s.length;
  }
  function stable(v) {
    if (Array.isArray(v)) return "[" + v.map(stable).join(",") + "]";
    if (isObj(v)) return "{" + Object.keys(v).sort().filter(function (k) { return k !== "now"; }).map(function (k) { return JSON.stringify(k) + ":" + stable(v[k]); }).join(",") + "}";
    return JSON.stringify(v === undefined ? null : v);
  }

  /* ---------------- sections ---------------- */

  function goalBrief(g, tasks, today) {
    const p = GL.progress(g, tasks), start = g.createdAt ? new Date(g.createdAt).toISOString().slice(0, 10) : "";
    let expected = null;
    if (GL.isDate(g.targetDate) && start && g.targetDate > start) expected = Math.max(0, Math.min(100, Math.round(100 * diff(start, today) / diff(start, g.targetDate))));
    const sm = isObj(g.smart) ? g.smart : null;
    const measurable = p.mode === "numeric" ? clean({ start: g.startValue === undefined ? undefined : p.start, current: g.currentValue === undefined ? undefined : p.current, target: p.target, unit: p.unit }) : p.mode === "milestones" ? { done: p.done, total: p.total } : null;
    const road = list(g.roadmap).slice(0, 12).map(function (r) { return clean({ label: cut(r.label, 40), period: cut(r.period, 24), outcome: cut(r.outcome, 120) }); });
    // A goal made in the SMART steps: what the person wrote (framework), the numbers it tracks (metrics) and its checkpoints with their order, so a plan is built on
    // their own words and dates, not guessed. Other goals are drawn exactly as before.
    let smartPart = {};
    if (isObj(g.framework) || p.mode === "metrics") {
      const f = isObj(g.framework) ? g.framework : {}, sp = isObj(f.specific) ? f.specific : {}, ac = isObj(f.achievable) ? f.achievable : {}, rl = isObj(f.relevant) ? f.relevant : {}, ms = isObj(f.measurable) ? f.measurable : {};
      smartPart = { startDate: GL.startOf ? GL.startOf(g) || undefined : undefined,
        metrics: GL.metrics ? GL.metrics(g).slice(0, 6).map(function (m) { return clean({ id: m.id, name: cut(m.name, 40), kind: m.kind, unit: m.unit || undefined, start: m.startKnown ? m.start : undefined, current: m.startKnown ? m.current : undefined, target: m.target, weight: m.weight !== 1 ? m.weight : undefined }); }) : undefined,
        checkpoints: list(GL.milestones(g)).slice(0, 24).map(function (m) { return clean({ id: m.id, text: cut(m.text, 70), due: m.due || undefined, requirement: cut(m.requirement, 120) || undefined, dependsOn: list(m.dependsOn).length ? m.dependsOn.slice(0, 4) : undefined, priority: m.priority || undefined, done: GL.milestoneDone(m, tasks) || undefined, basis: m.basis || undefined }); }),
        words: nonEmpty({ what: cut(sp.what, 200), success: cut(sp.success, 160), outcomes: list(sp.outcomes).slice(0, 5).map(function (x) { return cut(x, 80); }), how: cut(ms.how, 160), resources: list(ac.resources).slice(0, 6).map(function (x) { return cut(x, 60); }), skills: list(ac.skills).slice(0, 5).map(function (x) { return cut(x, 60); }), obstacles: list(ac.obstacles).slice(0, 5).map(function (x) { return cut(x, 80); }), realistic: cut(ac.realistic, 160), why: cut(rl.why, 160) }) };
    }
    return clean(Object.assign({ id: g.id, roadmap: road, name: cut(g.name, 80), category: g.category, priority: g.priority, due: GL.isDate(g.targetDate) ? g.targetDate : "", mode: p.mode, progressPct: p.pct, expectedPct: expected, measurable: measurable, completed: !!g.completed || undefined,
      longTerm: g.longTerm || undefined, smart: sm ? clean({ specific: cut(sm.specific, 160), measurable: cut(sm.measurable, 160), startingPoint: cut(sm.startingPoint, 160), obstacles: list(sm.obstacles).slice(0, 4).map(function (x) { return cut(x, 80); }), needsStart: sm.needsStart || undefined }) : undefined,
      milestones: p.mode === "milestones" && !smartPart.checkpoints ? GL.milestones ? list(g.milestones).slice(0, 8).map(function (m) { return clean({ id: m.id, text: cut(m.text, 60), done: !!m.done || undefined, due: m.due }); }) : undefined : undefined }, smartPart));
  }
  function nodeBrief(n, ctx) {
    const linked = ctx.byNode[n.id] || { done: 0, total: 0 };
    return clean({ id: n.id, type: n.type, title: cut(n.title, 90), parentId: n.parentId, year: n.year, quarter: n.quarter, month: n.month, due: n.due, status: n.status === "active" ? "" : n.status, goalId: n.smartGoalId || (n.measure === "goal" ? n.goalId : ""), done: n.doneAt ? true : undefined, tasksDone: linked.done || undefined, tasksTotal: linked.total || undefined });
  }
  function taskBrief(t, ctx) {
    const l = ctx.linkOf[t.id];
    return clean({ id: t.id, text: cut(t.text, 90), date: t.date, time: t.time, durationMin: l && l.estMin ? l.estMin : undefined, priority: t.priority === "medium" ? "" : t.priority, energy: t.energy || undefined, goalId: t.goalId, nodeId: l && l.nodeId, locked: t.locked || undefined,
      overdueDays: t.date && !t.completed && t.date < ctx.today && t.kind !== "scheduled" && !t.habitId ? diff(t.date, ctx.today) : undefined, habit: t.habitId ? true : undefined, ai: t.ai ? true : undefined });
  }
  function habitBrief(h, today) {
    const days = h.completions && isObj(h.completions) ? h.completions : {};
    let done = 0; for (let i = 1; i <= 14; i++) { const d = addDays(today, -i), v = Number(days[d]); if (v > 0) done++; }
    const planDays = list(h.planDays);
    let planned = null;
    if (planDays.length && PL.isDate(h.planFrom || "")) { planned = 0; for (let i = 1; i <= 14; i++) { const d = addDays(today, -i); if (d >= h.planFrom && planDays.indexOf(new Date(d + "T12:00:00Z").getUTCDay()) !== -1) planned++; } }
    else if (Number(h.targetDays) > 0) planned = Math.round(Number(h.targetDays) * 2);
    return clean({ id: h.id, name: cut(h.name, 60), time: h.planTime, days: planDays.length ? planDays : undefined, durationMin: h.planDuration, targetDaysPerWeek: h.targetDays, done14: done, planned14: planned });
  }

  // The timed things inside a window, in time order: events, time blocks, planned habits and timed tasks (a locked task is marked).
  function busyList(items, tasks, from, to) {
    return list(items).filter(function (it) { return isObj(it) && it.date >= from && it.date <= to && !it.allDay && it.time && ["event", "block", "habit", "task", "meal"].indexOf(it.source) !== -1; }).map(function (it) {
      const t = it.source === "task" ? list(tasks).filter(function (x) { return x && x.id === it.id; })[0] : null;
      return clean({ date: it.date, start: it.time, end: it.endTime, title: cut(it.title, 50), kind: it.source, id: it.source === "task" ? it.id : undefined, locked: (t && t.locked) || it.locked || undefined });
    }).sort(function (a, b) { return a.date.localeCompare(b.date) || a.start.localeCompare(b.start); });
  }

  // data: { today, nowHm, zone, weekStartDay, vision, goals, tasks, nodes, links, weeks, days, habits, items, planSettings, aiSettings }
  // opts: { input }  -> the context object
  function build(kind, data, opts) {
    const d = data || {}, input = (opts && opts.input) || {}, today = PL.isDate(d.today) ? d.today : "";
    const tasks = list(d.tasks).filter(function (t) { return isObj(t) && t.id; });
    const links = list(d.links).filter(function (l) { return isObj(l) && !l.deletedAt; });
    const linkOf = {}; links.forEach(function (l) { linkOf[l.id] = l; });
    const archived = {}; links.forEach(function (l) { if (l.archived) archived[l.id] = true; });
    const live = tasks.filter(function (t) { return !archived[t.id]; });
    const win = windowFor(kind, input, today);
    // tasks counted under each plan item (directly), for "3 of 8 done"
    const byNode = {}; live.forEach(function (t) { const l = linkOf[t.id]; if (l && l.nodeId) { const b = byNode[l.nodeId] = byNode[l.nodeId] || { done: 0, total: 0 }; b.total++; if (t.completed) b.done++; } });
    const ctx = { today: today, linkOf: linkOf, byNode: byNode };

    const goals = list(d.goals).filter(function (g) { return isObj(g) && g.id; });
    const openGoals = goals.filter(function (g) { return !g.completed; });
    const goalsOut = (kind === "progress" || kind === "assistant" || kind === "monthly" || kind === "weekly" || kind === "smart_goal" || kind === "breakdown" ? openGoals : openGoals).slice(0, CAPS.goals).map(function (g) { return goalBrief(g, live, today); });
    if (kind === "breakdown" && input.goalId) { const only = goalsOut.filter(function (g) { return g.id === input.goalId; }); if (only.length) goalsOut.splice(0, goalsOut.length, only[0]); }

    const nodes = PL.liveNodes(list(d.nodes)).filter(function (n) { return n.status !== "dropped" && (!n.doneAt || kind === "monthly") && (!n.year || n.year >= Number(today.slice(0, 4)) - 0); })
      .sort(function (a, b) { return (a.type === b.type ? 0 : ["objective", "priority", "milestone"].indexOf(a.type) - ["objective", "priority", "milestone"].indexOf(b.type)) || (a.year || 0) - (b.year || 0) || (a.quarter || 0) - (b.quarter || 0) || String(a.month).localeCompare(String(b.month)); })
      .slice(0, CAPS.nodes).map(function (n) { return nodeBrief(n, ctx); });

    const open = live.filter(function (t) { return !t.completed; });
    const rank = function (t) { return (t.date && t.date < today && t.kind !== "scheduled" ? 0 : t.date === today ? 1 : 2); };
    const openSorted = open.slice().sort(function (a, b) { return rank(a) - rank(b) || String(a.date).localeCompare(String(b.date)) || String(a.time).localeCompare(String(b.time)); });
    const horizonEnd = addDays(today, kind === "monthly" || kind === "breakdown" || kind === "assistant" ? 35 : 16);
    const inWindow = openSorted.filter(function (t) { return !t.date || t.date <= horizonEnd; });
    const recentFrom = addDays(today, -(kind === "monthly" ? 35 : 14));
    const done = live.filter(function (t) { return t.completed && t.date >= recentFrom; }).sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); }).slice(0, CAPS.tasksDone);
    // A task that stands for one day of a habit is history once its day has passed: a missed habit is never an overdue task.
    const overdue = open.filter(function (t) { return t.date && t.date < today && t.kind !== "scheduled" && !t.habitId; });
    const tasksOut = clean({ open: inWindow.slice(0, CAPS.tasksOpen).map(function (t) { return taskBrief(t, ctx); }), overdue: kind === "reschedule" ? overdue.slice(0, 40).map(function (t) { return taskBrief(t, ctx); }) : undefined,
      recentDone: done.map(function (t) { return clean({ id: t.id, text: cut(t.text, 70), date: t.date }); }), counts: { open: open.length, overdue: overdue.length, doneLast14: live.filter(function (t) { return t.completed && t.date >= addDays(today, -14); }).length } });
    if (kind === "reschedule" && Array.isArray(input.taskIds) && input.taskIds.length) tasksOut.requested = input.taskIds.slice(0, 40);

    const busy = busyList(d.items, tasks, win.from, win.to).slice(0, CAPS.busy);

    const ps = isObj(d.planSettings) ? d.planSettings : {}, ai = isObj(d.aiSettings) ? d.aiSettings : {};
    const protectedTimes = list(ai.protected).filter(function (p) { return isObj(p) && minOf(p.start) !== null && minOf(p.end) !== null; }).slice(0, 12).map(function (p) { return clean({ label: cut(p.label, 30), days: list(p.days).length === 7 ? undefined : list(p.days), start: p.start, end: p.end }); });
    const weekGoals = []; list(d.weeks).forEach(function (w) { if (isObj(w) && !w.deletedAt && w.weekStart >= addDays(win.from, -7) && w.weekStart <= win.to) list(w.goals).forEach(function (g) { weekGoals.push(clean({ id: g.id, weekStart: w.weekStart, title: cut(g.title, 90), parentId: g.parentId, goalId: g.goalId, steps: list(g.steps).slice(0, 6).map(function (s) { return clean({ text: cut(s.text, 60), done: s.done || undefined }); }) })); }); });

    const reflections = [];
    list(d.days).filter(function (r) { return isObj(r) && !r.deletedAt && PL.isDate(r.date) && r.date < today && r.date >= addDays(today, -CAPS.reflections - 7); }).sort(function (a, b) { return b.date.localeCompare(a.date); }).slice(0, CAPS.reflections).forEach(function (r) {
      const v = DPL.read(r);
      if (v.reflection || v.notes) reflections.push(clean({ date: r.date, reflection: cut(v.reflection, CAPS.text), notes: cut(v.notes, 120) }));
    });
    const wkRecs = list(d.weeks).filter(function (w) { return isObj(w) && !w.deletedAt && w.weekStart && w.weekStart < mondayOf(today) && (w.wins || w.lessons || w.nextFocus || w.unfinished); }).sort(function (a, b) { return b.weekStart.localeCompare(a.weekStart); }).slice(0, 2)
      .map(function (w) { return clean({ weekStart: w.weekStart, wins: cut(w.wins, CAPS.text), obstacles: cut(w.lessons, CAPS.text), unfinished: cut(w.unfinished, 160), nextFocus: cut(w.nextFocus, 160) }); });

    const out = { kind: kind, today: today, now: d.nowHm || "", timezone: d.zone || "", weekStartsOn: "monday", window: win };
    if (isObj(d.vision) && (d.vision.statement || d.vision.targetDate)) out.vision = clean({ statement: cut(d.vision.statement, 400), targetDate: d.vision.targetDate });
    out.goals = goalsOut;
    if (kind !== "smart_goal") { out.plan = clean({ nodes: nodes, weekGoals: weekGoals.slice(0, 20) }); out.tasks = tasksOut; }
    if (kind === "smart_goal") out.tasks = { counts: tasksOut.counts };
    if (["breakdown", "monthly", "weekly", "daily", "reschedule", "review", "progress", "assistant"].indexOf(kind) !== -1) out.habits = list(d.habits).filter(function (h) { return isObj(h) && h.id && !h.archivedAt && !h.archived; }).slice(0, CAPS.habits).map(function (h) { return habitBrief(h, today); });
    if (kind !== "smart_goal" && kind !== "progress") out.calendar = { busy: busy };
    out.protected = protectedTimes;
    out.settings = clean({ awakeFrom: ps.dayStart, awakeTo: ps.dayEnd, dailyLimitHours: ps.dailyLimitHours });
    if (["monthly", "weekly", "daily", "reschedule", "review", "progress", "assistant"].indexOf(kind) !== -1) out.reviews = clean({ days: reflections, weeks: wkRecs });
    if (list(ai.insights).length) out.insights = list(ai.insights).slice(0, 8).map(function (x) { return cut(isObj(x) ? x.text : x, 200); });
    return clean(out);
  }

  return { CAPS: CAPS, KINDS: KINDS, build: build, busyList: busyList, windowFor: windowFor, periodKey: periodKey, hash: hash, goalBrief: goalBrief };
});
