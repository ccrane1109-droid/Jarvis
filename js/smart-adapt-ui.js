/* ==========================================================================
   JARVIS — SMART goals: the "Suggested adjustments" card of the dashboard (the rules are in smart-adapt-logic.js).

   Each suggestion says what was noticed, why it is suggested and what approving it would do. Dates the rules can't know are empty fields (or filled in and
   marked as an assumption) for you to change. Nothing changes until you press the approve button; "Not now" hides it; every approval offers Undo.

     JarvisSmartAdapt.html(goal, state)       the card's body (empty when there is nothing to suggest)
     JarvisSmartAdapt.onAct(act, el, goal)    handles the card's buttons (called by the dashboard); true when it was one of them
     JarvisSmartAdapt.count(goal)             how many suggestions are waiting (for a badge on the goal's card)
   ========================================================================== */

(function () {
  "use strict";

  const AL = window.JarvisSmartAdaptLogic;
  if (!AL) return;

  function core() { return window.JarvisCore; }
  function esc(s) { return core().escapeHtml(s); }
  function H() { return window.JarvisHabits && window.JarvisHabits.getGoals ? window.JarvisHabits : null; }
  function G() { return window.JarvisGoals || null; }
  function P() { return window.JarvisGoalPlan || null; }
  function today() { return core().todayISODate(); }
  function store() { const S = window.JarvisPlanStore; if (S && S.init) S.init(); return S || null; }
  function goals() { const h = H(); return h ? h.getGoals() : []; }
  function tasks() { const h = H(); return h && h.getTasks ? h.getTasks() : []; }
  function stateNow() { const S = store(); return { nodes: S ? S.all("nodes") : [], weeks: S ? S.all("weeks") : [], tasks: tasks() }; }
  function opts() { const p = P(); return { free: p && p.freeMap ? p.freeMap() || undefined : undefined, days: p && p.days ? p.days() : undefined }; }
  function ctx() { return { now: Date.now(), today: today(), makeId: function (p) { return core().uid(p); } }; }
  function redraw() { const x = G(); if (x && x.render) x.render(); }
  function say(t) { const x = G(); if (x && x.say) x.say(t); }
  function notice(t, l, f) { const x = G(); if (x && x.notice) x.notice(t, l, f); else core().showToast(t); }
  function find(g, id) { return AL.suggest(g, stateNow(), today(), Object.assign({ all: true }, opts())).filter(function (s) { return s.id === id; })[0] || null; }

  function field(s, f, i) {
    const id = "sdf_" + i + "_" + f.name, hint = f.hint ? '<span class="field-hint" id="' + id + '_h">' + esc(f.hint) + '</span>' : "", d = f.hint ? ' aria-describedby="' + id + '_h"' : "";
    if (f.type === "select") return '<div class="sd-f"><label for="' + id + '">' + esc(f.label) + '</label><select id="' + id + '" data-sf="' + esc(f.name) + '"' + d + '>' + (f.options || []).map(function (o) { return '<option value="' + esc(o.value) + '"' + (o.value === f.value ? " selected" : "") + '>' + esc(o.label) + '</option>'; }).join("") + '</select>' + hint + '</div>';
    return '<div class="sd-f"><label for="' + id + '">' + esc(f.label) + '</label><input type="date" id="' + id + '" data-sf="' + esc(f.name) + '" value="' + esc(f.value || "") + '" min="' + esc(today()) + '"' + d + '>' + hint + '</div>';
  }
  function one(s, i) {
    return '<li class="sd-s is-' + esc(s.tone) + '" data-sug-id="' + esc(s.id) + '"><strong class="sd-s-h">' + esc(s.title) + '</strong><p class="sd-s-why">' + esc(s.why) + '</p>' +
      (s.assumed ? '<p class="sd-s-assume"><span class="sd-chip is-warn">Assumption</span> ' + esc(s.assumed) + '</p>' : "") +
      (s.effects.length ? '<div class="sd-s-fx"><span class="sd-dim">If you approve:</span><ul>' + s.effects.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join("") + '</ul></div>' : "") +
      s.fields.map(function (f) { return field(s, f, i); }).join("") +
      '<p class="sd-s-err field-error" role="alert" hidden></p>' +
      '<div class="sd-s-act"><button type="button" class="btn btn-primary" data-sd="sug-apply" data-sug="' + esc(s.id) + '">' + esc(s.applyLabel) + '</button><button type="button" class="btn btn-secondary" data-sd="sug-dismiss" data-sug="' + esc(s.id) + '">Not now</button></div></li>';
  }
  function html(g, state) {
    const list = AL.suggest(g, state || stateNow(), today(), opts()), hidden = (Array.isArray(g.dismissed) ? g.dismissed : []).length;
    if (!list.length) return "";
    return '<p class="sd-dim">Jarvis never changes an approved goal or plan by itself. Each of these is a suggestion with its reason: approve it, or leave it.</p><ul class="sd-sug">' + list.map(one).join("") + '</ul>' +
      (hidden ? '<button type="button" class="gd-link" data-sd="sug-restore">Show the ones I dismissed</button>' : "");
  }
  function count(g) { try { return AL.suggest(g, stateNow(), today(), opts()).length; } catch (e) { return 0; } }

  // Writes the lists a suggestion changed. All or nothing: if one cannot be saved, the others are put back.
  function commit(r) {
    const h = H(), S = store(); if (!h) return false;
    const prev = { goals: goals(), tasks: tasks(), nodes: S ? S.all("nodes") : [], weeks: S ? S.all("weeks") : [] };
    const undo = function () {
      if (S) { S.replace("nodes", prev.nodes); S.replace("weeks", prev.weeks); }
      h.commitTasks(prev.tasks); return h.commitGoals(prev.goals) !== false;
    };
    try {
      if (r.state && r.state.tasks) h.commitTasks(r.state.tasks);
      if (r.state && r.state.nodes && S && !S.replace("nodes", r.state.nodes)) throw new Error("nodes");
      if (r.state && r.state.weeks && S && !S.replace("weeks", r.state.weeks)) throw new Error("weeks");
      if (h.commitGoals(r.goals) === false) throw new Error("goals");
    } catch (e) { undo(); return false; }
    return undo;
  }
  function values(li) { const v = {}; li.querySelectorAll("[data-sf]").forEach(function (el) { v[el.getAttribute("data-sf")] = el.value; }); return v; }

  function onAct(act, el, g) {
    if (act === "sug-restore") { const r = AL.restore(goals(), g.id, ctx()); const h = H(); if (r.ok && h && h.commitGoals(r.goals) !== false) { redraw(); say("Dismissed suggestions are back."); } return true; }
    if (act !== "sug-apply" && act !== "sug-dismiss") return false;
    const li = el.closest("[data-sug-id]"), id = el.getAttribute("data-sug"), h = H();
    if (!li || !h) return true;
    if (act === "sug-dismiss") {
      const prev = goals(), r = AL.dismiss(prev, g.id, id, ctx());
      if (r.ok && h.commitGoals(r.goals) !== false) { redraw(); say("Dismissed."); notice("Dismissed. Nothing was changed.", "Undo", function () { if (h.commitGoals(prev) !== false) { redraw(); say("Back again."); } }); }
      return true;
    }
    const err = li.querySelector(".sd-s-err"), show = function (m) { if (err) { err.textContent = m; err.hidden = !m; } const bad = li.querySelector("[data-sf]"); if (m && bad) bad.focus(); };
    const r = AL.apply(goals(), g.id, id, values(li), stateNow(), today(), ctx(), opts());
    if (!r.ok) { show(r.error || "That couldn't be applied."); return true; }
    if (r.open) { if (window.JarvisSmartWizard) window.JarvisSmartWizard.open({ goalId: g.id, step: r.open }); return true; }
    const undo = commit(r);
    if (!undo) { show("The browser would not save that, so nothing was changed."); return true; }
    redraw(); say(r.summary);
    notice(r.summary, "Undo", function () { if (undo()) { redraw(); say("Undone."); } });
    const pl = P(); if (pl && pl.afterProgress) pl.afterProgress(g.id);
    return true;
  }

  window.JarvisSmartAdapt = { html: html, onAct: onAct, count: count };
})();
