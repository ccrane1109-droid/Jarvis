/* ==========================================================================
   JARVIS — Goals: the page.

   One page, six sections, always in this order:

     1  Vision Board               (the card at the top of the screen: vision-ui.js)
     2  1–5 Year SMART Goals       your goals, each with how far along it is, what is under it, and what is linked to it (goals-ui.js draws the list)
     3  Yearly Goals               a year at a time
     4  Quarterly Goals            a quarter at a time
     5  Monthly Goals              a month at a time
     6  Weekly Goals               a week at a time

   Yearly, quarterly, monthly and weekly goals each come in two categories: SMART-linked (they can be traced to one of your SMART goals, so they
   count toward it) and independent (they can't). Which is which is worked out, never typed: see planner-logic.js. A goal you add picks its
   category with the "SMART goal it serves" choice in its form. Every goal says what it is part of and how far along it is.

   Nothing is copied. The cards are the plan's own (plan-ui.js), the SMART goals are your goals (goals-ui.js, kept in jarvisGoals), the weekly
   goals are kept inside each week's record. The daily and weekly reviews are written in Planning. This file only arranges and acts.
   ========================================================================== */

(function () {
  "use strict";

  const A = window.JarvisPlanApp, PX = window.JarvisPlannerLogic;
  if (!A || !PX) return;
  const PL = A.PL, W = window.JarvisPlanWeekLogic, store = A.store, esc = A.esc, state = A.state;

  function GL() { return window.JarvisGoalsLogic; }
  function aA() { return window.JarvisAiApply; }
  function core() { return window.JarvisCore; }
  function today() { return store.today(); }
  function weekStart() { if (!state.week) state.week = W.mondayOf(today()); return state.week; }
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
    const linked = lists.linked.length ? '<div class="sp-stack">' + lists.linked.map(function (x) { return draw(x.item, x.smartId); }).join("") + '</div>' : '<p class="sp-dim">' + (canLink ? "Nothing here is linked to a SMART goal yet." : "You have no goals yet. Add one above, then link goals to it.") + '</p>';
    const indep = lists.independent.length ? '<div class="sp-stack">' + lists.independent.map(function (x) { return draw(x, ""); }).join("") + '</div>' : '<p class="sp-dim">No individual ' + esc(o.word) + ' yet.</p>';
    return '<div class="sp-cats">' +
      catHtml("spc_" + key + "_l", "SMART-linked", lists.linked.length, linked, canLink ? '<button type="button" class="btn btn-secondary sp-cat-add" data-act="' + o.addAct + '" data-linked="1">+ Add SMART-linked ' + esc(o.word) + '</button>' : "", 4) +
      catHtml("spc_" + key + "_i", "Individual", lists.independent.length, indep, '<button type="button" class="btn btn-secondary sp-cat-add" data-act="' + o.addAct + '" data-linked="0">+ Add individual ' + esc(o.word) + '</button>', 4) + '</div>';
  }

  // The Goal Dashboard: where everything stands (goal-overview-ui.js).
  function overviewSection() { return window.JarvisGoalDashboard ? window.JarvisGoalDashboard.sectionHtml() : ""; }

  /* ---------------- 2 · 1–5 Year SMART Goals ---------------- */

  function aiOn() { const u = window.JarvisAIUI; return !!(u && u.available && u.available()); }
  // The list itself is the goals list (goals-ui.js), drawn into #gdRoot after this page is on screen (see `after` below).
  function smartSection(c) {
    const open = c.smartList.filter(function (x) { return !x.done; }), done = c.smartList.filter(function (x) { return x.done; });
    let b = '<div id="gdRoot"></div>';
    const yrs = A.yearViews ? A.yearViews.sections() : "";
    if (yrs) b += A.section("s-years", "Yearly objectives, themes and money", yrs, { open: false, summary: A.yearViews.summary() });
    return A.section("s-smart", "Ultimate Goals (1–5 Years)", b, { open: true, summary: A.plural(open.length, "goal") + (done.length ? " · " + done.length + " finished" : "") });
  }

  /* ---------------- 3 · yearly goals ---------------- */

  // A year's objectives, in the same two categories as the quarters below it. The year-by-year roadmap (themes, money, what feeds each objective) stays under
  // the SMART goals above; this is the list you add to and tick off.
  function yearSection(c) {
    const m = A.model(), thisYear = Number(today().slice(0, 4));
    if (!state.goalYear) state.goalYear = thisYear;
    const y = state.goalYear, list = m.objectivesOf(y), live = list.filter(function (n) { return n.status !== "dropped"; });
    const lists = PX.splitBySmart(list, function (n) { return nodeSmartId(c, n); });
    let b = stepper(String(y), "y-nav", "Previous year", "Next year", y === thisYear ? "" : '<div class="sp-head-btns"><button type="button" class="btn btn-secondary" data-act="y-now">This year</button></div>');
    b += categoriesHtml("y", lists, function (n, sid) { return A.nodeCard(n, { parentLine: true, smartName: smartNameOf(c, sid) }); }, { canLink: c.smartList.some(function (x) { return !x.done; }), word: "yearly goal", addAct: "y-add" });
    return A.section("s-yearly", "Annual Milestones", b, { open: true, summary: y + " · " + A.plural(live.length, "goal") });
  }

  /* ---------------- 4 · quarterly goals ---------------- */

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
    return A.section("s-quarterly", "Quarterly Goals", b, { open: true, summary: "Q" + q + " " + y + " · " + A.plural(live.length, "goal") });
  }

  /* ---------------- 5 · monthly goals ---------------- */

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
    return A.section("s-monthly", "Monthly Goals", b, { open: true, summary: A.monthLabel(mk) + " · " + A.plural(live.length, "goal") });
  }

  /* ---------------- 6 · weekly goals ---------------- */

  // How far along a weekly goal is: its steps ticked, or done / not done when it has none.
  function wgProgress(g) {
    const steps = Array.isArray(g.steps) ? g.steps : [], n = steps.filter(function (x) { return x && x.done; }).length, pct = PX.weekGoalPct(g);
    return '<span class="sp-card-parent sp-wg-pct">' + (steps.length ? n + " of " + steps.length + (steps.length === 1 ? " step" : " steps") + " · " : "") + pct + "%</span>";
  }
  function weekGoalHtml(c, g, sid) {
    const parent = g.parentId ? (c.nmap[g.parentId] ? c.nmap[g.parentId].title : (c.wmap[g.parentId] ? c.wmap[g.parentId].title : "")) : "";
    const steps = Array.isArray(g.steps) ? g.steps : [];
    return '<li class="sp-wg' + (g.done ? " is-done" : "") + '" data-wg="' + esc(g.id) + '"><label class="sp-wg-main"><input type="checkbox" data-act="wg-toggle" data-id="' + esc(g.id) + '"' + (g.done ? " checked" : "") + '> <span class="sp-wg-t">' + esc(g.title) + '</span>' + (g.ai ? (g.ai.src === "rules" ? ' <span class="vb-ai" title="Made by the JARVIS planner">planner</span>' : ' <span class="vb-ai" title="Made with JARVIS AI">AI</span>') : "") + (g.locked ? ' <span class="vb-ai" title="Locked: JARVIS will not change it">Locked</span>' : "") + '</label>' + wgProgress(g) +
      (parent ? '<span class="sp-card-parent">Part of: ' + esc(parent) + '</span>' : "") + (sid ? '<span class="sp-card-parent">SMART goal: ' + esc(smartNameOf(c, sid)) + '</span>' : "") +
      (steps.length ? '<ul class="sp-wg-steps">' + steps.map(function (s) { return '<li><label class="sp-wg-step"><input type="checkbox" data-act="wg-step" data-id="' + esc(g.id) + '" data-step="' + esc(s.id) + '"' + (s.done ? " checked" : "") + '> <span class="' + (s.done ? "sp-wg-done" : "") + '">' + esc(s.text) + '</span></label></li>'; }).join("") + '</ul>' : "") +
      '<span class="sp-wg-acts"><button type="button" class="btn btn-secondary" data-act="wg-edit" data-id="' + esc(g.id) + '" aria-label="Edit weekly goal: ' + esc(g.title) + '">Edit</button><button type="button" class="btn btn-secondary" data-act="wg-remove" data-id="' + esc(g.id) + '" aria-label="Remove weekly goal: ' + esc(g.title) + '">Remove</button></span></li>';
  }
  // The two categories of weekly goals for the week shown (the Planner's Weekly tab draws the same block, one heading level down: lv 3).
  function weekGoalsBlock(c, lv) {
    const ws = weekStart(), list = PX.weekGoalsIn(c.weeks, ws);
    const lists = PX.splitBySmart(list, function (g) { return PX.smartIdOfWeekGoal(g, c.nmap, c.smartSet, c.wmap); });
    const canLink = c.smartList.some(function (x) { return !x.done; });
    const linked = lists.linked.length ? '<ul class="sp-wglist">' + lists.linked.map(function (x) { return weekGoalHtml(c, x.item, x.smartId); }).join("") + '</ul>' : '<p class="sp-dim">' + (c.smartList.length ? "Nothing here is linked to a SMART goal yet." : "You have no goals yet. Add one in Goals, then link goals to it.") + '</p>';
    const indep = lists.independent.length ? '<ul class="sp-wglist">' + lists.independent.map(function (g) { return weekGoalHtml(c, g, ""); }).join("") + '</ul>' : '<p class="sp-dim">No individual weekly goals yet.</p>';
    return '<div class="sp-cats">' +
      catHtml("spc_w_l", "SMART-linked", lists.linked.length, linked, canLink ? '<button type="button" class="btn btn-secondary sp-cat-add" data-act="wg-add" data-linked="1">+ Add SMART-linked weekly goal</button>' : "", lv || 4) +
      catHtml("spc_w_i", "Individual", lists.independent.length, indep, '<button type="button" class="btn btn-secondary sp-cat-add" data-act="wg-add" data-linked="0">+ Add individual weekly goal</button>', lv || 4) + '</div>';
  }
  A.weekGoalsBlock = function (lv) { return weekGoalsBlock(gather(), lv); };
  function weekSection(c) {
    const ws = weekStart(), list = PX.weekGoalsIn(c.weeks, ws), isThis = ws === W.mondayOf(today());
    let b = stepper(weekWords(ws), "week-nav", "Previous week", "Next week", isThis ? "" : '<div class="sp-head-btns"><button type="button" class="btn btn-secondary" data-act="week-today">This week</button></div>');
    b += weekGoalsBlock(c);
    const done = list.filter(function (g) { return g.done; }).length;
    return A.section("s-weekly", "Weekly Goals", b, { open: true, summary: weekWords(ws) + " \u00b7 " + (list.length ? done + " of " + list.length + " done" : "none yet") });
  }

  /* ---------------- the page ---------------- */

  A.register("goals", {
    html: function () {
      const c = gather();
      return '<h2 class="visually-hidden" data-focus-top>Goals</h2>' + overviewSection() + smartSection(c) + yearSection(c) + quarterSection(c) + monthSection(c) + weekSection(c);
    },
    after: function () {
      if (window.JarvisGoals && window.JarvisGoals.render) window.JarvisGoals.render();
      const id = state.focusSec;
      if (!id) return;
      state.focusSec = "";
      const sec = document.querySelector('#spView [data-sec="' + id + '"]');
      if (sec && sec.scrollIntoView) sec.scrollIntoView({ block: "start" });
    }
  });

  /* ---------------- acting: SMART goals ---------------- */

  A.acts["go-goals"] = function () { A.go("goals"); };
  A.acts["smart-jump"] = function (el) { A.go(el.getAttribute("data-to")); };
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
  A.acts["y-nav"] = function (el) { state.goalYear = (state.goalYear || Number(today().slice(0, 4))) + Number(el.getAttribute("data-dir")); A.render(); };
  A.acts["y-now"] = function () { state.goalYear = Number(today().slice(0, 4)); A.render(); };
  A.acts["y-add"] = function (el) { A.openNodeSheet({ type: "objective", year: state.goalYear || Number(today().slice(0, 4)), smartGoalId: el.getAttribute("data-linked") === "1" ? firstSmartId() : "" }); };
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

})();
