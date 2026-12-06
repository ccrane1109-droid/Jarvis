/* ==========================================================================
   JARVIS — SMART goals: the dashboard of one goal (the screen; the rules are in smart-progress-logic.js, smart-roadmap-logic.js and smart-adapt-logic.js).

   Opened from a goal's card (Open dashboard). It replaces the list on the Goals page until you go back, and shows everything about the goal in cards that
   fold away: how it is going and why, the numbers it tracks, the countdown, what to do next, what is ready to be planned, suggested adjustments, the
   statement and the SMART answers, the roadmap (checkpoints in the order they have to happen, then the plan level by level), progress history, notes and
   obstacles, and reviews.

   Nothing here changes an approved plan by itself. A plan is made, and adjusted, only from a review screen or a suggestion you approve.

     JarvisSmartDash.open(goalId)    show the dashboard      JarvisSmartDash.html(goal)    what the Goals page draws while it is open
   ========================================================================== */

(function () {
  "use strict";

  const GL = window.JarvisGoalsLogic, SP = window.JarvisSmartProgress, SR = window.JarvisSmartRoadmap;
  if (!GL || !SP || !SR) return;

  const open = {};         // folded cards and tree levels: key -> true when open (kept while the page is open)
  const DEFAULT_OPEN = { status: true, numbers: true, next: true, sugg: true, roadmap: true };

  function core() { return window.JarvisCore; }
  function esc(s) { return core().escapeHtml(s); }
  function A() { return window.JarvisPlanApp || null; }
  function H() { return window.JarvisHabits && window.JarvisHabits.getGoals ? window.JarvisHabits : null; }
  function G() { return window.JarvisGoals || null; }
  function today() { return core().todayISODate(); }
  function goals() { const h = H(); return h ? h.getGoals() : []; }
  function tasks() { const h = H(); return h && h.getTasks ? h.getTasks() : []; }
  function store() { const S = window.JarvisPlanStore; if (S && S.init) S.init(); return S || null; }
  function fd(d) { return GL.isDate(d) ? new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : ""; }
  function fs(d) { return GL.isDate(d) ? new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : ""; }
  function nf(n) { return Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 }); }
  function isOpen(k) { return open[k] === undefined ? !!DEFAULT_OPEN[k] : open[k]; }
  function stateOf() { const S = store(); return S ? { nodes: S.all("nodes"), weeks: S.all("weeks"), tasks: tasks() } : { nodes: [], weeks: [], tasks: [] }; }
  function goalById(id) { return goals().filter(function (g) { return g && g.id === id; })[0] || null; }
  function bar(pct, label) { const a = A(); return a && a.bar ? a.bar(pct, label, "") : ""; }
  function val(m) { return m.kind === "money" ? (m.unit || "$") + nf(m.current) : m.kind === "percent" ? nf(m.current) + "%" : nf(m.current) + (m.unit && m.kind !== "recurring" ? " " + m.unit : ""); }
  function tgt(m) { return m.kind === "money" ? (m.unit || "$") + nf(m.target) : m.kind === "percent" ? nf(m.target) + "%" : nf(m.target) + (m.unit && m.kind !== "recurring" ? " " + m.unit : ""); }

  // A folding card. Its open state is remembered across redraws by key.
  function card(key, title, body, o) {
    o = o || {};
    return '<details class="sd-card" data-sd-key="' + esc(key) + '"' + (isOpen(key) ? " open" : "") + '><summary class="sd-sum"><h3 class="sd-h">' + esc(title) + '</h3>' + (o.meta ? '<span class="sd-meta">' + o.meta + '</span>' : "") + '</summary><div class="sd-body">' + body + '</div></details>';
  }
  const PRI = { high: "High priority", medium: "Medium priority", low: "Low priority" };
  function chip(t, cls) { return '<span class="sd-chip' + (cls ? " " + cls : "") + '">' + esc(t) + '</span>'; }

  /* ---------------- the cards ---------------- */

  function statusCard(g, tl, st, p) {
    const state = st.state, cls = { ontrack: "is-ok", ahead: "is-ok", behind: "is-bad", review: "is-warn", done: "is-ok", notstarted: "" }[state] || "";
    return '<div class="sd-status ' + cls + '" role="status"><span class="sd-state">' + esc(st.label) + '</span><ul class="sd-why">' + st.reasons.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join("") + '</ul></div>' +
      '<div class="sd-big"><div class="sd-pct" aria-label="' + p.pct + ' percent done">' + p.pct + '<small>%</small></div><div class="sd-left"><strong>' + esc(tl.text) + '</strong><span>' + (GL.isDate(g.targetDate) ? "Target " + esc(fd(g.targetDate)) : "No target date") + '</span>' +
      (st.expected !== null && st.expected !== undefined ? '<span>' + st.expected + '% expected by now</span>' : "") + '</div></div>' + bar(p.pct, g.name + " progress");
  }
  // The tasks assigned to a goal, as the "tasks" metric counts them: a short list and a way to assign one more without leaving the dashboard.
  // The plan the goal's number is read from: what sits under its quarterly, monthly and weekly goals counts too.
  function planCtx() { const S = store(); return S ? { nodes: S.all("nodes"), links: S.all("links"), weeks: S.all("weeks") } : {}; }
  function assignHtml(g) {
    const GS = window.JarvisGoalSources; if (!GS) return "";
    const ctx = planCtx(), t = GS.tracked(g, tasks(), ctx), pts = GS.points(g, tasks(), ctx);
    const open = t.tasks.filter(function (x) { return !x.completed; }).sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
    const wgs = t.weekGoals.filter(function (x) { return !x.done; });
    const items = open.map(function (x) { return { text: x.text, meta: fs(x.date) + " · " + GS.taskPoints(x) + (GS.taskPoints(x) === 1 ? " point" : " points") }; })
      .concat(wgs.map(function (x) { return { text: x.title, meta: "Weekly goal · " + GS.taskPoints(x) + (GS.taskPoints(x) === 1 ? " point" : " points") }; }));
    const plural = function (n, one, many) { return n + " " + (n === 1 ? one : many); };
    return '<div class="sd-assign"><p class="sd-dim">' + plural(pts.count, "piece of work", "pieces of work") + " · " + pts.earned + " of " + pts.total + " points done." + "</p>" +
      '<p class="sd-dim">Counted: the tasks you assign here, and the work under this goal\u2019s quarterly, monthly and weekly goals (a weekly goal with no tasks counts as one piece).</p>' +
      (items.length ? '<ul class="sd-assigned">' + items.slice(0, 6).map(function (x) { return '<li><span class="sd-tt">' + esc(x.text) + '</span><span class="sd-m">' + esc(x.meta) + '</span></li>'; }).join("") + (items.length > 6 ? '<li class="sd-dim">and ' + (items.length - 6) + ' more</li>' : "") + '</ul>' : "") +
      '<div class="sd-add sd-add-task"><label class="visually-hidden" for="sdTaskText">A task that counts toward this goal</label><input id="sdTaskText" type="text" maxlength="140" placeholder="A task that counts toward this goal" data-sd-in="assign" autocomplete="off">' +
      '<label class="visually-hidden" for="sdTaskPts">How much it counts</label><select id="sdTaskPts" aria-label="How much it counts">' + GS.POINT_CHOICES.map(function (c) { return '<option value="' + c[0] + '"' + (c[0] === 2 ? " selected" : "") + '>' + esc(c[1]) + '</option>'; }).join("") + '</select>' +
      '<label class="visually-hidden" for="sdTaskDate">Day</label><input id="sdTaskDate" type="date" value="' + esc(today()) + '"><button type="button" class="btn btn-secondary" data-sd="task-assign">Assign</button></div></div>';
  }
  function numbersCard(g, p) {
    const ms = p.metrics || [], cps = p.total, GS = window.JarvisGoalSources;
    let h = "";
    if (ms.length) h += '<ul class="sd-metrics">' + ms.map(function (m) {
      const full = GL.metrics(g).filter(function (x) { return x.id === m.id; })[0] || m, hist = (full.history || []).slice(-3).map(function (x) { return fs(x.date) + ": " + nf(x.value); }).join(" · "), note = GS ? GS.describe(full) : "";
      const tasksSrc = m.source && m.source.type === "tasks";
      return '<li class="sd-metric"><div class="sd-mtop"><strong>' + esc(m.name) + '</strong><span>' + (m.waiting ? "Waiting" : m.needsStart ? "No starting number yet" : m.pct + "%") + '</span></div>' +
        (m.needsStart || m.waiting ? "" : bar(m.pct, m.name + " progress")) +
        '<div class="sd-mnums">' + (m.waiting ? (tasksSrc ? "Assign a task below to start" : "Waiting for the book's total pages, or give a target") : m.needsStart ? "Target " + esc(tgt(m)) : "Now " + esc(val(m)) + " · target " + esc(tgt(m))) + (full.habitId ? " · counts a habit" : "") + '</div>' +
        (note ? '<div class="sd-mnote">' + esc(note) + '</div>' : "") +
        (hist ? '<div class="sd-mhist">' + esc(hist) + '</div>' : "") +
        (tasksSrc ? assignHtml(g) : "") +
        (m.source && !m.needsStart ? "" : '<div class="sd-mset"><label class="visually-hidden" for="sdm_' + esc(m.id) + '">' + esc(m.needsStart ? "Where you are now on " + m.name : "New number for " + m.name) + '</label><input id="sdm_' + esc(m.id) + '" type="text" inputmode="decimal" data-sd-metric="' + esc(m.id) + '" placeholder="' + (m.needsStart ? "Where I am now" : "New number") + '" autocomplete="off">' +
        '<button type="button" class="btn btn-secondary" data-sd="' + (m.needsStart ? "metric-start" : "metric-save") + '" data-id="' + esc(m.id) + '">' + (m.needsStart ? "Set start" : "Update") + '</button></div>') + '</li>';
    }).join("") + '</ul>';
    else h += '<p class="sd-dim">No numbers are tracked. Progress comes from the checkpoints.</p>';
    h += '<p class="sd-dim">' + (cps ? p.done + " of " + cps + (cps === 1 ? " checkpoint" : " checkpoints") + " reached. " : "") + 'Progress counts these numbers and the checkpoints; finished tasks count only through the checkpoint they belong to' + (ms.some(function (m) { return m.source && m.source.type === "tasks"; }) ? ", or as points where you chose to track by tasks" : "") + '.</p>' +
      '<button type="button" class="btn btn-secondary" data-sd="edit-step" data-step="measurable">Add or change metrics</button>';
    return h;
  }
  function nextCard(g, tl, acts, offers) {
    let h = acts.length ? '<ul class="sd-next">' + acts.map(function (a) { return '<li><strong>' + esc(a.text) + '</strong><span>' + esc(a.why) + '</span>' + (a.checkpointId ? '<button type="button" class="btn btn-secondary" data-sd="tick-cp" data-id="' + esc(a.checkpointId) + '">Mark done</button>' : "") + '</li>'; }).join("") + '</ul>' : '<p class="sd-dim">Nothing is waiting on you right now.</p>';
    if (offers.length) h += '<div class="sd-offers"><h4 class="sd-h4">Ready to be planned</h4><ul>' + offers.map(function (o) { return '<li>' + esc(o.text) + '</li>'; }).join("") + '</ul><button type="button" class="btn btn-primary" data-sd="plan">Plan what is coming</button><p class="sd-dim">You review everything before it is made.</p></div>';
    return h;
  }
  function frameworkCard(g) {
    const f = g.framework;
    if (!f) return '<p class="sd-dim">This goal was made before the SMART steps. Open the steps to describe it in full.</p><button type="button" class="btn btn-secondary" data-sd="edit-step" data-step="basics">Describe it as a SMART goal</button>';
    const row = function (k, v) { return v ? '<div class="sp-fact"><dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd></div>' : ""; };
    const list = function (a) { return Array.isArray(a) && a.length ? a.join("; ") : ""; };
    const sp = f.specific || {}, ms = f.measurable || {}, ac = f.achievable || {}, rl = f.relevant || {}, b = f.basics || {};
    return (f.statement ? '<p class="sd-statement">' + esc(f.statement) + '</p>' : "") +
      '<dl class="sp-facts sd-facts">' + row("Specific", [sp.what, sp.success].filter(Boolean).join(" ")) + row("Main outcomes", list(sp.outcomes)) + row("Measurable", ms.how) + row("Starting point", ms.startingPoint || b.situation) +
      row("Resources", list(ac.resources)) + row("Skills to develop", list(ac.skills)) + row("Obstacles", list(ac.obstacles)) + row("Realistic because", ac.realistic) +
      row("Why it matters", rl.why) + row("Long-term vision", rl.alignment) + row("Impact", rl.impact) + row("Time-bound", (GL.isDate(g.targetDate) ? "By " + fd(g.targetDate) : "") + (b.startDate ? ", from " + fd(b.startDate) : "")) + row("Reviewed", ({ weekly: "Every week", monthly: "Every month", quarterly: "Every quarter" })[(f.timebound || {}).reviewEvery] || "") + '</dl>' +
      '<button type="button" class="btn btn-secondary" data-sd="edit-step" data-step="basics">Edit the SMART goal</button>';
  }
  function timelineBar(g, cps, today0) {
    const start = GL.startOf(g), end = g.targetDate;
    if (!GL.isDate(start) || !GL.isDate(end) || end <= start) return "";
    const total = GL.diffDays(start, end), pos = function (d) { return Math.max(0, Math.min(100, Math.round(100 * GL.diffDays(start, d) / total))); };
    return '<div class="sd-tl" aria-hidden="true"><span class="sd-tl-now" style="left:' + pos(today0) + '%"></span>' + cps.filter(function (c) { return c.due; }).map(function (c) { return '<span class="sd-tl-dot' + (c.done ? " is-done" : c.overdue ? " is-late" : "") + '" style="left:' + pos(c.due) + '%" title="' + esc(c.text + " · " + fs(c.due)) + '"></span>'; }).join("") + '</div>' +
      '<div class="sd-tl-ends" aria-hidden="true"><span>' + esc(fs(start)) + '</span><span>Today</span><span>' + esc(fs(end)) + '</span></div>';
  }
  function cpRow(c) {
    const state = c.done ? "Done" : c.overdue ? "Overdue" : c.blockedBy.length ? "Waiting" : "Ready";
    return '<li class="sd-cp' + (c.done ? " is-done" : "") + (c.overdue ? " is-late" : "") + '"><button type="button" class="cal-tick' + (c.done ? " done" : "") + '" data-sd="tick-cp" data-id="' + esc(c.id) + '" aria-pressed="' + c.done + '" aria-label="' + (c.done ? "Not done: " : "Mark done: ") + esc(c.text) + '">' + (c.done ? "&#10003;" : "") + '</button>' +
      '<div class="sd-cp-main"><span class="sd-cp-t">' + esc(c.text) + '</span><span class="sd-cp-m">' + (c.due ? esc(fs(c.due)) : "No date") + ' · ' + state + (c.priority ? " · " + esc(PRI[c.priority] || "") : "") + '</span>' +
      (c.requirement ? '<span class="sd-cp-r">Done when: ' + esc(c.requirement) + '</span>' : '<span class="sd-cp-r sd-dim">No completion requirement yet</span>') +
      (c.blockedBy.length ? '<span class="sd-cp-r">Comes after: ' + c.blockedBy.map(function (b) { return esc(b.text); }).join(", ") + '</span>' : "") + (c.basis === "assumed" ? '<span class="sd-cp-r">' + chip("Assumed", "is-warn") + '</span>' : c.basis === "ai" ? '<span class="sd-cp-r">' + chip("Proposed by AI") + '</span>' : "") + '</div></li>';
  }
  function roadmapCard(g, sp, today0) {
    const all = sp.all;
    if (!all.length) return '<p class="sd-dim">No checkpoints yet. They are what has to happen first, in order, with dates. JARVIS will not make them up.</p><button type="button" class="btn btn-primary" data-sd="edit-step" data-step="timebound">Add checkpoints</button>' + (window.JarvisAIUI && window.JarvisAIUI.available && window.JarvisAIUI.available() ? ' <button type="button" class="btn btn-secondary" data-sd="plan-ai">Ask JARVIS AI to propose them</button>' : "");
    const byYear = {}; all.forEach(function (c) { const y = c.due ? c.due.slice(0, 4) : "No date"; (byYear[y] = byYear[y] || []).push(c); });
    return timelineBar(g, all, today0) + Object.keys(byYear).sort().map(function (y) {
      const items = byYear[y], done = items.filter(function (c) { return c.done; }).length, k = "year-" + y;
      return '<details class="sd-lvl" data-sd-key="' + k + '"' + (isOpen(k) || y === today0.slice(0, 4) || open[k] === undefined && items.some(function (c) { return !c.done; }) && Object.keys(byYear).length <= 2 ? " open" : "") + '><summary><strong>' + esc(y) + '</strong> <span class="sd-dim">' + done + ' of ' + items.length + ' reached</span></summary><ul class="sd-cps">' + items.map(cpRow).join("") + '</ul></details>';
    }).join("") + '<button type="button" class="btn btn-secondary" data-sd="edit-step" data-step="timebound">Add or change checkpoints</button>';
  }

  // The plan under the goal, one level folded inside the next: year, quarter, month, week, tasks.
  function nodeProgress(id) { const a = A(); try { const p = a && a.model ? a.model().progress(id) : null; return p && typeof p.pct === "number" ? Math.min(100, p.pct) : null; } catch (e) { return null; } }
  function pctChip(p) { return p === null ? '<span class="gd-tn-p is-none">no progress yet</span>' : '<span class="gd-tn-p">' + p + '%</span>'; }
  function tools(kind, x, week) {
    const id = esc(x.id), w = week ? ' data-week="' + esc(week) + '"' : "", name = esc(x.title || x.text || "");
    return '<span class="gd-tn-tools">' + (kind === "task" ? "" : '<button type="button" class="gd-link" data-gd="' + kind + '-edit" data-id="' + id + '"' + w + ' aria-label="Edit: ' + name + '">Edit</button>') +
      '<button type="button" class="gd-link" data-gd="' + kind + '-lock" data-id="' + id + '"' + w + ' aria-pressed="' + !!x.locked + '" aria-label="' + (x.locked ? "Unlock: " : "Lock: ") + name + '">' + (x.locked ? "Unlock" : "Lock") + '</button>' +
      '<button type="button" class="gd-link" data-gd="' + kind + '-del" data-id="' + id + '"' + w + ' aria-label="Remove: ' + name + '">Remove</button></span>';
  }
  function meta(x) {
    return (x.due ? '<span class="sd-m">by ' + esc(fs(x.due)) + '</span>' : "") + (x.priority ? '<span class="sd-m">' + esc(PRI[x.priority] || "") + '</span>' : "") + (x.locked ? '<span class="gd-lock">Locked</span>' : "") + (x.assumed ? chip("Assumed", "is-warn") : "") + (x.ai && x.ai.src === "rules" ? '<span class="gd-made">planner</span>' : x.ai ? '<span class="gd-made">AI</span>' : "");
  }
  function after(x, byId) {
    const d = (x.dependsOn || []).map(function (id) { return byId[id] ? byId[id].title : ""; }).filter(Boolean);
    return d.length ? '<span class="sd-m">after ' + esc(d.join(", ")) + '</span>' : "";
  }
  function nodeLine(label, n, byId, extra) { const pct = nodeProgress(n.id); return '<div class="sd-line"><span class="sd-lvl-k">' + esc(label) + '</span><span class="sd-lvl-t">' + esc(n.title) + '</span>' + pctChip(pct) + meta(n) + after(n, byId) + tools("node", n) + '</div>' + (n.criteria ? '<div class="sd-crit">Done when: ' + esc(n.criteria) + '</div>' : "") + (extra || ""); }
  function planCard(g, st, today0) {
    const t = SR.tree(g, st, today0), byId = {};
    st.nodes.forEach(function (n) { if (n && !n.deletedAt) byId[n.id] = n; });
    if (!t.years.length && !t.loose.length) return '<p class="sd-dim">No plan under this goal yet. The first plan is made from your checkpoints, and you review it before anything exists.</p>';
    const wk = function (w) {
      const g2 = w.goal;
      return '<li class="sd-wk"><div class="sd-line"><span class="sd-lvl-k">Week of ' + esc(fs(g2.weekStart)) + '</span><span class="sd-lvl-t">' + esc(g2.title) + '</span>' + pctChip(typeof g2.done === "boolean" ? (window.JarvisPlannerLogic ? window.JarvisPlannerLogic.weekGoalPct(g2) : null) : null) + meta(g2) + tools("week", g2, g2.weekStart) + '</div>' +
        (g2.criteria ? '<div class="sd-crit">Done when: ' + esc(g2.criteria) + '</div>' : "") +
        (w.tasks.length ? '<ul class="sd-tasks">' + w.tasks.map(function (tk) { return '<li class="' + (tk.completed ? "is-done" : "") + '"><button type="button" class="cal-tick' + (tk.completed ? " done" : "") + '" data-gd="task-tick" data-task="' + esc(tk.id) + '" aria-pressed="' + !!tk.completed + '" aria-label="' + (tk.completed ? "Done: " : "Mark done: ") + esc(tk.text) + '">' + (tk.completed ? "&#10003;" : "") + '</button><span class="sd-tt">' + esc(tk.text) + '</span><span class="sd-m">' + esc(fs(tk.date)) + (tk.time ? " " + esc(tk.time) : "") + '</span>' + (tk.energy ? '<span class="gd-made">' + esc({ deep: "Deep", moderate: "Moderate", light: "Light" }[tk.energy] || "") + '</span>' : "") + (tk.locked ? '<span class="gd-lock">Locked</span>' : "") + tools("task", tk) + '</li>'; }).join("") + '</ul>' : "") + '</li>';
    };
    return t.years.map(function (y) {
      const ky = "py-" + y.year;
      return '<details class="sd-lvl" data-sd-key="' + ky + '"' + (isOpen(ky) || open[ky] === undefined ? " open" : "") + '><summary>' + (y.objective ? '<span class="sd-lvl-k">Year ' + y.year + '</span> ' + esc(y.objective.title.replace(/^\d{4}:\s*/, "")) + ' ' + pctChip(nodeProgress(y.objective.id)) : '<span class="sd-lvl-k">Year ' + y.year + '</span> <span class="sd-dim">no yearly objective yet</span>') + '</summary>' +
        (y.objective ? nodeLine("Yearly objective", y.objective, byId) : "") +
        y.quarters.map(function (q) {
          const kq = "pq-" + q.node.id;
          return '<details class="sd-lvl sd-in" data-sd-key="' + kq + '"' + (isOpen(kq) || open[kq] === undefined ? " open" : "") + '><summary><span class="sd-lvl-k">Q' + q.node.quarter + '</span> ' + esc(q.node.title.replace(/^Q\d \d{4}:\s*/, "")) + ' ' + pctChip(nodeProgress(q.node.id)) + '</summary>' + nodeLine("Quarterly goal", q.node, byId) +
            q.months.map(function (m) {
              const km = "pm-" + m.node.id;
              return '<details class="sd-lvl sd-in" data-sd-key="' + km + '"' + (isOpen(km) || open[km] === undefined ? " open" : "") + '><summary><span class="sd-lvl-k">' + esc(m.node.month) + '</span> ' + esc(m.node.title.replace(/^[A-Za-z]+:\s*/, "")) + ' ' + pctChip(nodeProgress(m.node.id)) + '</summary>' + nodeLine("Monthly goal", m.node, byId) +
                (m.weeks.length ? '<ul class="sd-weeks">' + m.weeks.map(wk).join("") + '</ul>' : '<p class="sd-dim">No weekly goals under it yet.</p>') + '</details>';
            }).join("") + '</details>';
        }).join("") + '</details>';
    }).join("") + (t.loose.length ? '<h4 class="sd-h4">Weekly goals not under a monthly goal</h4><ul class="sd-weeks">' + t.loose.map(wk).join("") + '</ul>' : "");
  }
  function historyCard(g) {
    const h = (g.history || []).slice().reverse(), shown = isOpen("hist-all") ? h : h.slice(0, 8);
    if (!h.length) return '<p class="sd-dim">Nothing recorded yet. Updating a number, reaching a checkpoint or writing a note is recorded here.</p>';
    return '<ul class="sd-hist">' + shown.map(function (e) { return '<li><span class="sd-hd">' + esc(fs(e.date)) + '</span><span class="sd-ht">' + esc(e.text || e.kind) + '</span><span class="sd-hp">' + (typeof e.pct === "number" ? e.pct + "%" : "") + '</span></li>'; }).join("") + '</ul>' +
      (h.length > 8 ? '<button type="button" class="gd-link" data-sd="hist-all" aria-expanded="' + isOpen("hist-all") + '">' + (isOpen("hist-all") ? "Show fewer" : "Show all " + h.length) + '</button>' : "");
  }
  function notesCard(g) {
    const obs = (g.obstacles || []).filter(function (o) { return o && o.text; }), notes = (g.notes || []).filter(function (o) { return o && o.text; }).slice().reverse();
    return '<h4 class="sd-h4">Obstacles in the way</h4>' + (obs.length ? '<ul class="sd-obs">' + obs.map(function (o) { return '<li class="' + (o.resolved ? "is-done" : "") + '"><button type="button" class="cal-tick' + (o.resolved ? " done" : "") + '" data-sd="obstacle-toggle" data-id="' + esc(o.id) + '" aria-pressed="' + !!o.resolved + '" aria-label="' + (o.resolved ? "Reopen: " : "Mark resolved: ") + esc(o.text) + '">' + (o.resolved ? "&#10003;" : "") + '</button><span>' + esc(o.text) + '</span></li>'; }).join("") + '</ul>' : '<p class="sd-dim">No obstacles recorded.</p>') +
      '<div class="sd-add"><label class="visually-hidden" for="sdObs">What is in the way</label><input id="sdObs" type="text" maxlength="300" placeholder="What is in the way?" data-sd-in="obstacle" autocomplete="off"><button type="button" class="btn btn-secondary" data-sd="obstacle-add">Add</button></div>' +
      '<h4 class="sd-h4">Notes</h4>' + (notes.length ? '<ul class="sd-notes">' + notes.slice(0, 6).map(function (n) { return '<li><span class="sd-hd">' + esc(fs(new Date(n.at).toISOString().slice(0, 10))) + '</span> ' + esc(n.text) + '</li>'; }).join("") + '</ul>' : '<p class="sd-dim">No notes yet.</p>') +
      '<div class="sd-add"><label class="visually-hidden" for="sdNote">A note about this goal</label><input id="sdNote" type="text" maxlength="500" placeholder="A note about this goal" data-sd-in="note" autocomplete="off"><button type="button" class="btn btn-secondary" data-sd="note-add">Add</button></div>';
  }
  const KIND_LABEL = { weekly: "Weekly", monthly: "Monthly", quarterly: "Quarterly", yearly: "Yearly" };
  function reviewsCard(g) {
    const due = SP.reviewsDue(g, today()), past = (g.reviews || []).slice().reverse();
    let h = due.length ? '<ul class="sd-due">' + due.map(function (r) { return '<li><span>' + esc(r.label) + '</span><button type="button" class="btn btn-primary" data-sd="review" data-kind="' + r.kind + '" data-period="' + esc(r.period) + '">Write it</button></li>'; }).join("") + '</ul>' : '<p class="sd-dim">No monthly, quarterly or yearly review is due.</p>';
    h += '<p class="sd-dim">Weekly reviews are written in Planning, on the Weekly tab.</p>';
    h += past.length ? '<h4 class="sd-h4">Review history</h4><ul class="sd-rv">' + past.slice(0, 12).map(function (r) {
      return '<li><details><summary>' + esc(KIND_LABEL[r.kind] || r.kind) + ' · ' + esc(r.kind === "weekly" && GL.isDate(r.period) ? "week of " + fs(r.period) : r.period) + ' <span class="sd-dim">' + (r.snapshot ? r.snapshot.pct + "% at the time" : "") + (r.adjust ? " · asked for an adjustment" : "") + '</span></summary><dl class="sp-facts">' +
        SP.REVIEW_QUESTIONS[r.kind].map(function (q) { return r.answers && r.answers[q[0]] ? '<div class="sp-fact"><dt>' + esc(q[1]) + '</dt><dd>' + esc(r.answers[q[0]]) + '</dd></div>' : ""; }).join("") + '</dl></details></li>'; }).join("") + '</ul>' : "";
    return h;
  }

  /* ---------------- pictures from the Vision Board ---------------- */

  function boardPictures() { const V = window.JarvisVision; try { return V && V.pictures ? V.pictures() : []; } catch (e) { return []; } }
  function picsHtml(g) {
    const have = (g.imageIds || []), pics = boardPictures(), mine = pics.filter(function (p) { return have.indexOf(p.id) !== -1 && p.src; });
    return '<div class="sd-picrow">' + mine.map(function (p) { return '<img class="sd-pic" src="' + esc(p.src) + '" alt="' + esc(p.label) + '">'; }).join("") + (pics.length ? '<button type="button" class="gd-link" data-sd="pictures">' + (mine.length ? "Change pictures" : "Add Vision Board pictures") + '</button>' : "") + '</div>';
  }
  function choosePictures(g) {
    const a = A(), pics = boardPictures(); if (!a || !pics.length) return;
    a.openSheet({
      title: "Pictures for this goal", submit: "Save", focus: 'input[name="img"]',
      body: '<p class="field-hint">Pick up to four from your Vision Board. They show with the goal.</p><div class="wz-pic-grid">' + pics.map(function (p) {
        return '<label class="wz-pic"><input type="checkbox" class="visually-hidden" name="img" value="' + esc(p.id) + '"' + ((g.imageIds || []).indexOf(p.id) !== -1 ? " checked" : "") + '><span class="wz-pic-img">' + (p.src ? '<img src="' + esc(p.src) + '" alt="' + esc(p.label) + '">' : '<span class="wz-pic-none">' + esc(p.label) + '</span>') + '</span></label>';
      }).join("") + '</div>',
      onSubmit: function (v, form) {
        const ids = Array.prototype.map.call(form.querySelectorAll('input[name="img"]:checked'), function (e) { return e.value; });
        if (ids.length > 4) return { ok: false, message: "Pick up to four pictures." };
        const prev = goals(), r = GL.setImages(prev, g.id, ids, ctx());
        if (!r.ok || !save(r.goals)) return { ok: false, message: "The browser would not save that." };
        redraw(); say("Pictures saved.");
        return { ok: true };
      }
    });
  }

  /* ---------------- the page ---------------- */

  function suggestionsHtml(g, st) {
    const AD = window.JarvisSmartAdapt;
    return AD && AD.html ? AD.html(g, st) : "";
  }
  function html(g) {
    const t0 = today(), tk = tasks(), p = GL.progress(g, tk), tl = SP.timeLeft(g, t0), s = SP.status(g, tk, t0), sp = SP.split(g, tk, t0), acts = SP.nextActions(g, tk, t0, 3), st = stateOf();
    const P = window.JarvisGoalPlan, offers = P && P.offers ? P.offers(g.id) : [];
    const sug = suggestionsHtml(g, st);
    const cat = GL.categoryLabel(g.category);
    return '<div class="sd" data-sd-goal="' + esc(g.id) + '">' +
      '<div class="sd-top"><button type="button" class="btn btn-secondary" data-sd="back">‹ All goals</button><div class="sd-title"><h2 class="sd-name" id="sdTitle" tabindex="-1">' + esc(g.name) + '</h2><div class="sd-chips">' + (cat ? chip(cat) : "") + chip(PRI[GL.priorityOf(g)]) + (g.completed ? chip("Completed", "is-ok") : "") + '</div>' + picsHtml(g) + '</div></div>' +
      card("status", "How it is going", statusCard(g, tl, s, p), { meta: esc(s.label) + " · " + p.pct + "%" }) +
      card("numbers", "Numbers and progress", numbersCard(g, p), { meta: (p.metrics && p.metrics.length ? p.metrics.length + (p.metrics.length === 1 ? " metric" : " metrics") : "checkpoints") }) +
      card("next", "Next recommended actions", nextCard(g, tl, acts, offers), { meta: acts.length ? acts.length + "" : "" }) +
      (sug ? card("sugg", "Suggested adjustments", sug, { meta: "for your approval" }) : "") +
      card("roadmap", "Roadmap: checkpoints in order", roadmapCard(g, sp, t0), { meta: sp.done.length + " of " + sp.all.length + " reached" }) +
      card("plan", "The plan, level by level", planCard(g, st, t0), { meta: "year › quarter › month › week" }) +
      card("framework", "SMART statement and answers", frameworkCard(g)) +
      card("history", "Progress history", historyCard(g), { meta: (g.history || []).length + "" }) +
      card("notes", "Notes and obstacles", notesCard(g), { meta: (g.obstacles || []).filter(function (o) { return o && !o.resolved; }).length ? (g.obstacles || []).filter(function (o) { return o && !o.resolved; }).length + " open" : "" }) +
      card("reviews", "Reviews", reviewsCard(g), { meta: SP.reviewsDue(g, t0).length ? SP.reviewsDue(g, t0).length + " due" : "" }) +
      '<div class="sd-foot"><button type="button" class="btn btn-secondary" data-gd="edit-smart" data-id="' + esc(g.id) + '">Edit SMART goal</button><button type="button" class="btn ' + (p.reached && !g.completed ? "btn-primary" : "btn-secondary") + '" data-gd="complete" data-id="' + esc(g.id) + '">' + (g.completed ? "Reopen" : "Complete") + '</button></div><div class="sd-foot sd-foot-end"><button type="button" class="btn btn-danger" data-gd="delete-goal" data-id="' + esc(g.id) + '">Delete goal</button></div></div>';
  }

  /* ---------------- acting ---------------- */

  function say(t) { const x = G(); if (x && x.say) x.say(t); }
  function notice(t, l, f) { const x = G(); if (x && x.notice) x.notice(t, l, f); else core().showToast(t); }
  function save(next) { const h = H(); return !!h && h.commitGoals(next) !== false; }
  function ctx() { return { now: Date.now(), today: today(), makeId: function (p) { return core().uid(p); } }; }
  function redraw() { const x = G(); if (x && x.render) x.render(); }
  function rowInput(root, sel) { return root.querySelector(sel); }

  function writeReview(goalId, kind, period) {
    const a = A(), g = goalById(goalId); if (!a || !g) return;
    const Q = SP.REVIEW_QUESTIONS[kind], snap = SP.snapshot(g, tasks(), today()), last = (g.reviews || []).filter(function (r) { return r.kind === kind; }).pop();
    const delta = last && last.snapshot ? snap.pct - last.snapshot.pct : null;
    const facts = '<div class="sd-snap"><strong>' + snap.pct + '% done</strong>' + (delta !== null ? " (" + (delta >= 0 ? "+" : "") + delta + " since the last " + kind + " review)" : "") + (snap.metrics.length ? '<ul>' + snap.metrics.map(function (m) { return '<li>' + esc(m.name) + ': ' + (m.pct === null ? "no starting number" : nf(m.current) + " of " + nf(m.target) + " (" + m.pct + "%)") + '</li>'; }).join("") + '</ul>' : "") + '<span>' + snap.checkpointsDone + ' of ' + snap.checkpointsTotal + ' checkpoints reached</span></div>';
    a.openSheet({
      title: KIND_LABEL[kind] + " review: " + period, submit: "Save review", focus: '[name="progress"]',
      body: '<p class="field-hint">What the numbers say now:</p>' + facts + Q.map(function (q) { return a.fArea(q[0], q[1], "", { rows: 2, max: 600 }); }).join("") + '<p class="field-hint">If you say a goal or deadline needs adjusting, the dashboard will suggest how.</p>',
      onSubmit: function (v) {
        const r = SP.addReview(goals(), goalId, { kind: kind, period: period, answers: { progress: v.progress, blocked: v.blocked, next: v.next, adjust: v.adjust } }, ctx(), tasks());
        if (!r.ok) return { ok: false, errors: {}, message: r.error };
        if (!save(r.goals)) return { ok: false, message: "The browser would not save that." };
        redraw(); say("Review saved.");
        return { ok: true };
      }
    });
  }

  function onClick(e) {
    const el = e.target.closest("[data-sd]");
    if (!el) return;
    const act = el.getAttribute("data-sd"), root = document.getElementById("gdRoot"), box = root && root.querySelector("[data-sd-goal]");
    const gid = box ? box.getAttribute("data-sd-goal") : "", g = gid ? goalById(gid) : null, id = el.getAttribute("data-id");
    if (act === "back") { const x = G(); if (x && x.setDash) x.setDash(""); return; }
    if (!g) return;
    if (act === "pictures") { choosePictures(g); return; }
    if (act === "edit-step") { if (window.JarvisSmartWizard) window.JarvisSmartWizard.open({ goalId: g.id, step: el.getAttribute("data-step") }); return; }
    if (act === "plan") { const P = window.JarvisGoalPlan; if (P) P.plan(g.id, {}); return; }
    if (act === "plan-ai") { if (window.JarvisAIUI && window.JarvisAIUI.planGoal) window.JarvisAIUI.planGoal(g); return; }
    if (act === "tick-cp") { const x = G(); if (x && x.toggleMilestone) { x.toggleMilestone(g.id, id); window.setTimeout(redraw, 0); } return; }
    if (act === "metric-save" || act === "metric-start") {
      const inp = root.querySelector('[data-sd-metric="' + id + '"]');
      const r = act === "metric-start" ? GL.setMetricStart(goals(), g.id, id, inp ? inp.value : "", ctx()) : GL.setMetric(goals(), g.id, id, inp ? inp.value : "", ctx(), tasks());
      if (!r.ok) { notice(r.error || "That isn't a number.", ""); if (inp) inp.focus(); return; }
      const prev = goals();
      if (!save(r.goals)) return;
      redraw(); say(act === "metric-start" ? "Starting number saved." : "Progress updated to " + GL.progress(r.goal, tasks()).pct + " percent.");
      notice(act === "metric-start" ? "Saved your starting number." : "Updated.", "Undo", function () { if (save(prev)) { redraw(); say("Undone."); } });
      const P = window.JarvisGoalPlan; if (P && P.afterProgress) P.afterProgress(g.id);
      return;
    }
    if (act === "task-assign") {
      const inp = root.querySelector('[data-sd-in="assign"]'), txt = inp ? inp.value.trim() : "", h = H();
      if (!txt) { notice("Write the task first.", ""); if (inp) inp.focus(); return; }
      const pts = root.querySelector("#sdTaskPts"), day = root.querySelector("#sdTaskDate"), prevTasks = tasks();
      const made = h && h.addTask ? h.addTask({ text: txt, date: day && GL.isDate(day.value) ? day.value : today(), priority: "medium", goalId: g.id, points: pts ? Number(pts.value) : undefined, kind: "deadline" }) : null;
      if (!made) { notice("That task couldn't be added.", ""); return; }
      redraw(); say("Task assigned to this goal.");
      notice("Assigned “" + txt + "” (" + (pts ? pts.value : 2) + " points).", "Undo", function () { if (h) { h.commitTasks(prevTasks); redraw(); say("Undone."); } });
      return;
    }
    if (act === "note-add" || act === "obstacle-add") {
      const inp = root.querySelector('[data-sd-in="' + (act === "note-add" ? "note" : "obstacle") + '"]');
      const r = act === "note-add" ? SP.addNote(goals(), g.id, inp ? inp.value : "", ctx(), tasks()) : SP.addObstacle(goals(), g.id, inp ? inp.value : "", ctx(), tasks());
      if (!r.ok) { notice(r.error, ""); if (inp) inp.focus(); return; }
      if (save(r.goals)) { redraw(); say(act === "note-add" ? "Note added." : "Obstacle added."); }
      return;
    }
    if (act === "obstacle-toggle") {
      const o = (g.obstacles || []).filter(function (x) { return x && x.id === id; })[0];
      const r = SP.resolveObstacle(goals(), g.id, id, !(o && o.resolved), ctx(), tasks());
      if (r.ok && save(r.goals)) redraw();
      return;
    }
    if (act === "review") { writeReview(g.id, el.getAttribute("data-kind"), el.getAttribute("data-period")); return; }
    if (act === "hist-all") { open["hist-all"] = !isOpen("hist-all"); redraw(); return; }
    const AD = window.JarvisSmartAdapt;
    if (AD && AD.onAct && AD.onAct(act, el, g)) return;
  }
  function onToggle(e) {
    const d = e.target;
    if (d && d.matches && d.matches("details[data-sd-key]")) open[d.getAttribute("data-sd-key")] = d.open;
  }
  function onKey(e) {
    if (e.key !== "Enter") return;
    const t = e.target, k = t && t.getAttribute ? t.getAttribute("data-sd-in") : null;
    if (k) { e.preventDefault(); const b = document.querySelector('#gdRoot [data-sd="' + (k === "note" ? "note-add" : k === "assign" ? "task-assign" : "obstacle-add") + '"]'); if (b) b.click(); }
    else if (t && t.hasAttribute && t.hasAttribute("data-sd-metric")) { e.preventDefault(); const b = document.querySelector('#gdRoot [data-sd="metric-save"][data-id="' + t.getAttribute("data-sd-metric") + '"], #gdRoot [data-sd="metric-start"][data-id="' + t.getAttribute("data-sd-metric") + '"]'); if (b) b.click(); }
  }

  function init() {
    const panel = document.getElementById("panel-goals");
    if (!panel || panel.__sd) return;
    panel.__sd = true;
    panel.addEventListener("click", function (e) { if (e.target.closest && e.target.closest("#gdRoot")) onClick(e); });
    panel.addEventListener("toggle", function (e) { if (e.target.closest && e.target.closest("#gdRoot")) onToggle(e); }, true);
    panel.addEventListener("keydown", function (e) { if (e.target.closest && e.target.closest("#gdRoot")) onKey(e); });
  }
  if (document.readyState !== "loading") init(); else document.addEventListener("DOMContentLoaded", init);
  document.addEventListener("jarvis-ready-to-start", init);

  window.JarvisSmartDash = {
    html: html, init: init,
    open: function (goalId) {
      init();
      const x = G(); if (!x || !x.setDash) return;
      const b = document.getElementById("navBtnGoals");
      if (b && !document.getElementById("panel-goals").classList.contains("active")) b.click();
      x.setDash(goalId);
      window.setTimeout(function () { const t = document.getElementById("sdTitle"); if (t) { t.focus(); if (t.scrollIntoView) t.scrollIntoView({ block: "start" }); } }, 30);
    }
  };
})();
