/* ==========================================================================
   JARVIS — Goals: the Goal Dashboard (the section at the top of Planning › Goals) and the "toward your goals" lines of the daily review.
   The rules are in goal-overview-logic.js; everything shown is worked out from your goals and plan, nothing is stored here.

   Beside the overall progress it shows your Vision Board's first picture, so the future you want and how far along you are are on one screen.
   ========================================================================== */

(function () {
  "use strict";

  const A = window.JarvisPlanApp, O = window.JarvisGoalOverview;
  if (!A || !O) return;
  const esc = A.esc, store = A.store;

  function today() { return store.today(); }
  function fs(d) { return d ? new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : ""; }
  function bar(pct, label) { return A.bar ? A.bar(pct, label, "") : ""; }
  function compute() {
    const m = A.model(), PXl = window.JarvisPlannerLogic;
    return O.overview(A.goals(), { nodes: store.all("nodes"), weeks: store.all("weeks"), tasks: A.tasks() }, today(), {
      nodeProgress: function (id) { try { const p = m.progress(id); return p && typeof p.pct === "number" ? p.pct : null; } catch (e) { return null; } },
      weekGoalPct: function (g) { return PXl && PXl.weekGoalPct ? PXl.weekGoalPct(g) : (g.done ? 100 : 0); }
    });
  }
  function chip(text, cls) { return '<span class="ov-chip' + (cls ? " " + cls : "") + '">' + esc(text) + '</span>'; }
  function open(g) { return '<button type="button" class="gd-link" data-act="ov-open" data-id="' + esc(g.goalId || g.id) + '" aria-label="Open ' + esc(g.goalName || g.name) + '">Open</button>'; }
  function pctText(p) { return p === null || p === undefined ? '<span class="sp-dim">no progress yet</span>' : p + "%"; }

  function goalRow(r) {
    return '<li class="ov-goal is-' + esc(r.state) + '"><div class="ov-gtop"><strong class="ov-gname">' + esc(r.name) + '</strong><span class="ov-gpct">' + r.pct + '%</span></div>' + bar(r.pct, r.name + " progress") +
      '<div class="ov-gmeta"><span class="ov-state">' + esc(r.label) + '</span><span>' + esc(r.timeLeft) + '</span>' + (r.category ? '<span>' + esc(r.category) + '</span>' : "") + open(r) + '</div>' + (r.reason && r.state !== "done" ? '<p class="ov-why">' + esc(r.reason) + '</p>' : "") + '</li>';
  }
  function levelList(items, empty) {
    if (!items.length) return '<p class="sp-dim">' + esc(empty) + '</p>';
    return '<ul class="ov-list">' + items.map(function (n) {
      return '<li class="' + (n.done ? "is-done" : "") + '"><span class="ov-t">' + esc(n.title) + '</span><span class="ov-m">' + (n.done ? "Done" : pctText(n.pct)) + (n.due ? " · by " + esc(fs(n.due)) : "") + '</span>' + (n.linked ? '<span class="ov-serves">Serves: ' + esc(n.goalName) + '</span>' : '<span class="ov-serves is-indiv">Individual goal</span>') + '</li>';
    }).join("") + '</ul>';
  }
  function weekList(items) {
    if (!items.length) return '<p class="sp-dim">No weekly goals this week yet.</p>';
    return '<ul class="ov-list">' + items.map(function (n) {
      return '<li class="' + (n.done ? "is-done" : "") + '"><span class="ov-t">' + (n.done ? "&#10003; " : "") + esc(n.title) + '</span><span class="ov-m">' + (n.done ? "Done" : n.pct ? n.pct + "%" : "Not done") + '</span>' + (n.linked ? '<span class="ov-serves">Serves: ' + esc(n.goalName) + '</span>' : '<span class="ov-serves is-indiv">Individual goal</span>') + '</li>';
    }).join("") + '</ul>';
  }

  // The section for the Goals page.
  function sectionHtml() {
    let ov;
    try { ov = compute(); } catch (e) { return ""; }
    const V = window.JarvisVision, pic = V && V.primary ? V.primary() : null, c = ov.overall.counts;
    if (!ov.overall.open && !c.done) return "";
    const hero = '<div class="ov-hero">' + (pic && pic.src ? '<img class="ov-pic" src="' + esc(pic.src) + '" alt="' + esc(pic.label) + '">' : "") + '<div class="ov-main">' +
      (ov.overall.pct === null ? '<p class="sp-dim">Every goal is finished.</p>' : '<div class="ov-pct" aria-label="' + ov.overall.pct + ' percent overall">' + ov.overall.pct + '<small>%</small></div><p class="ov-sub">overall progress across ' + A.plural(ov.overall.open, "open goal") + '</p>' + bar(ov.overall.pct, "Overall progress")) +
      '<div class="ov-chips">' + (c.ahead + c.ontrack ? chip((c.ahead + c.ontrack) + " on track", "is-ok") : "") + (c.behind ? chip(c.behind + " falling behind", "is-bad") : "") + (c.review ? chip(c.review + " need a review", "is-warn") : "") + (c.notstarted ? chip(c.notstarted + " not started") : "") + (c.done ? chip(c.done + " finished") : "") + '</div></div></div>';
    const behind = ov.behind.length ? '<h4 class="sp-h4">Falling behind</h4><ul class="ov-goals">' + ov.behind.map(goalRow).join("") + '</ul>' : "";
    const on = ov.onTrack.length ? '<h4 class="sp-h4">On track</h4><ul class="ov-goals">' + ov.onTrack.map(goalRow).join("") + '</ul>' : "";
    const other = ov.goals.filter(function (r) { return r.state === "notstarted"; });
    const ms = ov.milestones.length ? '<ul class="ov-list">' + ov.milestones.map(function (m) { return '<li class="' + (m.overdue ? "is-late" : "") + '"><span class="ov-t">' + esc(m.text) + '</span><span class="ov-m">' + (m.overdue ? "Overdue · " : "") + esc(fs(m.due)) + '</span><span class="ov-serves">' + esc(m.goalName) + '</span></li>'; }).join("") + '</ul>' : '<p class="sp-dim">No dated checkpoints are coming up.</p>';
    const next = ov.next.length ? '<ul class="ov-list ov-next">' + ov.next.map(function (n) { return '<li><span class="ov-t">' + esc(n.text) + '</span><span class="ov-serves">' + esc(n.goalName) + '</span><span class="ov-why">' + esc(n.why) + '</span>' + open(n) + '</li>'; }).join("") + '</ul>' : '<p class="sp-dim">Nothing is waiting on you right now.</p>';
    const body = hero + behind + on + (other.length ? '<h4 class="sp-h4">Not started yet</h4><ul class="ov-goals">' + other.map(goalRow).join("") + '</ul>' : "") +
      '<h4 class="sp-h4">Upcoming milestones</h4>' + ms +
      '<h4 class="sp-h4">Quarterly goals · ' + esc(ov.quarterLabel) + '</h4>' + levelList(ov.quarter, "No quarterly goals this quarter yet.") +
      '<h4 class="sp-h4">This month’s priorities</h4>' + levelList(ov.month, "No monthly goals this month yet.") +
      '<h4 class="sp-h4">This week’s priorities</h4>' + weekList(ov.week) +
      '<h4 class="sp-h4">Recommended next actions</h4>' + next;
    return A.section("s-overview", "Goal Dashboard", body, { open: true, summary: ov.overall.pct === null ? "all finished" : ov.overall.pct + "% overall" + (c.behind ? " · " + c.behind + " falling behind" : "") });
  }

  // For the daily review: what moved toward your goals on that day. Empty when nothing did (it says so: nothing is made up).
  function dayHtml(date) {
    let d; try { d = O.day(A.goals(), A.tasks(), date); } catch (e) { return ""; }
    if (!A.goals().length) return "";
    const rows = d.tasks.map(function (t) { return '<li><span class="ov-t">&#10003; ' + esc(t.text) + '</span><span class="ov-serves">' + esc(t.goalName) + '</span></li>'; }).concat(d.moves.map(function (m) { return '<li><span class="ov-t">' + esc(m.text) + '</span><span class="ov-serves">' + esc(m.goalName) + (m.pct !== null ? " · " + m.pct + "%" : "") + '</span></li>'; }));
    return '<section class="ov-day" aria-labelledby="ovDayH"><h3 class="sp-h4" id="ovDayH">Toward your goals</h3>' + (rows.length ? '<ul class="ov-list">' + rows.join("") + '</ul>' : '<p class="sp-dim">Nothing was finished toward a goal on this day.</p>') + '</section>';
  }

  A.acts["ov-open"] = function (el) {
    const id = el.getAttribute("data-id"), g = A.goals().filter(function (x) { return x.id === id; })[0];
    if (!g) return;
    if (g.framework && window.JarvisSmartDash) window.JarvisSmartDash.open(id); else if (window.JarvisGoals && window.JarvisGoals.show) window.JarvisGoals.show(id);
  };

  // The dashboard follows your goals, tasks, habits and workouts: when one changes while Goals is on screen, the page is drawn again (once, shortly after).
  let timer = 0;
  function soon() {
    if (timer) return;
    timer = window.setTimeout(function () {
      timer = 0;
      const p = document.getElementById("panel-goals");
      if (p && p.classList.contains("active") && !document.querySelector(".sp-sheet-overlay") && A.render) A.render();
    }, 250);
  }
  ["jarvis-goals-changed", "jarvis-tasks-changed", "jarvis-habits-changed", "jarvis-workout-changed"].forEach(function (ev) { document.addEventListener(ev, soon); });

  window.JarvisGoalDashboard = { sectionHtml: sectionHtml, dayHtml: dayHtml };
})();
