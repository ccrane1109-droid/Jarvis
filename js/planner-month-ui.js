/* ==========================================================================
   JARVIS — Planner › Monthly Planner.

   One month, from the records that already exist:

     Monthly goals       SMART-linked and independent (the plan's monthly milestones: the same ones Strategy lists)
     This quarter        the quarter's goals the month belongs to, with their progress
     The weeks           each week of the month with its weekly goals, a tap opens that week
     The month           every day of the month with how much is scheduled on it, a tap opens that day
     Tasks               the month's tasks (grouped, filtered) and the inbox of tasks that count toward no goal yet
     Money, review       the month's revenue and spending, and the monthly review

   The month shown is the one Strategy's monthly goals show (they share it). Nothing is copied.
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
      (s.linked.length ? '<ul class="pl-mglist">' + s.linked.map(function (x) { return goalRow(m, x.item, name(x.smartId)); }).join("") + '</ul>' : '<p class="sp-dim">' + (c.canLink ? "Nothing here is linked to a SMART goal yet." : "No SMART goals yet. Make one in Strategy.") + '</p>') +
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
    return U.card("weeks", "The weeks", '<ul class="pl-weeks">' + rows + '</ul>');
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
    return U.card("grid", "The month", '<div class="pl-mgrid" role="group" aria-label="Days of ' + esc(monthTitle(month)) + '">' + head + cells + '</div><p class="ov-meta">The number is what is scheduled that day (events, tasks with a time, time blocks). Tap a day to plan it.</p>', { cls: "pl-card-grid" });
  }

  /* ---------------- the tab ---------------- */

  P.register("monthly", {
    label: function () { const m = mk(); return monthTitle(m) + (m === U.today().slice(0, 7) ? " · This month" : ""); },
    atNow: function () { return mk() === U.today().slice(0, 7); },
    step: function (dir) { A.state.month = PX.addMonths(mk(), dir); A.state.year = Number(A.state.month.slice(0, 4)); },
    reset: function () { A.state.month = U.today().slice(0, 7); A.state.year = Number(A.state.month.slice(0, 4)); },
    html: function () {
      const month = mk(), c = ctx(), m = A.model(), V = A.monthViews, year = Number(month.slice(0, 4)), q = PL.quarterOfMonth(Number(month.slice(5)));
      const list = m.milestonesIn(month);
      let h = U.card("mgoals", "Monthly goals", V.overdue(month) + categories(c, m, list, "monthly goal", "m-add"), { meta: A.plural(list.filter(function (n) { return n.status !== "dropped"; }).length, "goal") });
      const qs = m.prioritiesOf(year, q).filter(function (p) { return p.status !== "dropped"; });
      h += U.card("quarter", "Q" + q + " " + year + " goals", qs.length ? '<ul class="pl-mglist">' + qs.map(function (p) { return goalRow(m, p, ""); }).join("") + '</ul>' : '<p class="ov-meta">No quarterly goals for this quarter yet. Add them in Strategy.</p>', { meta: A.plural(qs.length, "goal") });
      h += weeksHtml(c, month) + gridHtml(month);
      const tk = V.tasks(), ib = V.inbox();
      h += '<section class="card ov-card pl-card">' + A.section("m-tasks", "Tasks this month", tk.html, { open: false, summary: A.plural(tk.count, "linked task") }) +
        A.section("m-inbox", "Task inbox", ib.html, { open: false, summary: '<span id="spInboxSum">' + esc(A.plural(ib.count, "task") + " waiting") + '</span>' }) + '</section>';
      const fin = m.periods("month", month);
      h += '<section class="card ov-card pl-card">' + A.section("m-overview", "How the month is going", V.overview(month), { open: false, summary: A.plural(list.length, "goal") }) +
        A.section("m-finance", "Money for the month", V.finance(month), { open: false, summary: (fin.revenueActual === null ? "no revenue entered" : esc(A.money(fin.revenueActual)) + (fin.revenueTarget ? " of " + esc(A.money(fin.revenueTarget)) : "")) + " · " + (fin.spendActual === null ? "no spending entered" : esc(A.money(fin.spendActual)) + " spent") }) + '</section>';
      h += '<section class="card ov-card pl-card">' + V.review(month) + '</section>';
      return h;
    },
    after: function () {},
    click: function (act, el) {
      if (act === "day-go") P.open("daily", { date: el.getAttribute("data-date") });
      else if (act === "week-go") P.open("weekly", { date: el.getAttribute("data-week") });
    }
  });
})();
