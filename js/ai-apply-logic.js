/* ==========================================================================
   JARVIS — AI planning: showing a proposal, applying the parts you approve, and taking it back (pure functions; no page, storage
   or network, so they can be tested outside the browser).

   A proposal is the list of "ops" the server returned (see ai-schemas.js). Nothing in it has happened yet. This file does three things:

     preview(ops, state, ctx)         one plain row per op for the review screen: what it would do, which parent it belongs to, whether
                                      it would duplicate something you already have, whether it changes something you already decided
                                      (a "sensitive" op: shown switched off), and whether it is blocked (a locked task).
     apply(ops, picked, state, ctx)   makes the changes you approved, in the app's own records (goals, plan items, tasks, links, weekly
                                      and daily records), using the same rules the screens use, so nothing here can make a record the
                                      rest of the app would refuse. Returns the new lists and an undo record. Habits live inside the
                                      Habits module, so those come back as `effects` for the screen to carry out.
     undo(state, record)              puts the records back as they were (what was created goes; what was changed returns).

   Rules that never bend:
     - nothing is applied unless its index is in `picked`; sensitive ops (deadlines, statuses) are applied only if you picked them;
     - a LOCKED task (locked: true) is never moved, re-timed, re-prioritised or archived by an AI proposal;
     - a duplicate (same goal, plan item, weekly goal or task you already have) is skipped, never added twice;
     - everything created is marked  ai: { run, op, at }  so the app can tell what the AI made from what you made. Editing it later is
       normal; the mark only says where it started;
     - a recurring habit that was missed is never turned into a task (the server is told, and nothing here creates one);
     - an op whose parent was skipped or refused is skipped too (and says why), so nothing is left hanging without a parent.

   state: { goals, tasks, nodes, links, weeks, days }  (the lists as saved).  ctx: { now, today, runId, makeId(prefix), zone? }
   ========================================================================== */

