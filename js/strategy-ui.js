/* ==========================================================================
   JARVIS — Strategy: the page.

   One page, six sections, always in this order:

     1  Vision board               (the card at the top of the screen: vision-ui.js)
     2  1–5-year SMART goals       the goals JARVIS and you made with the SMART flow, each with what is linked to it
     3  Quarterly goals            a quarter at a time
     4  Monthly goals              a month at a time
     5  Weekly goals               a week at a time
     6  Daily and weekly reviews   what you wrote, newest first, and a way to write today's and this week's

   Quarterly, monthly and weekly goals each come in two categories: SMART-linked (they can be traced to one of your SMART goals) and
   independent (they can't). Which is which is worked out, never typed: see planner-logic.js. A goal you add picks its category with the
   "SMART goal it serves" choice in its form.

   Nothing is copied. The cards are the plan's own (plan-ui.js), the SMART goals are your goals (Habits › Goals), the weekly goals are
   kept inside each week's record, the reviews are the day and week records the Planner writes. This file only arranges and acts.
   ========================================================================== */

(function () {
  "use strict";

  const A = window.JarvisPlanApp, PX = window.JarvisPlannerLogic;
  if (!A || !PX) return;
  const PL = A.PL, W = window.JarvisPlanWeekLogic, store = A.store, esc = A.esc, state = A.state;
  const SHOW_REVIEWS = 5;
  const ui = { moreDaily: false, moreWeekly: false };

  function GL() { return window.JarvisGoalsLogic; }
  function aA() { return window.JarvisAiApply; }
  function core() { return window.JarvisCore; }
  function today() { return store.today(); }
  function weekStart() { if (!state.week) state.week = W.mondayOf(today()); return state.week; }
  function dayShort(d) { return PL.isDate(d) ? new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }) : ""; }
  function weekWords(ws) { return A.fmtShort(ws) + " – " + A.fmtShort(PL.addDays(ws, 6)); }

  /* ---------------- what the sections read, once per draw ---------------- */

  function gather() {
    const goals = A.goals(), nodes = store.all("nodes"), weeks = store.all("weeks"), byId = {};
    goals.forEach(function (g) { if (g && g.id) byId[g.id] = g; });
    return { pace: aiOn() && window.JarvisAIUI.paceMap ? window.JarvisAIUI.paceMap() : null, goals: goals, byId: byId, tasks: A.tasks(), today: today(), nodes: nodes, nmap: PX.nodeMap(nodes), weeks: weeks, wmap: PX.weekGoalMap(weeks), smartSet: PX.smartIdSet(goals), smartList: PX.smartGoals(goals, today()) };
  }
  function smartNameOf(c, id) { const g = id ? c.byId[id] : null; return g ? g.name : ""; }
  function nodeSmartId(c, n) { return PX.smartIdOfNode(c.nmap[n.id] || n, c.nmap, c.smartSet); }
  function stepper(label, act, prevLabel, nextLabel, extra) {
    return '<div class="sp-head"><div class="sp-stepper"><button type="button" class="btn btn-secondary" data-act="' + act + '" data-dir="-1" aria-label="' + esc(prevLabel) + '">&lsaquo;</button><span class="sp-stepper-label" data-focus-top>' + esc(label) + '</span><button type="button" class="btn btn-secondary" data-act="' + act + '" data-dir="1" aria-label="' + esc(nextLabel) + '">&rsaquo;</button></div>' + (extra || "") + '</div>';
  }

  // One category: a group with its heading (h4 under a section on this page; h3 under a card's h2 in the Planner), its list and its add button.
  function catHtml(id, title, count, body, add, lv) {
    return '<div class="sp-cat" role="group" aria-labelledby="' + id + '"><h' + lv + ' class="sp-h4 sp-cat-h" id="' + id + '">' + title + ' <span class="sp-dim">(' + count + ')</span></h' + lv + '>' + body + add + '</div>';
  }
  // The two categories under one heading each. lists: { linked: [{ item, smartId }], independent: [item] }; draw(item, smartId) -> html.
  function categoriesHtml(key, lists, draw, o) {
    const canLink = o.canLink;
    const linked = lists.linked.length ? '<div class="sp-stack">' + lists.linked.map(function (x) { return draw(x.item, x.smartId); }).join("") + '</div>' : '<p class="sp-dim">' + (canLink ? "Nothing here is linked to a SMART goal yet." : "You have no SMART goals yet. Make one above, then link goals to it.") + '</p>';
    const indep = lists.independent.length ? '<div class="sp-stack">' + lists.independent.map(function (x) { return draw(x, ""); }).join("") + '</div>' : '<p class="sp-dim">No independent ' + esc(o.word) + ' yet.</p>';
    return '<div class="sp-cats">' +
      catHtml("spc_" + key + "_l", "SMART-linked", lists.linked.length, linked, canLink ? '<button type="button" class="btn btn-secondary sp-cat-add" data-act="' + o.addAct + '" data-linked="1">+ Add SMART-linked ' + esc(o.word) + '</button>' : "", 4) +
      catHtml("spc_" + key + "_i", "Independent", lists.independent.length, indep, '<button type="button" class="btn btn-secondary sp-cat-add" data-act="' + o.addAct + '" data-linked="0">+ Add independent ' + esc(o.word) + '</button>', 4) + '</div>';
  }

  /* ---------------- 2 · 1–5-year SMART goals ---------------- */

  function linkedCounts(c, id) {
    let q = 0, mo = 0, wk = 0;
    c.nodes.forEach(function (n) {
      if (!n || n.deletedAt || n.status === "dropped") return;
      if (n.type === "objective") return;
      if (nodeSmartId(c, n) !== id) return;
      if (n.type === "priority") q++; else if (n.type === "milestone") mo++;
    });
    Object.keys(c.wmap).forEach(function (k) { const g = c.wmap[k]; if (g && !g.done && PX.smartIdOfWeekGoal(g, c.nmap, c.smartSet, c.wmap) === id) wk++; });
    return { q: q, mo: mo, wk: wk };
  }
  function factRow(label, value) { return value ? '<div><dt>' + esc(label) + '</dt><dd>' + value + '</dd></div>' : ""; }
  function aiOn() { const u = window.JarvisAIUI; return !!(u && u.available && u.available()); }
  function fmtNum(n) { return Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 }); }
  // How far the goal is, worked out from its own measure (a number, its milestones, or the percentage you set): the milestones done and still to do,
  // and the next things planned for it. Finished tasks do not count as reaching a goal.
  function progressDetailHtml(c, g, pct) {
    const L = GL(); let p = null, h = "";
    try { p = L.progress(g, c.tasks); } catch (e) { p = null; }
    if (p) {
      const money = /^[^A-Za-z0-9]{1,2}$/.test(p.unit || ""), val = function (n) { return money ? p.unit + fmtNum(n) : fmtNum(n) + (p.unit ? " " + p.unit : ""); };
      const line = p.mode === "numeric" ? (g.currentValue === undefined ? "Your current number isn\u2019t entered yet" : val(p.current) + " of " + val(p.target) + " (" + p.pct + "%)")
        : p.mode === "milestones" ? p.done + " of " + p.total + " milestones (" + p.pct + "%)" : p.pct + "% (the percentage you set)";
      h += '<dl class="sp-facts"><div><dt>Progress</dt><dd>' + esc(line) + '</dd></div></dl>';
    }
    let ms = [];
    try { ms = L.milestones(g); } catch (e) { ms = []; }
    if (ms.length) {
      const done = ms.filter(function (m) { return L.milestoneDone(m, c.tasks); }), left = ms.filter(function (m) { return !L.milestoneDone(m, c.tasks); });
      h += '<h4 class="sp-h4">Milestones</h4><ul class="sp-sublist">' + done.map(function (m) { return '<li class="sp-ms-done"><span aria-hidden="true">\u2713</span> <span class="visually-hidden">Done: </span>' + esc(m.text) + '</li>'; }).join("") +
        left.map(function (m) { return '<li><span class="visually-hidden">Still to do: </span>' + esc(m.text) + (m.due ? ' <span class="sp-dim">' + esc(A.fmtShort(m.due)) + '</span>' : "") + '</li>'; }).join("") + '</ul>';
    }
    const next = c.tasks.filter(function (x) { return x && x.goalId === g.id && !x.completed && x.date && x.date >= c.today; }).sort(function (a, b) { return String(a.date).localeCompare(String(b.date)) || String(a.time).localeCompare(String(b.time)); }).slice(0, 3);
    h += '<h4 class="sp-h4">Upcoming actions</h4>' + (next.length ? '<ul class="sp-sublist">' + next.map(function (x) { return '<li>' + esc(x.text) + ' <span class="sp-dim">' + esc(A.fmtShort(x.date)) + '</span></li>'; }).join("") + '</ul>' : '<p class="sp-dim">Nothing is planned for this goal yet.</p>');
    if (aiOn()) h += '<div class="sp-card-actions"><button type="button" class="btn btn-secondary" data-ai="goal-steps" data-id="' + esc(g.id) + '">Recommended next steps</button></div>';
    return h;
  }
  function smartCard(c, it) {
    const g = it.goal, key = "g:" + g.id, open = !!state.open[key], sm = g.smart || {}, pace = c.pace ? c.pace[g.id] : null;
    let pct = null;
    try { const p = GL().progress(g, c.tasks); if (p && typeof p.pct === "number" && isFinite(p.pct)) pct = Math.max(0, Math.min(100, Math.round(p.pct))); } catch (e) { pct = null; }
    const n = linkedCounts(c, g.id);
    const sub = (it.done ? "Done" : it.left ? (it.left === "past its date" ? "Past its date" : it.left + " left") : "No date set") + (it.due ? " · " + A.fmtDate(it.due) : "");
    let h = '<article class="sp-card sp-smart' + (it.done ? " sp-complete" : "") + '" data-smart="' + esc(g.id) + '" aria-label="' + esc(g.name) + '">' +
      '<button type="button" class="sp-card-head" data-act="toggle-card" data-id="' + esc(key) + '" aria-expanded="' + open + '">' +
      '<span class="sp-card-title">' + esc(g.name) + '</span><span class="sp-card-badges">' + (g.ai ? '<span class="vb-ai" title="Made with JARVIS AI">AI</span>' : "") + (it.years !== null && Math.round(it.years) >= 1 ? A.badge("accent", Math.round(it.years) + "-year goal") : "") + '</span>' +
      '<span class="sp-card-sub">' + (pct === null ? "No progress data yet" : pct + "% done") + " · " + esc(sub) + '</span>' + (pace && pace.label && pace.expected !== undefined ? '<span class="sp-card-sub">' + esc(pace.label) + " (" + pace.expected + "% of the time used)</span>" : "") + A.bar(pct, g.name + " progress", pct === null ? "" : "ontrack") + '</button>';
    if (open) {
      h += '<div class="sp-card-body">';
      if (g.description) h += '<p class="sp-notes">' + esc(g.description) + '</p>';
      h += progressDetailHtml(c, g, pct);
      const list = function (a) { return Array.isArray(a) && a.length ? esc(a.join("; ")) : ""; };
      h += '<dl class="sp-facts">' + factRow("Specific", esc(sm.specific || "")) + factRow("Measurable", esc(sm.measurable || "")) + factRow("Achievable", esc(sm.achievable || "")) + factRow("Relevant", esc(sm.relevant || "")) +
        factRow("Time-bound", esc(it.due ? A.fmtDate(it.due) + (it.left ? " (" + it.left + ")" : "") : "")) + factRow("Starting point", esc(sm.startingPoint || "")) + factRow("Obstacles", list(sm.obstacles)) + factRow("Resources", list(sm.resources)) + '</dl>';
      if (sm.needsStart) h += '<p class="sp-dim">This goal needs your starting number before JARVIS can say how far along it is. Open Edit goal to add it.</p>';
      if (Array.isArray(g.roadmap) && g.roadmap.length) h += '<h4 class="sp-h4">Roadmap</h4><ol class="sp-sublist">' + g.roadmap.map(function (r) { return '<li><strong>' + esc(r.label) + '</strong> <span class="sp-dim">' + esc(r.period) + '</span><br>' + esc(r.outcome) + '</li>'; }).join("") + '</ol>';
      h += '<h4 class="sp-h4">What is linked to it</h4><ul class="sp-linkcount"><li><button type="button" class="sp-link" data-act="smart-jump" data-to="quarterly">' + A.plural(n.q, "quarterly goal") + '</button></li><li><button type="button" class="sp-link" data-act="smart-jump" data-to="monthly">' + A.plural(n.mo, "monthly goal") + '</button></li><li><button type="button" class="sp-link" data-act="smart-jump" data-to="weekly">' + A.plural(n.wk, "open weekly goal") + '</button></li></ul>';
      const yearly = c.nodes.filter(function (x) { return x && !x.deletedAt && x.type === "objective" && x.smartGoalId === g.id && x.status !== "dropped"; });
      if (yearly.length) h += '<h4 class="sp-h4">Yearly steps</h4><div class="sp-stack">' + yearly.map(function (x) { const mn = A.model().node(x.id); return mn ? A.nodeCard(mn, {}) : ""; }).join("") + '</div>';
      h += '<div class="sp-card-actions">' + (aiOn() ? '<button type="button" class="btn btn-secondary" data-act="smart-plan" data-id="' + esc(g.id) + '">Plan it with JARVIS</button>' : "") +
        '<button type="button" class="btn btn-secondary" data-act="smart-addq" data-id="' + esc(g.id) + '">Add a quarterly goal</button>' +
        '<button type="button" class="btn btn-secondary" data-act="smart-edit" data-id="' + esc(g.id) + '">Edit goal</button></div>';
      h += '</div>';
    }
    return h + '</article>';
  }
  function smartSection(c) {
    const open = c.smartList.filter(function (x) { return !x.done; }), done = c.smartList.filter(function (x) { return x.done; });
    let b = '<p class="sp-dim">Goals that take one to five years. Everything below links back to these, or stands on its own.</p>';
    b += open.length ? '<div class="sp-stack">' + open.map(function (x) { return smartCard(c, x); }).join("") + '</div>' : '<p class="sp-dim">No SMART goals yet. Describe one and JARVIS will shape it, or add your own.</p>';
    if (done.length) b += '<details class="sp-away"><summary>Finished (' + done.length + ')</summary><div class="sp-stack">' + done.map(function (x) { return smartCard(c, x); }).join("") + '</div></details>';
    const ai = aiOn();
    b += '<div class="sp-card-actions">' + (ai ? '<button type="button" class="btn btn-primary" data-act="smart-new">New SMART goal with JARVIS</button>' : "") + '<button type="button" class="btn ' + (ai ? "btn-secondary" : "btn-primary") + '" data-act="smart-add">Add a goal myself</button>' + (ai && open.length ? '<button type="button" class="btn btn-secondary" data-ai="progress">How am I doing?</button>' : "") +
      '<button type="button" class="btn btn-secondary" data-act="breakdown">Break a goal down by hand</button><button type="button" class="btn btn-secondary" data-act="templates">Templates</button></div>';
    const yrs = A.yearViews ? A.yearViews.sections() : "";
    if (yrs) b += A.section("s-years", "Yearly objectives, themes and money", yrs, { open: false, summary: A.yearViews.summary() });
    return A.section("s-smart", "1–5-year SMART goals", b, { open: true, summary: A.plural(open.length, "goal") + (done.length ? " · " + done.length + " finished" : ""), actions: "" });
  }

  /* ---------------- 3 · quarterly goals ---------------- */

  function quarterSection(c) {
    const m = A.model(), y = state.year, q = state.quarter, V = A.quarterViews;
    const list = m.prioritiesOf(y, q), live = list.filter(function (p) { return p.status !== "dropped"; });
    const lists = PX.splitBySmart(list, function (p) { return nodeSmartId(c, p); });
    let b = stepper("Q" + q + " " + y + " · " + V.names[q], "q-nav", "Previous quarter", "Next quarter", (y === Number(today().slice(0, 4)) && q === PL.quarterOfDate(today())) ? "" : '<div class="sp-head-btns"><button type="button" class="btn btn-secondary" data-act="q-now">This quarter</button></div>');
    b += V.overdue(y, q);
    b += categoriesHtml("q", lists, function (p, sid) { return V.priorityCard(m, p, { smartName: smartNameOf(c, sid) }); }, { canLink: c.smartList.some(function (x) { return !x.done; }), word: "quarterly goal", addAct: "q-add" });
    const key = PL.quarterKey(y, q), money = m.periods("quarter", key);
    b += A.section("q-perf", "How the quarter is going", V.overview(y, q), { open: false, summary: A.plural(live.length, "goal") });
    b += A.section("q-money", "Revenue, budget and hiring for the quarter", A.periodBlock("quarter", key) + '<button type="button" class="btn btn-secondary" data-act="period" data-scope="quarter" data-key="' + key + '">Edit Q' + q + ' targets</button>',
      { open: false, summary: money.revenueTarget === null ? (money.revenueActual === null ? "nothing entered" : esc(A.money(money.revenueActual))) : esc(A.money(money.revenueActual === null ? 0 : money.revenueActual)) + " of " + esc(A.money(money.revenueTarget)) });
    return A.section("s-quarterly", "Quarterly goals", b, { open: true, summary: "Q" + q + " " + y + " · " + A.plural(live.length, "goal") });
  }

  /* ---------------- 4 · monthly goals ---------------- */

  function monthSection(c) {
    const m = A.model(), mk = state.month, V = A.monthViews;
    const list = m.milestonesIn(mk), live = list.filter(function (n) { return n.status !== "dropped"; });
    const lists = PX.splitBySmart(list, function (n) { return nodeSmartId(c, n); });
    let b = stepper(A.monthLabel(mk), "month-nav", "Previous month", "Next month", mk === today().slice(0, 7) ? "" : '<div class="sp-head-btns"><button type="button" class="btn btn-secondary" data-act="m-now">This month</button></div>');
    b += V.overdue(mk);
    b += categoriesHtml("m", lists, function (n, sid) { return A.nodeCard(n, { parentLine: true, smartName: smartNameOf(c, sid) }); }, { canLink: c.smartList.some(function (x) { return !x.done; }), word: "monthly goal", addAct: "m-add" });
    b += A.section("m-overview", "How the month is going", V.overview(mk), { open: false, summary: A.plural(live.length, "goal") });
    const fin = m.periods("month", mk);
    b += A.section("m-finance", "Money for the month", V.finance(mk), { open: false, summary: (fin.revenueActual === null ? "no revenue entered" : esc(A.money(fin.revenueActual)) + (fin.revenueTarget ? " of " + esc(A.money(fin.revenueTarget)) : "")) + " · " + (fin.spendActual === null ? "no spending entered" : esc(A.money(fin.spendActual)) + " spent") });
    return A.section("s-monthly", "Monthly goals", b, { open: true, summary: A.monthLabel(mk) + " · " + A.plural(live.length, "goal") });
  }

  /* ---------------- 5 · weekly goals ---------------- */

  function weekGoalHtml(c, g, sid) {
    const parent = g.parentId ? (c.nmap[g.parentId] ? c.nmap[g.parentId].title : (c.wmap[g.parentId] ? c.wmap[g.parentId].title : "")) : "";
    const steps = Array.isArray(g.steps) ? g.steps : [];
    return '<li class="sp-wg' + (g.done ? " is-done" : "") + '" data-wg="' + esc(g.id) + '"><label class="sp-wg-main"><input type="checkbox" data-act="wg-toggle" data-id="' + esc(g.id) + '"' + (g.done ? " checked" : "") + '> <span class="sp-wg-t">' + esc(g.title) + '</span>' + (g.ai ? ' <span class="vb-ai" title="Made with JARVIS AI">AI</span>' : "") + '</label>' +
      (parent ? '<span class="sp-card-parent">Part of: ' + esc(parent) + '</span>' : "") + (sid ? '<span class="sp-card-parent">SMART goal: ' + esc(smartNameOf(c, sid)) + '</span>' : "") +
      (steps.length ? '<ul class="sp-wg-steps">' + steps.map(function (s) { return '<li><label class="sp-wg-step"><input type="checkbox" data-act="wg-step" data-id="' + esc(g.id) + '" data-step="' + esc(s.id) + '"' + (s.done ? " checked" : "") + '> <span class="' + (s.done ? "sp-wg-done" : "") + '">' + esc(s.text) + '</span></label></li>'; }).join("") + '</ul>' : "") +
      '<span class="sp-wg-acts"><button type="button" class="btn btn-secondary" data-act="wg-edit" data-id="' + esc(g.id) + '" aria-label="Edit weekly goal: ' + esc(g.title) + '">Edit</button><button type="button" class="btn btn-secondary" data-act="wg-remove" data-id="' + esc(g.id) + '" aria-label="Remove weekly goal: ' + esc(g.title) + '">Remove</button></span></li>';
  }
  // The two categories of weekly goals for the week shown (the Planner's Weekly tab draws the same block, one heading level down: lv 3).
  function weekGoalsBlock(c, lv) {
    const ws = weekStart(), list = PX.weekGoalsIn(c.weeks, ws);
    const lists = PX.splitBySmart(list, function (g) { return PX.smartIdOfWeekGoal(g, c.nmap, c.smartSet, c.wmap); });
    const canLink = c.smartList.some(function (x) { return !x.done; });
    const linked = lists.linked.length ? '<ul class="sp-wglist">' + lists.linked.map(function (x) { return weekGoalHtml(c, x.item, x.smartId); }).join("") + '</ul>' : '<p class="sp-dim">' + (c.smartList.length ? "Nothing here is linked to a SMART goal yet." : "You have no SMART goals yet. Make one in Strategy, then link goals to it.") + '</p>';
    const indep = lists.independent.length ? '<ul class="sp-wglist">' + lists.independent.map(function (g) { return weekGoalHtml(c, g, ""); }).join("") + '</ul>' : '<p class="sp-dim">No independent weekly goals yet.</p>';
    return '<div class="sp-cats">' +
      catHtml("spc_w_l", "SMART-linked", lists.linked.length, linked, canLink ? '<button type="button" class="btn btn-secondary sp-cat-add" data-act="wg-add" data-linked="1">+ Add SMART-linked weekly goal</button>' : "", lv || 4) +
      catHtml("spc_w_i", "Independent", lists.independent.length, indep, '<button type="button" class="btn btn-secondary sp-cat-add" data-act="wg-add" data-linked="0">+ Add independent weekly goal</button>', lv || 4) + '</div>';
  }
  A.weekGoalsBlock = function (lv) { return weekGoalsBlock(gather(), lv); };
  function weekSection(c) {
    const ws = weekStart(), list = PX.weekGoalsIn(c.weeks, ws), isThis = ws === W.mondayOf(today());
    let b = stepper(weekWords(ws), "week-nav", "Previous week", "Next week", isThis ? "" : '<div class="sp-head-btns"><button type="button" class="btn btn-secondary" data-act="week-today">This week</button></div>');
    b += weekGoalsBlock(c);
    const done = list.filter(function (g) { return g.done; }).length;
    return A.section("s-weekly", "Weekly goals", b, { open: true, summary: weekWords(ws) + " \u00b7 " + (list.length ? done + " of " + list.length + " done" : "none yet") });
  }

  /* ---------------- 6 · daily and weekly reviews ---------------- */

  function clip(t, n) { const s = String(t || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; }
  function reviewsSection() {
    const h = PX.reviewHistory(store.all("days"), store.all("weeks"), 60), t = today(), ws = W.mondayOf(t);
    const dShown = ui.moreDaily ? h.daily : h.daily.slice(0, SHOW_REVIEWS), wShown = ui.moreWeekly ? h.weekly : h.weekly.slice(0, SHOW_REVIEWS);
    let b = '<div class="sp-card-actions"><button type="button" class="btn btn-primary" data-act="rv-write-day" data-date="' + t + '">Write today’s review</button><button type="button" class="btn btn-secondary" data-act="rv-write-week" data-week="' + ws + '">Write this week’s review</button></div>';
    b += '<h4 class="sp-h4">Weekly reviews</h4>';
    b += wShown.length ? '<ul class="sp-rvlist">' + wShown.map(function (w) {
      const parts = [["What I accomplished", w.wins], ["What got in the way", w.lessons], ["Unfinished that matters", w.unfinished], ["Time and priorities", w.onPriorities], ["What I’ll change", w.nextFocus]].filter(function (x) { return x[1]; });
      return '<li class="sp-rv"><details><summary><span class="sp-rv-t">Week of ' + esc(A.fmtShort(w.weekStart)) + '</span><span class="sp-dim">' + (w.reviewed ? "Reviewed" : "Draft") + ' · ' + esc(clip(w.wins || w.lessons || w.nextFocus, 70)) + '</span></summary>' +
        '<dl class="sp-facts">' + parts.map(function (x) { return '<div><dt>' + esc(x[0]) + '</dt><dd>' + esc(x[1]) + '</dd></div>'; }).join("") + '</dl></details>' +
        '<button type="button" class="btn btn-secondary" data-act="rv-write-week" data-week="' + esc(w.weekStart) + '" aria-label="Edit the review for the week of ' + esc(A.fmtShort(w.weekStart)) + '">Edit</button></li>';
    }).join("") + '</ul>' + (h.weekly.length > SHOW_REVIEWS ? '<button type="button" class="ov-more" data-act="rv-more" data-k="weekly">' + (ui.moreWeekly ? "Show fewer" : "Show all " + h.weekly.length) + '</button>' : "") : '<p class="sp-dim">No weekly review written yet.</p>';
    b += '<h4 class="sp-h4">Daily reviews</h4>';
    b += dShown.length ? '<ul class="sp-rvlist">' + dShown.map(function (d) {
      return '<li class="sp-rv"><details><summary><span class="sp-rv-t">' + esc(dayShort(d.date)) + '</span><span class="sp-dim">' + esc(clip(d.reflection || d.notes, 80)) + '</span></summary><dl class="sp-facts">' +
        (d.reflection ? '<div><dt>Reflection</dt><dd>' + esc(d.reflection) + '</dd></div>' : "") + (d.notes ? '<div><dt>Notes</dt><dd>' + esc(d.notes) + '</dd></div>' : "") + '</dl></details>' +
        '<button type="button" class="btn btn-secondary" data-act="rv-write-day" data-date="' + esc(d.date) + '" aria-label="Edit the review for ' + esc(dayShort(d.date)) + '">Edit</button></li>';
    }).join("") + '</ul>' + (h.daily.length > SHOW_REVIEWS ? '<button type="button" class="ov-more" data-act="rv-more" data-k="daily">' + (ui.moreDaily ? "Show fewer" : "Show all " + h.daily.length) + '</button>' : "") : '<p class="sp-dim">No daily review written yet.</p>';
    return A.section("s-reviews", "Daily and weekly reviews", b, { open: true, summary: A.plural(h.weekly.length, "weekly review") + " · " + A.plural(h.daily.length, "daily review") });
  }

  /* ---------------- the page ---------------- */

  A.register("strategy", {
    html: function () {
      const c = gather();
      return '<h2 class="visually-hidden" data-focus-top>Strategy</h2>' + smartSection(c) + quarterSection(c) + monthSection(c) + weekSection(c) + reviewsSection();
    },
    after: function () {
      const id = state.focusSec;
      if (!id) return;
      state.focusSec = "";
      const sec = document.querySelector('#spView [data-sec="' + id + '"]');
      if (sec && sec.scrollIntoView) sec.scrollIntoView({ block: "start" });
    }
  });

  /* ---------------- acting: SMART goals ---------------- */

  A.acts["go-strategy"] = function () { A.go("strategy"); };
  A.acts["smart-jump"] = function (el) { A.go(el.getAttribute("data-to")); };
  A.acts["smart-new"] = function () { if (window.JarvisAIUI) window.JarvisAIUI.goalSheet(); else A.notice("JARVIS isn't available right now. You can add a goal yourself.", ""); };
  A.acts["smart-add"] = function () { if (window.JarvisGoals && window.JarvisGoals.openForm) window.JarvisGoals.openForm({ longTerm: true }); };
  A.acts["smart-edit"] = function (el) { if (window.JarvisGoals && window.JarvisGoals.openForm) window.JarvisGoals.openForm({ id: el.getAttribute("data-id") }); };
  A.acts["smart-plan"] = function (el) {
    const g = A.goals().filter(function (x) { return x.id === el.getAttribute("data-id"); })[0];
    if (g && window.JarvisAIUI && window.JarvisAIUI.planGoal) window.JarvisAIUI.planGoal(g);
    else A.notice("JARVIS isn't available right now. You can add quarterly goals yourself.", "");
  };
  A.acts["smart-addq"] = function (el) {
    const y = state.year, q = state.quarter;
    A.openNodeSheet({ type: "priority", year: y, quarter: q, smartGoalId: el.getAttribute("data-id") });
  };

  /* ---------------- acting: quarterly and monthly goals ---------------- */

  function firstSmartId() { const l = PX.smartGoals(A.goals(), today()).filter(function (x) { return !x.done; }); return l.length ? l[0].id : ""; }
  A.acts["q-nav"] = function (el) {
    let y = state.year, q = state.quarter + Number(el.getAttribute("data-dir"));
    if (q < 1) { q = 4; y--; } else if (q > 4) { q = 1; y++; }
    state.year = y; state.quarter = q; A.render();
  };
  A.acts["q-now"] = function () { state.year = Number(today().slice(0, 4)); state.quarter = PL.quarterOfDate(today()); A.render(); };
  A.acts["m-now"] = function () { state.month = today().slice(0, 7); state.year = Number(state.month.slice(0, 4)); A.render(); };
  A.acts["q-add"] = function (el) { A.openNodeSheet({ type: "priority", year: state.year, quarter: state.quarter, smartGoalId: el.getAttribute("data-linked") === "1" ? firstSmartId() : "" }); };
  A.acts["m-add"] = function (el) {
    const month = state.month;
    A.openNodeSheet({ type: "milestone", year: Number(month.slice(0, 4)), month: month, smartGoalId: el.getAttribute("data-linked") === "1" ? firstSmartId() : "" });
  };

  /* ---------------- acting: weekly goals ---------------- */

  function saveWeeks(r) {
    if (!r || !r.ok) { A.notice((r && r.error) || "That couldn't be saved.", ""); return false; }
    if (!store.replace("weeks", r.weeks)) { A.saveFailed(); return false; }
    return true;
  }
  function monthGoalChoices(ws) {
    const months = {}; months[PX.monthOf(ws)] = true; months[PX.monthOf(PL.addDays(ws, 6))] = true;
    const out = [["", "Not under a monthly goal"]];
    store.all("nodes").filter(function (n) { return n && !n.deletedAt && n.type === "milestone" && months[n.month] && n.status !== "dropped"; }).sort(function (a, b) { return a.month < b.month ? -1 : a.month > b.month ? 1 : (a.order || 0) - (b.order || 0); })
      .forEach(function (n) { out.push([n.id, n.title]); });
    return out;
  }
  // o: { id (to edit), weekStart, linked: preselect the first SMART goal }
  A.openWeekGoalSheet = function (o) {
    const ws = o.weekStart || weekStart(), cur = o.id ? PX.weekGoalsIn(store.all("weeks"), ws).filter(function (g) { return g.id === o.id; })[0] : null;
    if (o.id && !cur) { A.notice("That goal isn't there any more.", ""); return; }
    const goalId = cur ? cur.goalId || "" : (o.linked ? firstSmartId() : "");
    const parents = monthGoalChoices(ws), parentId = cur && cur.parentId && parents.some(function (p) { return p[0] === cur.parentId; }) ? cur.parentId : "";
    let body = A.fText("title", "What do you want to get done this week?", cur ? cur.title : "", { required: true, max: 140 });
    body += A.fSelect("goalId", "SMART goal it serves", A.smartChoices(goalId), goalId, { hint: "Pick one and this shows under SMART-linked. Leave it and, unless its monthly goal is SMART-linked, it is independent." });
    if (parents.length > 1) body += A.fSelect("parentId", "Part of this monthly goal", parents, parentId);
    body += A.fArea("steps", "Steps (one per line, optional)", cur ? (cur.steps || []).map(function (s) { return s.text; }).join("\n") : "", { rows: 4, max: 1200, placeholder: "Call the supplier\nApprove the sample" });
    A.openSheet({
      title: cur ? "Edit weekly goal" : "New weekly goal", body: body, submit: cur ? "Save" : "Add goal", focus: '[name="title"]',
      onSubmit: function (v) {
        const steps = String(v.steps || "").split(/\r?\n/);
        const ids = { now: Date.now(), makeId: function (p) { return core().uid(p); } };
        const weeks = store.all("weeks");
        const r = cur ? aA().editWeekGoal(weeks, ws, cur.id, { title: v.title, goalId: v.goalId || "", parentId: v.parentId || (cur.parentId && !parents.some(function (p) { return p[0] === cur.parentId; }) ? cur.parentId : ""), steps: steps }, ids)
          : aA().addWeekGoal(weeks, ws, v.title, Object.assign({ goalId: v.goalId || "", parentId: v.parentId || "", steps: steps }, ids));
        if (!r.ok) return { ok: false, errors: { title: r.error } };
        if (!store.replace("weeks", r.weeks)) return { ok: false, message: store.error() };
        A.say(cur ? "Saved" : "Added");
        return { ok: true };
      }
    });
  };
  A.acts["wg-add"] = function (el) { A.openWeekGoalSheet({ weekStart: weekStart(), linked: el.getAttribute("data-linked") === "1" }); };
  A.acts["wg-edit"] = function (el) { A.openWeekGoalSheet({ weekStart: weekStart(), id: el.getAttribute("data-id") }); };
  A.acts["wg-toggle"] = function (el) { if (saveWeeks(aA().setWeekGoalDone(store.all("weeks"), weekStart(), el.getAttribute("data-id"), el.checked, { now: Date.now() }))) A.render(); };
  A.acts["wg-step"] = function (el) { if (saveWeeks(aA().setWeekStepDone(store.all("weeks"), weekStart(), el.getAttribute("data-id"), el.getAttribute("data-step"), el.checked, { now: Date.now() }))) A.render(); };
  A.acts["wg-remove"] = function (el) {
    const id = el.getAttribute("data-id"), ws = weekStart(), before = store.all("weeks"), g = PX.weekGoalsIn(before, ws).filter(function (x) { return x.id === id; })[0];
    if (!g) return;
    if (!saveWeeks(aA().removeWeekGoal(before, ws, id, { now: Date.now() }))) return;
    A.notice("Removed “" + g.title + "”.", "Undo", function () { if (store.replace("weeks", before)) { A.say("Restored"); A.render(); } else A.saveFailed(); });
    A.render();
  };

  /* ---------------- acting: reviews ---------------- */

  A.acts["rv-more"] = function (el) { const k = el.getAttribute("data-k"); if (k === "daily") ui.moreDaily = !ui.moreDaily; else ui.moreWeekly = !ui.moreWeekly; A.render(); };
  // The same sheets the Planner uses for a day or a week it is not showing.
  A.acts["rv-write-day"] = function (el) { A.openDayReview(el.getAttribute("data-date") || today()); };
  A.acts["rv-write-week"] = function (el) { A.openWeekReview(el.getAttribute("data-week") || W.mondayOf(today())); };
  A.openDayReview = function (date) {
    const D = window.JarvisDayPlannerLogic, P = window.JarvisCalPlanner;
    if (!D || !P) { A.notice("The planner isn't available right now.", ""); return; }
    const v = D.view(store.all("days"), date);
    A.openSheet({
      title: "Review of " + dayShort(date), submit: "Save",
      body: A.fArea("reflection", "End-of-day reflection", v.reflection, { rows: 4, max: D.NOTE_MAX, placeholder: "What went well? What got in the way? What will you change tomorrow?" }) + A.fArea("notes", "Notes for the day", v.notes, { rows: 3, max: D.NOTE_MAX }),
      onSubmit: function (f) {
        const a = P.saveDay(date, { type: "reflection", text: f.reflection }, true);
        if (!a.ok) return { ok: false, message: a.error };
        const b = P.saveDay(date, { type: "notes", text: f.notes }, true);
        if (!b.ok) return { ok: false, message: b.error };
        A.say("Review saved");
        return { ok: true };
      }
    });
  };
  A.openWeekReview = function (ws) {
    const wk = W.weekOf(store.all("weeks"), ws), r = W.readWeek(wk || { weekStart: ws });
    A.openSheet({
      title: "Review of the week of " + A.fmtShort(ws), submit: "Save review",
      body: A.fArea("wins", "What did you accomplish?", r.wins, { rows: 3, max: 2000 }) + A.fArea("lessons", "What got in the way?", r.lessons, { rows: 3, max: 2000 }) +
        A.fArea("unfinished", "Which unfinished tasks matter most?", r.unfinished, { rows: 2, max: 2000 }) + A.fArea("onPriorities", "Did your time go to your priorities?", r.onPriorities, { rows: 2, max: 2000 }) +
        A.fArea("nextFocus", "What will you change next week?", r.nextFocus, { rows: 3, max: 2000 }),
      onSubmit: function (f) {
        const x = W.setWeek(store.all("weeks"), ws, { wins: f.wins, lessons: f.lessons, unfinished: f.unfinished, onPriorities: f.onPriorities, nextFocus: f.nextFocus, reviewedAt: Date.now() }, {});
        if (!x.ok || !store.replace("weeks", x.weeks)) return { ok: false, message: store.error() || x.error };
        A.say("Review saved");
        return { ok: true };
      }
    });
  };
})();
