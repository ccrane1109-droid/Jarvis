/* ==========================================================================
   JARVIS — SMART goals in the weekly review (Planning > Weekly).

   The weekly review asks four more questions when you have SMART goals, once for all of them:
     What progress did I make toward my SMART goals?   What prevented me from progressing?
     What should I prioritize next week?               Do any goals or deadlines need adjusting?  (and which)
   The answers are kept with the week (jarvisPlanWeeks[].smartReview), and each SMART goal that had started keeps a copy in its own review history with where
   it stood. Only a goal you tick as needing an adjustment gets one suggested on its dashboard; nothing about a goal or its plan changes by itself.

     JarvisSmartReview.html(weekStart, saved)    the form fields (empty when there are no SMART goals)
     JarvisSmartReview.read(form)                -> { progress, blocked, next, adjust, goals } | null
     JarvisSmartReview.record(weekStart, values) writes the per-goal review entries
   ========================================================================== */

(function () {
  "use strict";

  const SP = window.JarvisSmartProgress, GL = window.JarvisGoalsLogic;
  if (!SP || !GL) return;

  function core() { return window.JarvisCore; }
  function esc(s) { return core().escapeHtml(s); }
  function H() { return window.JarvisHabits && window.JarvisHabits.getGoals ? window.JarvisHabits : null; }
  function today() { return core().todayISODate(); }
  function goals(weekStart) { const h = H(); return h ? SP.weeklyGoals(h.getGoals(), weekStart) : []; }
  const Q = SP.REVIEW_QUESTIONS.weekly;

  function html(weekStart, saved) {
    const list = goals(weekStart), h = H(), tk = h && h.getTasks ? h.getTasks() : [], sv = saved || {}, picked = {};
    (Array.isArray(sv.goals) ? sv.goals : []).forEach(function (id) { picked[id] = true; });
    if (!list.length) return "";
    const lines = list.map(function (g) {
      const st = SP.status(g, tk, today()), p = GL.progress(g, tk), next = SP.nextActions(g, tk, today(), 1)[0];
      return '<li><strong>' + esc(g.name) + '</strong> <span class="sp-dim">' + p.pct + '% · ' + esc(st.label) + (next ? ' · Next: ' + esc(next.text) : "") + '</span></li>';
    }).join("");
    return '<fieldset class="pw-smart"><legend>Your SMART goals</legend><p class="field-hint">Where each one stands now. These answers are kept with this week and with each goal.</p><ul class="sp-sublist">' + lines + '</ul>' +
      Q.map(function (q) { return '<div class="form-row"><label for="sr_' + q[0] + '">' + esc(q[1]) + '</label><textarea id="sr_' + q[0] + '" name="sr_' + q[0] + '" rows="2" maxlength="600">' + esc(sv[q[0]] || "") + '</textarea></div>'; }).join("") +
      '<div class="form-row" role="group" aria-labelledby="sr_which"><span id="sr_which" class="pw-smart-which">Which goal or deadline needs adjusting? (optional)</span>' + list.map(function (g, i) {
        return '<label class="pw-smart-pick"><input type="checkbox" name="sr_goal" value="' + esc(g.id) + '"' + (picked[g.id] ? " checked" : "") + '> <span>' + esc(g.name) + '</span></label>';
      }).join("") + '<p class="field-hint">A goal you tick gets a suggested adjustment on its dashboard. Nothing changes until you approve it there.</p></div></fieldset>';
  }
  function read(form) {
    if (!form || !form.querySelector('[name="sr_progress"]')) return null;
    const v = function (n) { const e = form.querySelector('[name="sr_' + n + '"]'); return e ? e.value : ""; };
    return { progress: v("progress"), blocked: v("blocked"), next: v("next"), adjust: v("adjust"), goals: Array.prototype.map.call(form.querySelectorAll('input[name="sr_goal"]:checked'), function (e) { return e.value; }) };
  }
  function record(weekStart, values) {
    const h = H(); if (!h || !values) return false;
    const r = SP.applyWeekly(h.getGoals(), weekStart, { progress: values.progress, blocked: values.blocked, next: values.next, adjust: values.adjust }, values.goals, { now: Date.now(), today: today(), makeId: function (p) { return core().uid(p); } }, h.getTasks ? h.getTasks() : []);
    return r.count ? h.commitGoals(r.goals) !== false : true;
  }
  // The answers of a saved week, for the past reviews list. -> [[label, text]]
  function parts(w) {
    const s = w && w.smartReview; if (!s) return [];
    const out = Q.map(function (q) { return [q[1], s[q[0]]]; }).filter(function (x) { return x[1]; });
    if (s.goals && s.goals.length) { const h = H(), by = {}; (h ? h.getGoals() : []).forEach(function (g) { by[g.id] = g.name; }); out.push(["Needs adjusting", s.goals.map(function (id) { return by[id] || "a goal that was removed"; }).join(", ")]); }
    return out;
  }

  window.JarvisSmartReview = { html: html, read: read, record: record, parts: parts };
})();