(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./plan-logic.js"), require("./plan-week-logic.js"), require("./day-planner-logic.js"));
  else root.JarvisAiApply = factory(root.JarvisPlanLogic, root.JarvisPlanWeekLogic, root.JarvisDayPlannerLogic);
})(typeof self !== "undefined" ? self : this, function (PL, PWL, DPL) {
  "use strict";

  const DAY_MS = 86400000;
  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function norm(s) { return String(s === undefined || s === null ? "" : s).toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim(); }
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function list(v) { return Array.isArray(v) ? v : []; }
  function dayNo(d) { return Math.round(Date.parse(d + "T12:00:00Z") / DAY_MS); }
  function timeLabel(t) { const m = /^(\d{2}):(\d{2})$/.exec(t || ""); if (!m) return ""; const h = Number(m[1]); return ((h + 11) % 12 + 1) + ":" + m[2] + (h < 12 ? " AM" : " PM"); }
  function dateLabel(d) { return /^\d{4}-\d{2}-\d{2}$/.test(d || "") ? new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : ""; }
  function normalizeState(s) {
    const x = s || {};
    return { goals: list(x.goals).slice(), tasks: list(x.tasks).slice(), nodes: list(x.nodes).slice(), links: list(x.links).slice(), weeks: list(x.weeks).slice(), days: list(x.days).slice(), habits: list(x.habits).slice() };
  }
  function liveGoals(st) { return st.goals.filter(function (g) { return isObj(g) && g.id && !g.completed; }); }
  function liveTasks(st) { return st.tasks.filter(function (t) { return isObj(t) && t.id; }); }
  // Everything made is marked with the run it came from; src "rules" says JARVIS's own planner made it from your dates and numbers (no AI model was asked).
  function mark(ctx, op) { const m = { run: ctx.runId || "", op: op.ref || op.op, at: ctx.now }; if (ctx.src === "rules") m.src = "rules"; return m; }
  // What a plan item or weekly goal looked like when the planner made it (and each time it adjusted it). A later adjustment compares it with what is
  // there now: if they differ, you changed it, and it is left as you wrote it.
  function sigOf(x) { return isObj(x) ? [x.title || "", x.due || "", x.successMetric || ""].join("|") : ""; }
  function mondayOf(date) { return PWL && PWL.mondayOf ? PWL.mondayOf(date) : date; }

  /* ---------------- looking things up: a ref made in this answer, or something that already exists ---------------- */

  function finder(st, made) {
    return {
      goal: function (ref) { if (made[ref] && made[ref].kind === "goal") return made[ref].id; return st.goals.some(function (g) { return g && g.id === ref; }) ? ref : ""; },
      node: function (ref) { if (made[ref] && made[ref].kind === "node") return made[ref].id; return PL.live(st.nodes).some(function (n) { return n.id === ref; }) ? ref : ""; },
      task: function (ref) { if (made[ref] && made[ref].kind === "task") return made[ref].id; return st.tasks.some(function (t) { return t && t.id === ref; }) ? ref : ""; },
      weekgoal: function (ref) { return made[ref] && made[ref].kind === "weekgoal" ? made[ref].id : weekGoalExists(st, ref); },
      milestone: function (ref) { if (made[ref] && made[ref].kind === "milestone") return made[ref].id; return st.goals.some(function (g) { return g && list(g.milestones).some(function (m) { return m && m.id === ref; }); }) ? ref : ""; },
      kindOf: function (ref) {
        if (made[ref]) return made[ref].kind;
        if (st.goals.some(function (g) { return g && g.id === ref; })) return "goal";
        if (PL.live(st.nodes).some(function (n) { return n.id === ref; })) return "node";
        if (st.tasks.some(function (t) { return t && t.id === ref; })) return "task";
        return weekGoalExists(st, ref) ? "weekgoal" : "";
      }
    };
  }
  function weekGoalExists(st, id) { for (let i = 0; i < st.weeks.length; i++) { const w = st.weeks[i]; if (isObj(w) && !w.deletedAt && list(w.goals).some(function (g) { return g && g.id === id; })) return id; } return ""; }
  const ENERGY_LABEL = { deep: "Deep work", moderate: "Moderate work", light: "Light work" };
  // A weekly goal by its id, and the Monday of the week it is kept in.
  function weekGoalById(st, id) { for (let i = 0; i < st.weeks.length; i++) { const w = st.weeks[i]; if (isObj(w) && !w.deletedAt) { const g = list(w.goals).filter(function (x) { return x && x.id === id; })[0]; if (g) return g; } } return null; }
  function weekOfGoal(st, id) { for (let i = 0; i < st.weeks.length; i++) { const w = st.weeks[i]; if (isObj(w) && !w.deletedAt && list(w.goals).some(function (x) { return x && x.id === id; })) return w.weekStart || (typeof w.id === "string" ? w.id.slice(3) : ""); } return ""; }
  function nameOfRef(st, made, ref) {
    if (made[ref]) return made[ref].label || ref;
    const g = st.goals.filter(function (x) { return x && x.id === ref; })[0]; if (g) return g.name;
    const n = PL.live(st.nodes).filter(function (x) { return x.id === ref; })[0]; if (n) return n.title;
    const t = st.tasks.filter(function (x) { return x && x.id === ref; })[0]; if (t) return t.text;
    for (let i = 0; i < st.weeks.length; i++) { const wg = list(st.weeks[i] && st.weeks[i].goals).filter(function (x) { return x && x.id === ref; })[0]; if (wg) return wg.title; }
    return "";
  }

  /* ---------------- duplicates ---------------- */

  // Each returns the record you already have (so something built on it can attach to it), or null.
  function dupGoal(st, op) { return liveGoals(st).filter(function (g) { return norm(g.name) === norm(op.name); })[0] || null; }
  function dupNode(st, op, parentId) {
    return PL.live(st.nodes).filter(function (n) {
      return n.type === op.nodeType && norm(n.title) === norm(op.title) && (n.parentId || "") === (parentId || "") && (op.nodeType === "objective" ? n.year === op.year : op.nodeType === "priority" ? n.year === op.year && n.quarter === op.quarter : n.month === op.month);
    })[0] || null;
  }
  // fresh: ids of the tasks this same plan has already made. A plan may repeat a task on later days ("Check where you are" every week), so those only count as
  // duplicates on the same day; the two-week rule is for tasks that were there before the plan.
  function dupTask(st, op, goalId, fresh) {
    const key = norm(op.text), made = Array.isArray(fresh) ? fresh : [];
    return liveTasks(st).filter(function (t) {
      if (t.completed || norm(t.text) !== key) return false;
      if (t.date === op.date) return true;
      return !!goalId && t.goalId === goalId && made.indexOf(t.id) === -1 && Math.abs(dayNo(t.date || op.date) - dayNo(op.date)) <= 14;
    })[0] || null;
  }
  function dupWeekGoal(st, op) {
    const ws = mondayOf(op.weekStart);
    for (let i = 0; i < st.weeks.length; i++) {
      const w = st.weeks[i];
      if (!isObj(w) || w.deletedAt || w.weekStart !== ws) continue;
      const g = list(w.goals).filter(function (x) { return x && norm(x.title) === norm(op.title); })[0];
      if (g) return g;
    }
    return null;
  }

  /* ---------------- the review rows ---------------- */

  /* ---------------- checking a proposed time against what is already there ---------------- */

  function minOf(t) { const m = /^(\d{2}):(\d{2})$/.exec(t || ""); return m ? Number(m[1]) * 60 + Number(m[2]) : null; }
  function clock(min) { const h = Math.floor(min / 60) % 24, m = min % 60; return timeLabel((h < 10 ? "0" : "") + h + ":" + (m < 10 ? "0" : "") + m); }
  function dow(date) { return new Date(date + "T12:00:00Z").getUTCDay(); }
  // Stretches of this day that are taken: busy items (events, blocks, other timed tasks) and protected times (a protected time that
  // runs past midnight, like sleep, takes the end of the day and the start of the next).
  function takenOn(date, busy, prot, skipId) {
    const out = [];
    list(busy).forEach(function (b) {
      if (b.date !== date || (skipId && b.id === skipId)) return;
      const s0 = minOf(b.start), e0 = minOf(b.end) === null ? (s0 === null ? null : s0 + 30) : minOf(b.end);
      if (s0 !== null && e0 !== null && e0 > s0) out.push({ start: s0, end: e0, label: b.title || "something on your calendar" });
    });
    list(prot).forEach(function (p) {
      const a = minOf(p.start), z = minOf(p.end); if (a === null || z === null) return;
      const days = list(p.days).length ? p.days : [0, 1, 2, 3, 4, 5, 6], today = dow(date), prev = (today + 6) % 7;
      if (z > a) { if (days.indexOf(today) !== -1) out.push({ start: a, end: z, label: p.label || "protected time" }); }
      else {                                                         // past midnight: [a, 24:00) today, and [0, z) from yesterday's start
        if (days.indexOf(today) !== -1) out.push({ start: a, end: 1440, label: p.label || "protected time" });
        if (days.indexOf(prev) !== -1) out.push({ start: 0, end: z, label: p.label || "protected time" });
      }
    });
    return out;
  }
  // -> "Overlaps School (8:00 AM–1:00 PM)" or "" ; the length is the one given, the saved estimate, or 30 minutes (the Calendar's own default).
  function conflictOf(op, st, env) {
    if (!env || (op.op !== "task.create" && op.op !== "task.update")) return "";
    const t = op.op === "task.update" ? st.tasks.filter(function (x) { return x && x.id === op.id; })[0] : null;
    const date = op.date || (t && t.date), time = op.time || (t && t.time);
    if (!date || !time || minOf(time) === null) return "";
    const l = t ? PL.linkOf(st.links, t.id) : null, len = op.durationMin || (l && l.estMin) || 30, a = minOf(time), z = a + len;
    const hit = takenOn(date, env.busy, env.protected, t ? t.id : "").filter(function (x) { return a < x.end && z > x.start; })[0];
    return hit ? "Overlaps " + hit.label + " (" + clock(hit.start) + "–" + clock(hit.end) + ")" : "";
  }
  function dayLoadWarning(ops, i, st, env) {
    if (!env || !env.limitMin) return "";
    const op = ops[i];
    if (op.op !== "task.create" && op.op !== "task.update") return "";
    const t = op.op === "task.update" ? st.tasks.filter(function (x) { return x && x.id === op.id; })[0] : null, date = op.date || (t && t.date);
    if (!date || !(op.time || (t && t.time))) return "";
    const lenOf = function (task, o) { const l = task ? PL.linkOf(st.links, task.id) : null; return (o && o.durationMin) || (l && l.estMin) || 30; };
    let total = 0; const seen = {};
    st.tasks.forEach(function (x) { if (x && !x.completed && x.date === date && x.time && !seen[x.id]) { seen[x.id] = true; total += lenOf(x, null); } });
    for (let k = 0; k <= i; k++) {
      const o = ops[k]; if (o.op !== "task.create" && o.op !== "task.update") continue;
      const tk = o.op === "task.update" ? st.tasks.filter(function (x) { return x && x.id === o.id; })[0] : null, d2 = o.date || (tk && tk.date);
      if (d2 !== date || !(o.time || (tk && tk.time))) continue;
      if (tk && seen[tk.id]) { if (o.date && tk.date !== o.date) total += 0; continue; }
      if (!tk) total += lenOf(null, o);
    }
    return total > env.limitMin ? "Takes the day past your " + Math.round(env.limitMin / 60 * 10) / 10 + "-hour limit" : "";
  }

  // -> [{ index, op, icon, title, detail, parent, why, sensitive, ai: true, status: "new"|"duplicate"|"locked"|"missing", checked }]
  // env (optional): { busy: [{ date, start, end, title, id }], protected: [{ label, days, start, end }], limitMin }: rows that would land on top of something say so.
  function preview(ops, state, ctx, env) {
    const st = normalizeState(state), made = {}, f = finder(st, made), out = [];
    list(ops).forEach(function (op, index) {
      const row = { index: index, op: op.op, title: "", detail: "", parent: "", why: op.why || "", sensitive: !!op.sensitive, status: "new", checked: !op.sensitive, kind: "" };
      const parentName = function (ref) { return ref ? nameOfRef(st, made, ref) : ""; };
      switch (op.op) {
        case "goal.create":
          row.kind = "Goal"; row.title = op.name; row.detail = "Due " + dateLabel(op.due) + (op.trackMode === "numeric" && op.targetValue !== undefined ? " · target " + op.targetValue + (op.unit ? " " + op.unit : "") : "") + (op.milestones && op.milestones.length ? " · " + op.milestones.length + " milestones" : "");
          { const d = dupGoal(st, op); if (d) row.status = "duplicate"; made[op.ref] = { kind: "goal", id: d ? d.id : "~" + op.ref, label: op.name }; }
          break;
        case "milestone.create":
          row.kind = "Checkpoint"; row.title = op.text; row.detail = (op.due ? "By " + dateLabel(op.due) : "No date") + (op.requirement ? " · Done when: " + op.requirement : "") + (op.priority ? " · " + op.priority + " priority" : "");
          row.parent = parentName(op.goal);
          { const g = st.goals.filter(function (x) { return x && x.id === op.goal; })[0]; if (g && list(g.milestones).some(function (m) { return m && norm(m.text) === norm(op.text); })) row.status = "duplicate"; }
          made[op.ref] = { kind: "milestone", id: "~" + op.ref, label: op.text };
          if (op.assumed) { row.checked = false; row.warning = "An assumption: check the date and what “done” means before you switch it on."; }
          break;
        case "node.create":
          row.kind = { objective: "Yearly objective", priority: "Quarterly goal", milestone: "Monthly goal" }[op.nodeType]; row.title = op.title;
          if (op.assumed) { row.checked = false; row.warning = "An assumption: check it before you switch it on."; }
          row.detail = op.nodeType === "objective" ? String(op.year) : op.nodeType === "priority" ? op.year + " Q" + op.quarter : op.month;
          row.parent = parentName(op.parent) || parentName(op.goal);
          { const pid = op.parent ? f.node(op.parent) : "", d = pid && pid.charAt(0) !== "~" ? dupNode(st, op, pid) : (!op.parent ? dupNode(st, op, "") : null); if (d) row.status = "duplicate"; made[op.ref] = { kind: "node", id: d ? d.id : "~" + op.ref, label: op.title }; }
          break;
        case "weekgoal.create":
          row.kind = "Weekly goal"; row.title = op.title; row.detail = "Week of " + dateLabel(mondayOf(op.weekStart)) + (op.steps && op.steps.length ? " · " + op.steps.length + " steps" : "");
          row.parent = parentName(op.parent) || parentName(op.goal);
          { const d = dupWeekGoal(st, op); if (d) row.status = "duplicate"; made[op.ref] = { kind: "weekgoal", id: d ? d.id : "~" + op.ref, label: op.title }; }
          break;
        case "task.create":
          row.kind = "Task"; row.title = op.text; row.detail = dateLabel(op.date) + (op.time ? " · " + timeLabel(op.time) : "") + (op.durationMin ? " · " + op.durationMin + " min" : "") + (op.energy ? " · " + ENERGY_LABEL[op.energy] : "");
          row.parent = parentName(op.parent) || parentName(op.goal);
          { const gid = op.goal ? f.goal(op.goal) : "", d = dupTask(st, op, gid && gid.charAt(0) !== "~" ? gid : ""); if (d) row.status = "duplicate"; made[op.ref] = { kind: "task", id: d ? d.id : "~" + op.ref, label: op.text }; }
          break;
        case "task.update": {
          const t = st.tasks.filter(function (x) { return x && x.id === op.id; })[0];
          row.kind = "Move task"; row.title = t ? t.text : (made[op.id] ? made[op.id].label : "(task)");
          const parts = [];
          if (op.date) parts.push(dateLabel(t && t.date) + " → " + dateLabel(op.date));
          if (op.time) parts.push((t && t.time ? timeLabel(t.time) : "no time") + " → " + timeLabel(op.time));
          if (op.durationMin) parts.push(op.durationMin + " min");
          if (op.priority) parts.push("priority " + op.priority);
          if (op.text) parts.push("renamed “" + op.text + "”");
          row.detail = parts.join(" · ");
          if (t && t.locked) { row.status = "locked"; row.checked = false; row.detail = "Locked, so it won't be moved"; }
          if (!t && !made[op.id]) row.status = "missing";
          break;
        }
        case "task.archive": {
          const t = st.tasks.filter(function (x) { return x && x.id === op.id; })[0];
          row.kind = "Put away"; row.title = t ? t.text : "(task)"; row.detail = "No longer relevant: it leaves your counts (nothing is deleted)";
          if (t && t.locked) { row.status = "locked"; row.checked = false; row.detail = "Locked, so it stays"; }
          if (!t) row.status = "missing";
          break;
        }
        case "habit.create":
          row.kind = "Habit"; row.title = op.name; row.parent = parentName(op.goal);
          if (st.habits.some(function (h) { return isObj(h) && !h.archivedAt && !h.archived && norm(h.name) === norm(op.name); })) { row.status = "duplicate"; row.checked = false; }
          row.detail = (op.time ? timeLabel(op.time) + (op.times && op.times.length ? " and " + op.times.map(timeLabel).join(", ") : "") : "no set time") + (op.days && op.days.length ? " · " + op.days.length + " days a week" : " · daily") + (op.durationMin ? " · " + op.durationMin + " min" : "");
          break;
        case "day.top3":
          row.kind = "Top three"; row.title = "Top three for " + dateLabel(op.date);
          row.detail = op.items.map(function (id) { return nameOfRef(st, made, id) || "(task)"; }).join(" · ");
          if (list(DPL.view(st.days, op.date).top).some(function (x) { return x.taskId; })) row.detail += " (replaces your current top three)";
          break;
        case "week.top3":
          row.kind = "Week's top three"; row.title = "Top three for the week of " + dateLabel(mondayOf(op.weekStart));
          row.detail = op.items.map(function (id) { return nameOfRef(st, made, id) || "(task)"; }).join(" · ");
          break;
        case "node.update": {
          const n = PL.live(st.nodes).filter(function (x) { return x.id === op.id; })[0];
          row.kind = "Plan item change"; row.title = n ? n.title : "(plan item)";
          row.detail = [op.due ? "deadline " + dateLabel(n && n.due) + " → " + dateLabel(op.due) : "", op.status ? "status " + (n ? n.status : "") + " → " + op.status : "", op.title ? "renamed “" + op.title + "”" : ""].filter(Boolean).join(" · ");
          row.warning = "This changes something you decided. It is off unless you switch it on.";
          if (!n) row.status = "missing";
          if (n && n.locked) { row.status = "locked"; row.checked = false; row.detail = "Locked, so it stays"; row.warning = ""; }
          break;
        }
        case "node.retarget": {
          const n = PL.live(st.nodes).filter(function (x) { return x.id === op.id; })[0];
          row.kind = "Adjusted goal"; row.title = n ? n.title : "(plan item)";
          row.detail = [op.title ? "now “" + op.title + "”" : "", op.successMetric ? "measured by " + op.successMetric : "", op.due ? "deadline " + (n && n.due ? dateLabel(n.due) + " → " : "") + dateLabel(op.due) : ""].filter(Boolean).join(" · ");
          if (!n) row.status = "missing";
          if (n && n.locked) { row.status = "locked"; row.checked = false; row.detail = "Locked, so it stays as it is"; }
          break;
        }
        case "weekgoal.update": {
          const g = weekGoalById(st, op.id);
          row.kind = "Adjusted weekly goal"; row.title = g ? g.title : "(weekly goal)";
          row.detail = [op.title ? "now “" + op.title + "”" : "", op.steps ? op.steps.length + " steps" : ""].filter(Boolean).join(" · ");
          if (!g) row.status = "missing";
          if (g && g.locked) { row.status = "locked"; row.checked = false; row.detail = "Locked, so it stays as it is"; }
          break;
        }
        case "goal.update": {
          const g = st.goals.filter(function (x) { return x && x.id === op.id; })[0];
          row.kind = "Goal change"; row.title = g ? g.name : "(goal)";
          row.detail = [op.due ? "target date " + dateLabel(g && g.targetDate) + " → " + dateLabel(op.due) : "", op.name ? "renamed “" + op.name + "”" : ""].filter(Boolean).join(" · ");
          row.warning = "This changes a long-term date you set. It is off unless you switch it on.";
          if (!g) row.status = "missing";
          break;
        }
        default: row.kind = "Change"; row.title = op.op;
      }
      if (row.status === "new") {
        const conflict = conflictOf(op, st, env) || dayLoadWarning(list(ops), index, st, env);
        if (conflict) { row.warning = conflict; row.checked = false; row.conflict = true; }
      }
      if (row.status !== "new") row.checked = false;
      out.push(row);
    });
    return out;
  }

  /* ---------------- applying ---------------- */

  function nextOrderFor(tasks, date) { return tasks.filter(function (t) { return t && t.date === date; }).reduce(function (m, t) { return Math.max(m, Number(t.order) || 0); }, 0) + 1; }
  function snap(rec) { return rec === undefined ? null : clone(rec); }

  // picked: a list of op indexes (sensitive ops included only if listed).
  function apply(ops, picked, state, ctx) {
    const c = Object.assign({ now: Date.now(), today: "", runId: "", makeId: function (p) { return p + "_" + Math.random().toString(36).slice(2, 10); } }, ctx || {});
    const init = normalizeState(state);
    let st = Object.assign({}, init);                  // shares the lists with `init`; a list is replaced (never edited) when something changes, so reference equality says which changed
    const made = {}, f = finder(st, made), pick = {};
    list(picked).forEach(function (i) { pick[i] = true; });
    const result = { ok: true, created: { goals: [], nodes: [], tasks: [], weekGoals: [], habits: [], checkpoints: [] }, changed: [], skipped: [], effects: [], counts: {}, undo: null };
    const undo = { run: c.runId, at: c.now, tasks: { created: [], before: [] }, goals: { created: [], before: [] }, nodes: { created: [], before: [] }, links: { before: [] }, weeks: { before: [] }, days: { before: [] }, habits: { created: [] } };
    const remember = function (bucket, listRef, id) {   // the record as it was before the first change this run makes to it
      if (bucket.some(function (b) { return b.id === id; })) return;
      const rec = listRef.filter(function (r) { return isObj(r) && r.id === id; })[0];
      bucket.push({ id: id, rec: snap(rec) });
    };
    const skip = function (index, reason) { result.skipped.push({ index: index, reason: reason }); };
    const ctxP = function () { return { now: c.now, makeId: c.makeId, today: c.today, nodes: st.nodes, goals: st.goals }; };

    list(ops).forEach(function (op, index) {
      if (!pick[index]) return;
      if (op.sensitive && !pick[index]) return;
      switch (op.op) {
        case "goal.create": {
          { const d = dupGoal(st, op); if (d) { made[op.ref] = { kind: "goal", id: d.id, label: d.name }; return skip(index, "You already have this goal"); } }
          const id = c.makeId("goal");
          const numeric = op.trackMode === "numeric" && op.targetValue !== undefined;
          const g = { id: id, name: op.name, description: op.description || "", category: op.category && op.category !== "other" ? op.category : "", targetDate: op.due, createdAt: c.now, updatedAt: c.now, completed: false, priority: op.priority || "medium",
            trackMode: numeric ? "numeric" : op.trackMode === "numeric" ? "milestones" : op.trackMode, hasNumericTarget: numeric, unit: op.unit || "",
            milestones: list(op.milestones).map(function (m) { return { id: c.makeId("ms"), text: m.text, done: false, due: m.due || "" }; }),
            smart: { specific: op.specific, measurable: op.measurable, achievable: op.achievable, relevant: op.relevant, timeBound: op.due, startingPoint: op.startingPoint || null, obstacles: list(op.obstacles), resources: list(op.resources), needsStart: numeric && op.startValue === undefined },
            longTerm: !!(c.today && dayNo(op.due) - dayNo(c.today) >= 365), horizon: c.today && dayNo(op.due) - dayNo(c.today) >= 365 ? "long" : "short", ai: mark(c, op) };
          if (numeric) { g.targetValue = op.targetValue; if (op.startValue !== undefined) { g.startValue = op.startValue; g.currentValue = op.startValue; } }
          if (g.trackMode === "manual") g.manualProgressPct = 0;
          st.goals = st.goals.concat([g]); made[op.ref] = { kind: "goal", id: id, label: op.name };
          result.created.goals.push(id); undo.goals.created.push(id);
          break;
        }
        case "milestone.create": {
          const goalId = op.goal ? f.goal(op.goal) : "";
          if (!goalId) return skip(index, "Its goal wasn't added");
          const g0 = st.goals.filter(function (x) { return x && x.id === goalId; })[0];
          if (!g0) return skip(index, "Its goal wasn't added");
          const same = list(g0.milestones).filter(function (m) { return m && norm(m.text) === norm(op.text); })[0];
          if (same) { made[op.ref] = { kind: "milestone", id: same.id, label: same.text }; return skip(index, "You already have this checkpoint"); }
          if (list(g0.milestones).length >= 60) return skip(index, "A goal can have up to 60 checkpoints");
          const id = c.makeId("ms");
          const m = { id: id, text: op.text, done: false, requirement: op.requirement || "", basis: op.assumed ? "assumed" : "ai" };
          if (op.due) m.due = op.due;
          if (op.priority) m.priority = op.priority;
          if (op.dependsOn) { const deps = op.dependsOn.map(function (x) { return f.milestone(x); }).filter(function (x) { return x && x !== id; }); if (deps.length) m.dependsOn = deps; }
          if (undo.goals.created.indexOf(goalId) === -1) remember(undo.goals.before, st.goals, goalId);
          st.goals = st.goals.map(function (g) { return g && g.id === goalId ? Object.assign({}, g, { updatedAt: c.now, milestones: list(g.milestones).concat([m]) }) : g; });
          made[op.ref] = { kind: "milestone", id: id, label: op.text };
          result.created.checkpoints.push(id);
          break;
        }
        case "node.create": {
          const parentId = op.parent ? f.node(op.parent) : "";
          if (op.parent && !parentId) return skip(index, "Its parent wasn't added");
          const goalId = op.goal ? f.goal(op.goal) : "";
          if (op.goal && !goalId) return skip(index, "Its goal wasn't added");
          { const d = dupNode(st, op, parentId); if (d) { made[op.ref] = { kind: "node", id: d.id, label: d.title }; return skip(index, "You already have this plan item"); } }
          const r = PL.addNode(st.nodes, { type: op.nodeType, title: op.title, criteria: op.criteria || "", successMetric: op.successMetric || "", parentId: parentId, year: op.year, quarter: op.quarter, month: op.month, due: op.due || "", weight: op.weight || 1, status: "active", measure: "tasks", smartGoalId: goalId }, ctxP());
          if (!r.ok) return skip(index, Object.keys(r.errors || {}).map(function (k) { return r.errors[k]; })[0] || "The plan wouldn't accept it");
          const rec = Object.assign({}, r.node, { smartGoalId: goalId, ai: mark(c, op) });
          if (c.src === "rules") rec.ai.sig = sigOf(rec);
          if (op.locked === true) rec.locked = true;
          if (op.priority) rec.priority = op.priority;
          if (op.assumed) rec.assumed = true;
          if (op.dependsOn) { const deps = op.dependsOn.map(function (x) { return f.node(x); }).filter(Boolean); if (deps.length) rec.dependsOn = deps; }
          if (op.checkpoints) { const cps = op.checkpoints.map(function (x) { return f.milestone(x); }).filter(Boolean); if (cps.length) { rec.measure = "checkpoint"; rec.checkpointIds = cps; } }
          st.nodes = r.nodes.map(function (n) { return n.id === rec.id ? rec : n; });
          made[op.ref] = { kind: "node", id: rec.id, label: op.title };
          result.created.nodes.push(rec.id); undo.nodes.created.push(rec.id);
          break;
        }
        case "weekgoal.create": {
          const parentId = op.parent ? (f.node(op.parent) || f.weekgoal(op.parent)) : "";
          if (op.parent && !parentId) return skip(index, "Its parent wasn't added");
          const goalId = op.goal ? f.goal(op.goal) : "";
          if (op.goal && !goalId) return skip(index, "Its goal wasn't added");
          { const d = dupWeekGoal(st, op); if (d) { made[op.ref] = { kind: "weekgoal", id: d.id, label: d.title }; return skip(index, "You already have this weekly goal"); } }
          const ws = mondayOf(op.weekStart);
          remember(undo.weeks.before, st.weeks, "wk_" + ws);
          const base = PWL.setWeek(st.weeks, ws, {}, { now: c.now });
          if (!base.ok) return skip(index, base.error || "That isn't a week");
          const wg = { id: c.makeId("wg"), title: op.title, steps: list(op.steps).map(function (s) { return { id: c.makeId("st"), text: s, done: false }; }), parentId: parentId, goalId: goalId, createdAt: c.now, updatedAt: c.now, ai: mark(c, op) };
          if (c.src === "rules") wg.ai.sig = sigOf(wg);
          if (op.criteria) wg.criteria = op.criteria;
          if (op.due) wg.due = op.due;
          if (op.priority) wg.priority = op.priority;
          if (op.locked === true) wg.locked = true;
          const week = Object.assign({}, base.week, { goals: list(base.week.goals).concat([wg]), updatedAt: c.now });
          st.weeks = base.weeks.map(function (w) { return w && w.id === week.id ? week : w; });
          made[op.ref] = { kind: "weekgoal", id: wg.id, label: op.title };
          result.created.weekGoals.push(wg.id);
          break;
        }
        case "task.create": {
          const goalId = op.goal ? f.goal(op.goal) : "";
          if (op.goal && !goalId) return skip(index, "Its goal wasn't added");
          const pref = op.parent || "", pkind = pref ? f.kindOf(pref) : "";
          if (pref && !pkind) return skip(index, "Its parent wasn't added");
          { const d = dupTask(st, op, goalId, result.created.tasks); if (d) { made[op.ref] = { kind: "task", id: d.id, label: d.text }; return skip(index, "You already have this task"); } }
          const id = c.makeId("task");
          const t = { id: id, text: op.text, priority: op.priority || "medium", time: op.time || "", category: op.category || "", goalId: goalId || null, date: op.date, completed: false, order: nextOrderFor(st.tasks, op.date), createdAt: c.now, ai: mark(c, op) };
          if (op.time) t.kind = "scheduled";
          if (op.energy) t.energy = op.energy;
          if (op.locked === true) t.locked = true;
          if (pkind === "weekgoal") t.weekGoalId = f.weekgoal(pref);
          // the task that stands for a checkpoint: finishing it reaches the checkpoint (goals-logic.js: a checkpoint with a live task is done when the task is)
          const cpId = op.checkpoint ? f.milestone(op.checkpoint) : "";
          if (cpId && goalId && st.goals.some(function (g) { return g && g.id === goalId && list(g.milestones).some(function (m) { return m && m.id === cpId && !m.taskId; }); })) {
            t.kind = "deadline"; t.milestoneId = cpId;
            if (undo.goals.created.indexOf(goalId) === -1) remember(undo.goals.before, st.goals, goalId);
            st.goals = st.goals.map(function (g) { return g && g.id === goalId ? Object.assign({}, g, { updatedAt: c.now, milestones: list(g.milestones).map(function (m) { return m && m.id === cpId ? Object.assign({}, m, { taskId: id }) : m; }) }) : g; });
          }
          st.tasks = st.tasks.concat([t]); made[op.ref] = { kind: "task", id: id, label: op.text };
          const nodeId = pkind === "node" ? f.node(pref) : "";
          if (nodeId) { remember(undo.links.before, st.links, id); const l = PL.setLink(st.links, id, nodeId, ctxP()); if (l.ok) st.links = l.links; }
          if (op.durationMin) { remember(undo.links.before, st.links, id); const e = PL.setEstimate(st.links, id, op.durationMin, ctxP()); if (e.ok) st.links = e.links; }
          result.created.tasks.push(id); undo.tasks.created.push(id);
          break;
        }
        case "task.update": {
          const id = f.task(op.id), t = st.tasks.filter(function (x) { return x && x.id === id; })[0];
          if (!t) return skip(index, "That task isn't there any more");
          if (t.locked) return skip(index, "It is locked");
          if (t.completed) return skip(index, "It is already done");
          if (undo.tasks.created.indexOf(id) === -1) remember(undo.tasks.before, st.tasks, id);
          const next = Object.assign({}, t);
          if (op.date) next.date = op.date;
          if (op.time) { next.time = op.time; if (!next.kind) next.kind = "scheduled"; }
          if (op.priority) next.priority = op.priority;
          if (op.energy) next.energy = op.energy;
          if (op.text) next.text = op.text;
          if (op.date && op.date !== t.date) next.order = nextOrderFor(st.tasks, op.date);
          next.aiTouched = c.runId;
          st.tasks = st.tasks.map(function (x) { return x.id === id ? next : x; });
          if (op.durationMin) { remember(undo.links.before, st.links, id); const e = PL.setEstimate(st.links, id, op.durationMin, ctxP()); if (e.ok) st.links = e.links; }
          result.changed.push({ kind: "task", id: id });
          break;
        }
        case "task.archive": {
          const id = f.task(op.id), t = st.tasks.filter(function (x) { return x && x.id === id; })[0];
          if (!t) return skip(index, "That task isn't there any more");
          if (t.locked) return skip(index, "It is locked");
          remember(undo.links.before, st.links, id);
          const r = PL.setArchived(st.links, id, true, ctxP());
          if (r.ok) { st.links = r.links; result.changed.push({ kind: "task", id: id, archived: true }); }
          break;
        }
        case "habit.create": {
          const goalId = op.goal ? f.goal(op.goal) : "";
          if (op.goal && !goalId) return skip(index, "Its goal wasn't added");
          result.effects.push({ kind: "habit.create", index: index, name: op.name, time: op.time || "", times: list(op.times), days: op.days || null, durationMin: op.durationMin || 0, goalId: goalId, locked: op.locked === true, ai: mark(c, op) });
          break;
        }
        case "day.top3": {
          const ids = list(op.items).map(function (r) { return f.task(r); }).filter(Boolean).filter(function (id, i, a) { return a.indexOf(id) === i; }).slice(0, 3);
          if (!ids.length) return skip(index, "None of those tasks were added");
          remember(undo.days.before, st.days, "pd_" + op.date);
          let days = st.days, bad = "";
          for (let i = 0; i < 3 && !bad; i++) {
            const t = ids[i] ? st.tasks.filter(function (x) { return x && x.id === ids[i]; })[0] : null;
            // clear the slot first so one task can move between slots without a clash
            const r = DPL.update(days, op.date, { type: "top", index: i, taskId: t ? t.id : "", text: t ? t.text : "" }, { now: c.now });
            if (!r.ok) bad = r.error; else days = r.records;
          }
          if (bad) return skip(index, bad);
          st.days = days;
          break;
        }
        case "week.top3": {
          const ids = list(op.items).map(function (r) { return f.task(r); }).filter(Boolean).filter(function (id, i, a) { return a.indexOf(id) === i; }).slice(0, 3);
          if (!ids.length) return skip(index, "None of those tasks were added");
          const ws = mondayOf(op.weekStart);
          remember(undo.weeks.before, st.weeks, "wk_" + ws);
          (undo.weeks.topIds = undo.weeks.topIds || []).push("wk_" + ws);
          const top = ids.map(function (id) { const t = st.tasks.filter(function (x) { return x && x.id === id; })[0]; return { taskId: id, text: t ? t.text : "" }; });
          const r = PWL.setWeek(st.weeks, ws, { top: top }, { now: c.now });
          if (!r.ok) return skip(index, r.error || "That isn't a week");
          st.weeks = r.weeks;
          break;
        }
        case "node.update": {
          const n = PL.live(st.nodes).filter(function (x) { return x.id === f.node(op.id); })[0];
          if (!n) return skip(index, "That plan item isn't there any more");
          if (n.locked) return skip(index, "It is locked");
          remember(undo.nodes.before, st.nodes, n.id);
          const patch = {}; if (op.due) patch.due = op.due; if (op.status) patch.status = op.status; if (op.title) patch.title = op.title;
          const r = PL.editNode(st.nodes, n.id, patch, ctxP());
          if (!r.ok) return skip(index, Object.keys(r.errors || {}).map(function (k) { return r.errors[k]; })[0] || "The plan wouldn't accept it");
          st.nodes = r.nodes.map(function (x) { return x.id === n.id ? Object.assign({}, x, { aiTouched: c.runId }) : x; });
          result.changed.push({ kind: "node", id: n.id });
          break;
        }
        case "node.retarget": {
          const n = PL.live(st.nodes).filter(function (x) { return x.id === f.node(op.id); })[0];
          if (!n) return skip(index, "That plan item isn't there any more");
          if (n.locked) return skip(index, "It is locked");
          remember(undo.nodes.before, st.nodes, n.id);
          const patch = {}; if (op.due) patch.due = op.due; if (op.title) patch.title = op.title; if (op.successMetric) patch.successMetric = op.successMetric;
          const r = PL.editNode(st.nodes, n.id, patch, ctxP());
          if (!r.ok) return skip(index, Object.keys(r.errors || {}).map(function (k) { return r.errors[k]; })[0] || "The plan wouldn't accept it");
          st.nodes = r.nodes.map(function (x) { return x.id === n.id ? Object.assign({}, x, { aiTouched: c.runId }, x.ai && x.ai.sig !== undefined ? { ai: Object.assign({}, x.ai, { sig: sigOf(x) }) } : {}) : x; });
          result.changed.push({ kind: "node", id: n.id });
          break;
        }
        case "weekgoal.update": {
          const g = weekGoalById(st, f.weekgoal(op.id));
          if (!g) return skip(index, "That weekly goal isn't there any more");
          if (g.locked) return skip(index, "It is locked");
          const ws = weekOfGoal(st, g.id);
          if (!ws) return skip(index, "That week isn't there any more");
          remember(undo.weeks.before, st.weeks, "wk_" + ws);
          const patch = {}; if (op.title) patch.title = op.title; if (op.steps) patch.steps = op.steps;
          const r = editWeekGoal(st.weeks, ws, g.id, patch, { now: c.now, makeId: c.makeId });
          if (!r.ok) return skip(index, r.error || "That couldn't be changed");
          st.weeks = r.weeks;
          if (g.ai && g.ai.sig !== undefined) st.weeks = st.weeks.map(function (w) { return w && Array.isArray(w.goals) ? Object.assign({}, w, { goals: w.goals.map(function (x) { return x && x.id === g.id ? Object.assign({}, x, { ai: Object.assign({}, x.ai, { sig: sigOf(x) }) }) : x; }) }) : w; });
          result.changed.push({ kind: "weekgoal", id: g.id });
          break;
        }
        case "goal.update": {
          const g = st.goals.filter(function (x) { return x && x.id === f.goal(op.id); })[0];
          if (!g) return skip(index, "That goal isn't there any more");
          remember(undo.goals.before, st.goals, g.id);
          const next = Object.assign({}, g, { updatedAt: c.now, aiTouched: c.runId });
          if (op.due) next.targetDate = op.due;
          if (op.name) next.name = op.name;
          st.goals = st.goals.map(function (x) { return x.id === g.id ? next : x; });
          result.changed.push({ kind: "goal", id: g.id });
          break;
        }
        default: break;
      }
    });
    // A breakdown's whole-duration roadmap is kept on the goal it was made for (the map; later periods become plan items as they come near).
    const att = c.attach;
    if (att && att.goalId && list(att.roadmap).length && (result.created.nodes.length || result.created.tasks.length || result.created.weekGoals.length || result.effects.length || result.changed.length)) {
      const g = st.goals.filter(function (x) { return x && x.id === att.goalId; })[0];
      if (g) {
        remember(undo.goals.before, st.goals, g.id);
        st.goals = st.goals.map(function (x) { return x.id === g.id ? Object.assign({}, x, { roadmap: list(att.roadmap).slice(0, 24), roadmapAt: c.now, updatedAt: c.now }) : x; });
      }
    }
    result.state = st;
    result.touched = {}; Object.keys(init).forEach(function (k) { result.touched[k] = st[k] !== init[k]; });
    result.undo = undo;
    result.counts = { checkpoints: result.created.checkpoints.length, goals: result.created.goals.length, nodes: result.created.nodes.length, tasks: result.created.tasks.length, weekGoals: result.created.weekGoals.length, habits: result.effects.filter(function (e) { return e.kind === "habit.create"; }).length, changed: result.changed.length, skipped: result.skipped.length };
    return result;
  }

  /* ---------------- taking it back ---------------- */

  // Puts back what a run changed. Tasks you have finished since are kept (and counted in `kept`), never deleted.
  // -> { state, kept: [{ id, why }], removed: n }
  function undo(state, rec, ctx) {
    const c = Object.assign({ now: Date.now() }, ctx || {}), st = normalizeState(state), kept = [];
    let removed = 0;
    if (!isObj(rec)) return { state: st, kept: kept, removed: 0, touched: {} };
    // A record put back gets a fresh time stamp: the other device may hold the newer, changed copy, and the newer stamp must win there too.
    const restore = function (listRef, before, tombstoneMissing, stampBack) {
      let out = listRef.slice();
      before.forEach(function (b) {
        const has = out.some(function (r) { return isObj(r) && r.id === b.id; });
        const back = b.rec && stampBack ? Object.assign({}, b.rec, { updatedAt: c.now }) : b.rec;
        if (b.rec) out = has ? out.map(function (r) { return isObj(r) && r.id === b.id ? back : r; }) : out.concat([back]);
        else if (has && tombstoneMissing) out = out.map(function (r) { return isObj(r) && r.id === b.id ? PL.tombstone(r, c.now) : r; });
      });
      return out;
    };
    // what was created
    const createdTasks = list(rec.tasks && rec.tasks.created);
    st.tasks = st.tasks.filter(function (t) {
      if (!isObj(t) || createdTasks.indexOf(t.id) === -1) return true;
      if (t.completed) { kept.push({ id: t.id, why: "you finished it" }); return true; }
      removed++; return false;
    });
    st.tasks = restore(st.tasks, list(rec.tasks && rec.tasks.before), false);
    const createdGoals = list(rec.goals && rec.goals.created);
    st.goals = st.goals.filter(function (g) { if (isObj(g) && createdGoals.indexOf(g.id) !== -1) { removed++; return false; } return true; });
    st.goals = restore(st.goals, list(rec.goals && rec.goals.before), false, true);
    const createdNodes = list(rec.nodes && rec.nodes.created);
    st.nodes = st.nodes.map(function (n) { if (isObj(n) && createdNodes.indexOf(n.id) !== -1 && !n.deletedAt) { removed++; return PL.tombstone(n, c.now); } return n; });
    st.nodes = restore(st.nodes, list(rec.nodes && rec.nodes.before), true, true);
    st.links = restore(st.links, list(rec.links && rec.links.before), true, true);
    // links made for tasks that were removed
    st.links = st.links.map(function (l) { return isObj(l) && createdTasks.indexOf(l.id) !== -1 && !l.deletedAt && !st.tasks.some(function (t) { return t && t.id === l.id; }) ? PL.tombstone(l, c.now) : l; });
    // The day's and the week's records can hold things that are yours (notes, a reflection, a review), so only what the run put there is taken back:
    // the top three, and the weekly goals it made. A record the run created and that holds nothing else is removed (as a marker, so the other device drops it too).
    const emptyTop = [{ taskId: "", text: "" }, { taskId: "", text: "" }, { taskId: "", text: "" }];
    list(rec.days && rec.days.before).forEach(function (b) {
      st.days = st.days.map(function (d) {
        if (!isObj(d) || d.id !== b.id) return d;
        const next = Object.assign({}, d, { top: b.rec ? b.rec.top : emptyTop, updatedAt: c.now });
        return !b.rec && !String(d.notes || "").trim() && !String(d.reflection || "").trim() ? PL.tombstone(next, c.now) : next;
      });
    });
    const topIds = list(rec.weeks && rec.weeks.topIds);
    list(rec.weeks && rec.weeks.before).forEach(function (b) {
      st.weeks = st.weeks.map(function (w) {
        if (!isObj(w) || w.id !== b.id) return w;
        const goalsLeft = list(w.goals).filter(function (g) { return !(g && g.ai && g.ai.run === rec.run); });
        const next = Object.assign({}, w, { goals: goalsLeft, updatedAt: c.now });
        if (topIds.indexOf(w.id) !== -1) next.top = b.rec ? b.rec.top : [];
        const mine = ["wins", "lessons", "nextFocus", "unfinished", "onPriorities"].some(function (k) { return String(w[k] || "").trim(); }) || w.reviewedAt || goalsLeft.length || (list(next.top).length && !(topIds.indexOf(w.id) !== -1));
        return !b.rec && !mine ? PL.tombstone(next, c.now) : next;
      });
    });
    const touched = {
      goals: list(rec.goals && rec.goals.created).length > 0 || list(rec.goals && rec.goals.before).length > 0,
      tasks: createdTasks.length > 0 || list(rec.tasks && rec.tasks.before).length > 0,
      nodes: createdNodes.length > 0 || list(rec.nodes && rec.nodes.before).length > 0,
      links: list(rec.links && rec.links.before).length > 0 || createdTasks.length > 0,
      weeks: list(rec.weeks && rec.weeks.before).length > 0,
      days: list(rec.days && rec.days.before).length > 0
    };
    return { state: st, kept: kept, removed: removed, touched: touched };
  }

  /* ---------------- this week's goals (yours and the AI's), kept in the week's own record ---------------- */

  function weekGoalsOf(weeks, weekStart) {
    const ws = mondayOf(weekStart), w = list(weeks).filter(function (x) { return isObj(x) && !x.deletedAt && x.weekStart === ws; })[0];
    return w ? list(w.goals).filter(function (g) { return isObj(g) && g.id && g.title; }) : [];
  }
  function writeWeekGoals(weeks, weekStart, fn, ctx) {
    const c = Object.assign({ now: Date.now() }, ctx || {}), ws = mondayOf(weekStart);
    const base = PWL.setWeek(list(weeks), ws, {}, { now: c.now });
    if (!base.ok) return { ok: false, weeks: weeks, error: base.error };
    const week = Object.assign({}, base.week, { goals: fn(list(base.week.goals)), updatedAt: c.now });
    return { ok: true, weeks: base.weeks.map(function (w) { return w && w.id === week.id ? week : w; }), week: week };
  }
  // A goal you write yourself for the week. It needs no parent: one with a SMART goal (ctx.goalId) or a plan item (ctx.parentId) shows as
  // SMART-linked, and one with neither is independent.
  function addWeekGoal(weeks, weekStart, title, ctx) {
    const c = Object.assign({ now: Date.now(), makeId: function (p) { return p + "_" + Math.random().toString(36).slice(2, 10); } }, ctx || {}), t = String(title || "").replace(/\s+/g, " ").trim().slice(0, 140);
    if (!t) return { ok: false, weeks: weeks, error: "Write the goal first." };
    if (weekGoalsOf(weeks, weekStart).some(function (g) { return norm(g.title) === norm(t); })) return { ok: false, weeks: weeks, error: "You already have that goal this week." };
    const goalId = typeof c.goalId === "string" ? c.goalId : "", parentId = typeof c.parentId === "string" ? c.parentId : "";
    const steps = list(c.steps).map(function (x) { return String(x || "").replace(/\s+/g, " ").trim().slice(0, 140); }).filter(Boolean).slice(0, 12).map(function (x) { return { id: c.makeId("st"), text: x, done: false }; });
    return writeWeekGoals(weeks, weekStart, function (gs) { return gs.concat([{ id: c.makeId("wg"), title: t, steps: steps, done: false, parentId: parentId, goalId: goalId, createdAt: c.now, updatedAt: c.now }]); }, c);
  }
  // Changes one weekly goal. patch: { title, goalId, parentId, steps: [texts], addStep: "text", removeStep: stepId }. Only what is named changes.
  function editWeekGoal(weeks, weekStart, id, patch, ctx) {
    const c = Object.assign({ now: Date.now(), makeId: function (p) { return p + "_" + Math.random().toString(36).slice(2, 10); } }, ctx || {}), p = patch || {};
    const cur = weekGoalsOf(weeks, weekStart).filter(function (g) { return g.id === id; })[0];
    if (!cur) return { ok: false, weeks: weeks, error: "That goal isn't there any more." };
    let title = cur.title;
    if (p.title !== undefined) {
      title = String(p.title || "").replace(/\s+/g, " ").trim().slice(0, 140);
      if (!title) return { ok: false, weeks: weeks, error: "Write the goal first." };
      if (weekGoalsOf(weeks, weekStart).some(function (g) { return g.id !== id && norm(g.title) === norm(title); })) return { ok: false, weeks: weeks, error: "You already have that goal this week." };
    }
    let step = null;
    if (p.addStep !== undefined) {
      const text = String(p.addStep || "").replace(/\s+/g, " ").trim().slice(0, 140);
      if (!text) return { ok: false, weeks: weeks, error: "Write the step first." };
      if (list(cur.steps).length >= 12) return { ok: false, weeks: weeks, error: "A goal holds twelve steps." };
      step = { id: c.makeId("st"), text: text, done: false };
    }
    return writeWeekGoals(weeks, weekStart, function (gs) {
      return gs.map(function (g) {
        if (g.id !== id) return g;
        const next = Object.assign({}, g, { title: title, updatedAt: c.now });
        if (p.goalId !== undefined) next.goalId = typeof p.goalId === "string" ? p.goalId : "";
        if (p.parentId !== undefined) next.parentId = typeof p.parentId === "string" ? p.parentId : "";
        if (p.locked !== undefined) { if (p.locked === true) next.locked = true; else delete next.locked; }
        if (Array.isArray(p.steps)) {      // the whole list of step texts: a step whose words are unchanged keeps its tick
          const keep = {}; list(g.steps).forEach(function (x) { keep[norm(x.text)] = x; });
          next.steps = p.steps.map(function (x) { return String(x || "").replace(/\s+/g, " ").trim().slice(0, 140); }).filter(Boolean).slice(0, 12).map(function (x) { return keep[norm(x)] || { id: c.makeId("st"), text: x, done: false }; });
        }
        if (step) next.steps = list(g.steps).concat([step]);
        if (p.removeStep) next.steps = list(g.steps).filter(function (x) { return x.id !== p.removeStep; });
        return next;
      });
    }, c);
  }
  function setWeekGoalDone(weeks, weekStart, id, done, ctx) {
    const c = Object.assign({ now: Date.now() }, ctx || {});
    return writeWeekGoals(weeks, weekStart, function (gs) { return gs.map(function (g) { return g.id === id ? Object.assign({}, g, { done: !!done, updatedAt: c.now }) : g; }); }, c);
  }
  function setWeekStepDone(weeks, weekStart, id, stepId, done, ctx) {
    const c = Object.assign({ now: Date.now() }, ctx || {});
    return writeWeekGoals(weeks, weekStart, function (gs) { return gs.map(function (g) { return g.id === id ? Object.assign({}, g, { steps: list(g.steps).map(function (s) { return s.id === stepId ? Object.assign({}, s, { done: !!done }) : s; }), updatedAt: c.now }) : g; }); }, c);
  }
  function removeWeekGoal(weeks, weekStart, id, ctx) {
    const c = Object.assign({ now: Date.now() }, ctx || {});
    return writeWeekGoals(weeks, weekStart, function (gs) { return gs.filter(function (g) { return g.id !== id; }); }, c);
  }

  return { sigOf: sigOf, preview: preview, apply: apply, undo: undo, normalizeState: normalizeState, norm: norm, takenOn: takenOn, weekGoalsOf: weekGoalsOf, addWeekGoal: addWeekGoal, editWeekGoal: editWeekGoal, setWeekGoalDone: setWeekGoalDone, setWeekStepDone: setWeekStepDone, removeWeekGoal: removeWeekGoal };
});
