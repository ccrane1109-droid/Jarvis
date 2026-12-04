/* ==========================================================================
   JARVIS — Planning › Monthly: one month, from the records that already exist, in this order:

     Monthly goals                  SMART-linked and independent (the plan's monthly goals: the same ones the Goals page lists)
     Monthly schedule               the weeks of the month with their weekly goals, every day of the month with how much is scheduled on it,
                                    and the month's tasks
     Monthly milestones             what falls due this month: milestones of your goals, goal deadlines, and quarterly goals that end or are due
     Progress toward larger goals   each goal with how far along it is and what this month's goals add to it

   A month has no review: reviews are for a day and a week. The month shown is the one the Goals page's monthly goals show (they share it).
   Nothing is copied.
   ========================================================================== */

(function () {
  "use strict";

  const P = window.JarvisPlanner, A = window.JarvisPlanApp, PX = window.JarvisPlannerLogic, PL = window.JarvisPlanLogic, C = window.JarvisCalendarLogic;
  if (!P || !A || !PX || !PL || !C) return;
  const U = P.util, esc = U.esc;

  function mk() { if (!A.state.month) A.state.month = U.today().slice(0, 7); return A.state.month; }
  function cal() { return window.JarvisCalendar; }
  function monthTitle(m) { return A.monthLabel(m); }
  function ctx() {
    const S = window.JarvisPlanStore, goals = A.goals(), nodes = S.all("nodes");
    const byId = {}; goals.forEach(function (g) { byId[g.id] = g; });
    return { S: S, goals: goals, byId: byId, nodes: nodes, nmap: PX.nodeMap(nodes), smart: PX.smartIdSet(goals), weeks: S.all("weeks"), wmap: PX.weekGoalMap(S.all("weeks")), canLink: goals.some(function (g) { return PX.isSmartGoal(g) && !g.completed; }) };
  }

  /* ---------------- goal rows ---------------- */

  function goalRow(m, n, smartName) {
    const p = m.progress(n.id), tick = m.canMarkDone(n.id), h = m.health(n.id);
    return '<li class="pl-mg' + (h === "done" ? " is-done" : "") + '">' +
      (tick ? '<label class="pl-mg-check"><input type="checkbox" data-act="ms-toggle" data-id="' + esc(n.id) + '"' + (n.doneAt ? " checked" : "") + '><span class="visually-hidden">Done: </span></label>' : "") +
      '<button type="button" class="pl-mg-main" data-act="detail" data-id="' + esc(n.id) + '"><span class="pl-mg-t">' + esc(n.title) + '</span><span class="pl-mg-s">' + esc((p.pct === null ? p.note : p.pct + "%") + (smartName ? " · SMART goal: " + smartName : "")) + '</span>' + A.bar(p.pct, n.title + " progress", h) + '</button>' +
      '<span class="pl-mg-badge">' + A.statusBadge(n.id) + '</span></li>';
  }
  function split(c, list) { return PX.splitBySmart(list, function (n) { return PX.smartIdOfNode(c.nmap[n.id] || n, c.nmap, c.smart); }); }
  function categories(c, m, list, word, addAct) {
    const s = split(c, list), name = function (id) { return c.byId[id] ? c.byId[id].name : ""; };
    return '<div class="sp-cats"><section class="sp-cat"><h3 class="sp-h4 sp-cat-h">SMART-linked <span class="sp-dim">(' + s.linked.length + ')</span></h3>' +
      (s.linked.length ? '<ul class="pl-mglist">' + s.linked.map(function (x) { return goalRow(m, x.item, name(x.smartId)); }).join("") + '</ul>' : '<p class="sp-dim">' + (c.canLink ? "Nothing here is linked to a SMART goal yet." : "You have no goals yet. Add one in Goals.") + '</p>') +
      (c.canLink && addAct ? '<button type="button" class="btn btn-secondary sp-cat-add" data-act="' + addAct + '" data-linked="1">+ Add SMART-linked ' + word + '</button>' : "") + '</section>' +
      '<section class="sp-cat"><h3 class="sp-h4 sp-cat-h">Independent <span class="sp-dim">(' + s.independent.length + ')</span></h3>' +
      (s.independent.length ? '<ul class="pl-mglist">' + s.independent.map(function (n) { return goalRow(m, n, ""); }).join("") + '</ul>' : '<p class="sp-dim">No independent ' + word + 's yet.</p>') +
      (addAct ? '<button type="button" class="btn btn-secondary sp-cat-add" data-act="' + addAct + '" data-linked="0">+ Add independent ' + word + '</button>' : "") + '</section></div>';
  }

  /* ---------------- the weeks and the days ---------------- */

  function weeksHtml(c, month) {
    const today = U.today(), nowWeek = PX.mondayOf(today);
    const rows = PX.weeksOfMonth(month).map(function (w) {
      const g = PX.weekGoalsIn(c.weeks, w.weekStart), done = g.filter(function (x) { return x.done; }).length;
      return '<li><button type="button" class="pl-week" data-pl="week-go" data-week="' + w.weekStart + '"><span class="pl-week-t">' + esc(U.weekWords(w.weekStart)) + (w.weekStart === nowWeek ? '<span class="sp-now">this week</span>' : "") + '</span><span class="pl-week-s">' + (g.length ? done + " of " + g.length + " goals done" : "No weekly goals") + '</span></button></li>';
    }).join("");
    return '<h3 class="pl-sub">The weeks</h3><ul class="pl-weeks">' + rows + '</ul>';
  }
  function gridHtml(month) {
    const today = U.today(), grid = PX.monthGrid(month), items = cal().planItems(grid[0].date, grid[grid.length - 1].date);
    const per = {};
    items.forEach(function (it) { if (it.source === "habit" || it.source === "goal") return; for (let d = it.date; d <= (it.endDate || it.date) && d <= grid[grid.length - 1].date; d = C.addDays(d, 1)) per[d] = (per[d] || 0) + 1; });
    const head = [1, 2, 3, 4, 5, 6, 0].map(function (d) { return '<span class="pl-mhead" aria-hidden="true">' + ["S", "M", "T", "W", "T", "F", "S"][d] + '</span>'; }).join("");
    const cells = grid.map(function (g) {
      const n = per[g.date] || 0;
      return '<button type="button" class="pl-mday' + (g.inMonth ? "" : " is-out") + (g.date === today ? " is-today" : "") + (n ? " has-n" : "") + '" data-pl="day-go" data-date="' + g.date + '"><span class="pl-mnum" aria-hidden="true">' + Number(g.date.slice(8)) + '</span>' + (n ? '<span class="pl-mdot" aria-hidden="true">' + (n > 9 ? "9+" : n) + '</span>' : "") +
        '<span class="visually-hidden">' + esc(C.fmtDate(g.date, { weekday: "long", month: "long", day: "numeric" }) + ": " + (n ? n + (n === 1 ? " thing scheduled" : " things scheduled") : "nothing scheduled") + ". Open this day") + '</span></button>';
    }).join("");
    return '<h3 class="pl-sub">The days</h3><div class="pl-mgrid" role="group" aria-label="Days of ' + esc(monthTitle(month)) + '">' + head + cells + '</div><p class="ov-meta">The number is what is scheduled that day (events, tasks with a time, time blocks). Tap a day to plan it.</p>';
  }

  /* ---------------- milestones due this month ---------------- */

  function GL() { return window.JarvisGoalsLogic; }
  function fmt(d) { return C.fmtDate(d, { weekday: "short", month: "short", day: "numeric" }); }
  // Everything that falls due in the month, in date order: a goal's own milestones, the goal's deadline, and quarterly goals with a date in the month.
  function milestonesIn(c, month) {
    const L = GL(), tasks = A.tasks(), out = [], inMonth = function (d) { return typeof d === "string" && d.slice(0, 7) === month; };
    c.goals.forEach(function (g) {
      if (!g || g.deletedAt) return;
      if (L) L.milestones(g).forEach(function (ms) {
        if (!inMonth(ms.due)) return;
        out.push({ kind: "milestone", date: ms.due, title: ms.text, goal: g, ms: ms, done: L.milestoneDone(ms, tasks) });
      });
      if (inMonth(g.targetDate)) out.push({ kind: "deadline", date: g.targetDate, title: g.name, goal: g, done: !!g.completed });
    });
    c.nodes.forEach(function (n) {
      if (!n || n.deletedAt || n.type !== "priority" || n.status === "dropped") return;
      const end = n.due || PL.quarterRange(n.year, n.quarter).end;
      if (inMonth(end)) out.push({ kind: "quarter", date: end, title: n.title, node: n, goal: c.byId[PX.smartIdOfNode(n, c.nmap, c.smart)] || null, done: !!(c.model && c.model.progress(n.id) && c.model.progress(n.id).complete) });
    });
    return out.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.title < b.title ? -1 : 1; });
  }
  function milestonesCard(c, month) {
    const list = milestonesIn(c, month), today = U.today();
    const label = { milestone: "Milestone", deadline: "Goal deadline", quarter: "Quarterly goal due" };
    let body = list.length ? '<ul class="pl-mslist">' + list.map(function (x) {
      const tick = x.kind === "milestone" ? '<button type="button" class="cal-tick' + (x.done ? " done" : "") + '" data-pl="ms-tick" data-goal="' + esc(x.goal.id) + '" data-ms="' + esc(x.ms.id) + '" aria-pressed="' + (x.done ? "true" : "false") + '" aria-label="' + esc((x.done ? "Done: " : "Mark done: ") + x.title) + '">' + (x.done ? "&#10003;" : "") + '</button>' : '<span class="pl-ms-dot" aria-hidden="true"></span>';
      return '<li class="pl-ms' + (x.done ? " is-done" : "") + (!x.done && x.date < today ? " is-late" : "") + '">' + tick + '<span class="pl-ms-main"><span class="pl-ms-t">' + esc(x.title) + '</span><span class="pl-ms-s">' + esc(label[x.kind] + " · " + fmt(x.date) + (x.goal && x.kind !== "deadline" ? " · " + x.goal.name : "") + (!x.done && x.date < today ? " · past its date" : "")) + '</span></span></li>';
    }).join("") + '</ul>' : '<p class="ov-meta">Nothing falls due this month. Milestones come from the goals you set in Goals, and they show on the Calendar on their dates.</p>';
    body += '<p class="ov-meta">These are shown on the Calendar on their dates. Ticking one here ticks it in Goals.</p>';
    return U.card("mmilestones", "Monthly milestones", body, { meta: list.length ? A.plural(list.filter(function (x) { return x.done; }).length, "done") + " of " + list.length : "" });
  }

  /* ---------------- progress toward larger goals ---------------- */

  function progressCard(c, month) {
    const L = GL(), tasks = A.tasks(), S = c.S;
    const pace = window.JarvisAIUI && window.JarvisAIUI.paceMap ? window.JarvisAIUI.paceMap() : {};
    const m = c.model;
    const open = c.goals.filter(function (g) { return g && !g.deletedAt && !g.completed; });
    if (!open.length || !L) return U.card("mprogress", "Progress toward larger goals", '<p class="ov-meta">You have no open goals yet. Add one in Goals and this shows how this month moves it forward.</p>');
    const rows = open.map(function (g) {
      let pct = null; try { pct = Math.max(0, Math.min(100, Math.round(L.progress(g, tasks).pct))); } catch (e) { pct = null; }
      const tree = PX.goalTree(g.id, { nodes: c.nodes, weeks: c.weeks, tasks: tasks, pctOf: function (id) { const p = m.progress(id); return p && typeof p.pct === "number" ? Math.min(100, p.pct) : null; } });
      const mine = tree.quarterly.reduce(function (a, q) { return a.concat(q.monthly); }, []).concat(tree.looseMonthly).filter(function (x) { return x.node.month === month; });
      const pc = pace[g.id], due = g.targetDate && PL.isDate(g.targetDate) ? g.targetDate : "";
      return '<li class="pl-pg"><div class="pl-pg-top"><span class="pl-pg-t">' + esc(g.name) + '</span><span class="pl-pg-p">' + (pct === null ? "–" : pct + "%") + '</span></div>' + A.bar(pct, g.name + " progress", "ontrack") +
        '<span class="pl-pg-s">' + esc([due ? "Due " + fmt(due) : "No target date", pc && pc.label ? pc.label : ""].filter(Boolean).join(" · ")) + '</span>' +
        '<span class="pl-pg-s">' + (mine.length ? esc("This month it has " + A.plural(mine.length, "monthly goal") + ": " + mine.map(function (x) { return x.node.title + (x.pct === null ? "" : " (" + x.pct + "%)"); }).join("; ")) : esc("No monthly goal under it this month yet.")) + '</span></li>';
    }).join("");
    return U.card("mprogress", "Progress toward larger goals", '<ul class="pl-pglist">' + rows + '</ul><p class="ov-meta">Open the Goals page for the full plan under each goal, level by level.</p>', { meta: A.plural(open.length, "goal") });
  }

  /* ---------------- the tab ---------------- */

  P.register("monthly", {
    label: function () { const m = mk(); return monthTitle(m) + (m === U.today().slice(0, 7) ? " · This month" : ""); },
    atNow: function () { return mk() === U.today().slice(0, 7); },
    step: function (dir) { A.state.month = PX.addMonths(mk(), dir); A.state.year = Number(A.state.month.slice(0, 4)); },
    reset: function () { A.state.month = U.today().slice(0, 7); A.state.year = Number(A.state.month.slice(0, 4)); },
    html: function () {
      const month = mk(), c = ctx(), m = A.model(), V = A.monthViews;
      c.model = m;
      const list = m.milestonesIn(month);
      let h = U.card("mgoals", "Monthly goals", V.overdue(month) + categories(c, m, list, "monthly goal", "m-add"), { meta: A.plural(list.filter(function (n) { return n.status !== "dropped"; }).length, "goal") });
      const tk = V.tasks(), ib = V.inbox();
      h += U.card("mschedule", "Monthly schedule", weeksHtml(c, month) + gridHtml(month) +
        A.section("m-tasks", "Tasks this month", tk.html, { open: false, summary: A.plural(tk.count, "linked task") }) +
        A.section("m-inbox", "Task inbox", ib.html, { open: false, summary: '<span id="spInboxSum">' + esc(A.plural(ib.count, "task") + " waiting") + '</span>' }));
      h += milestonesCard(c, month) + progressCard(c, month);
      return h;
    },
    after: function () {},
    click: function (act, el) {
      if (act === "ms-tick") { const G = window.JarvisGoals; if (G && G.tickMilestone) { G.tickMilestone(el.getAttribute("data-goal"), el.getAttribute("data-ms")); P.render(); } }
      else if (act === "day-go") P.open("daily", { date: el.getAttribute("data-date") });
      else if (act === "week-go") P.open("weekly", { date: el.getAttribute("data-week") });
    }
  });
})();
