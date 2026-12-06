/* ==========================================================================
   JARVIS — AI planning: the review screen. Every proposal from the AI is shown here before anything changes.

   You see one plain row per change (what it would do, what it belongs to, why), tick the ones you want, edit a title, date or time,
   regenerate the whole proposal, or say "Not now". Changes that touch something you already decided (a deadline, a status) are
   switched off until you switch them on, a task you locked can't be moved, and anything you already have is shown as "Already have it"
   and left off. Applying is all-or-nothing, and the result screen has Undo.
   ========================================================================== */

(function () {
  "use strict";

  const S = window.JarvisAiSchemas, A = window.JarvisAiApply;

  let cur = null;      // { run, ops, rows, picked: {i: true}, editing: -1, done: null, opts }

  function app() { return window.JarvisPlanApp || null; }
  function core() { return window.JarvisCore; }
  function esc(s) { return core().escapeHtml(s); }
  function ai() { return window.JarvisAI; }

  const TITLES = { smart_goal: "Your SMART goal", breakdown: "Plan for your goal", rolling: "Plan for your goal", replan: "Adjust your plan", monthly: "Monthly plan", weekly: "Weekly plan", daily: "Plan for the day", reschedule: "Missed tasks", review: "What your review shows", progress: "How your goals are going", assistant: "Suggested changes" };
  const ASSESS_LABEL = { on_track: "On track", at_risk: "At risk", behind: "Behind", not_enough_data: "Not enough data" };
  const INSIGHT_LABEL = { win: "Went well", challenge: "Was hard", pattern: "Pattern", suggestion: "Suggestion" };

  function titleFor(run) {
    const i = run.input || {};
    if (run.kind === "monthly") return "Monthly plan · " + monthName(i.month || (run.today || "").slice(0, 7));
    if (run.kind === "weekly") return "Weekly plan";
    if (run.kind === "daily") return "Plan for " + shortDate(i.date || run.today);
    return TITLES[run.kind] || "Proposal";
  }
  function monthName(m) { return /^\d{4}-\d{2}$/.test(m || "") ? new Date(m + "-15T12:00:00Z").toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }) : ""; }
  function shortDate(d) { return /^\d{4}-\d{2}-\d{2}$/.test(d || "") ? new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }) : ""; }

  /* ---------------- drawing ---------------- */

  function extrasHtml(r) {
    let h = "";
    if (r.roadmap && r.roadmap.length) h += '<section class="ai-sec"><h3 class="ai-h">Roadmap</h3><ol class="ai-road">' + r.roadmap.map(function (x) { return '<li><strong>' + esc(x.label) + '</strong> <span class="ai-dim">' + esc(x.period) + '</span><br>' + esc(x.outcome) + '</li>'; }).join("") + '</ol><p class="ai-dim">Later periods become plan items when they come near.</p></section>';
    if (r.priorities && r.priorities.length) h += '<section class="ai-sec"><h3 class="ai-h">Priorities</h3><ol class="ai-prio">' + r.priorities.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join("") + '</ol></section>';
    if (r.insights && r.insights.length) h += '<section class="ai-sec"><h3 class="ai-h">What I noticed</h3><ul class="ai-ins">' + r.insights.map(function (x, i) {
      return '<li><span class="ai-chip ai-chip-' + esc(x.kind) + '">' + esc(INSIGHT_LABEL[x.kind] || x.kind) + '</span> ' + esc(x.text) + (x.kind === "pattern" || x.kind === "suggestion" ? ' <button type="button" class="ai-link" data-sheet-act="keep-insight" data-i="' + i + '">Remember this</button>' : "") + '</li>';
    }).join("") + '</ul></section>';
    if (r.assessments && r.assessments.length) h += '<section class="ai-sec"><h3 class="ai-h">Goal check-in</h3><ul class="ai-ass">' + r.assessments.map(function (x) {
      const g = ai().readState().goals.filter(function (y) { return y.id === x.goalId; })[0];
      return '<li><strong>' + esc(g ? g.name : "Goal") + '</strong> <span class="ai-chip ai-chip-' + esc(x.status) + '">' + esc(ASSESS_LABEL[x.status] || x.status) + '</span><br>' + esc(x.reason) + (x.nextSteps && x.nextSteps.length ? '<ul>' + x.nextSteps.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join("") + '</ul>' : "") + '</li>';
    }).join("") + '</ul></section>';
    return h;
  }

  const ENERGY_OPTS = [["", "Not set (treated as moderate)"], ["deep", "Deep work: high concentration"], ["moderate", "Moderate work: medium concentration"], ["light", "Light work: low concentration"]];
  function energySelect(value) {
    return '<label class="ai-f"><span>How much concentration</span><select name="energy">' + ENERGY_OPTS.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === (value || "") ? " selected" : "") + '>' + esc(o[1]) + '</option>'; }).join("") + '</select></label>';
  }
  function editFormHtml(op, i) {
    const f = function (name, label, type, value, extra) { return '<label class="ai-f"><span>' + label + '</span><input type="' + type + '" name="' + name + '" value="' + esc(value === undefined ? "" : value) + '" ' + (extra || "") + '></label>'; };
    let h = '<div class="ai-edit" data-edit="' + i + '">';
    if (op.op === "goal.create") h += f("name", "Goal", "text", op.name, 'maxlength="80"') + f("due", "Target date", "date", op.due);
    else if (op.op === "milestone.create") h += f("text", "Checkpoint", "text", op.text, 'maxlength="80"') + f("due", "Date", "date", op.due) + f("requirement", "How you will know it is done", "text", op.requirement, 'maxlength="200"');
    else if (op.op === "node.create") h += f("title", "Title", "text", op.title, 'maxlength="140"') + (op.due !== undefined || op.nodeType ? f("due", "Deadline (optional)", "date", op.due) : "") + f("criteria", "How you will know it is done (optional)", "text", op.criteria, 'maxlength="500"');
    else if (op.op === "weekgoal.create") h += f("title", "Weekly goal", "text", op.title, 'maxlength="140"');
    else if (op.op === "task.create" || op.op === "task.update") h += (op.op === "task.create" ? f("text", "Task", "text", op.text, 'maxlength="140"') : "") + f("date", "Day", "date", op.date) + f("time", "Start time (optional)", "time", op.time) + f("durationMin", "Minutes (optional)", "number", op.durationMin, 'min="5" max="480" step="5" inputmode="numeric"') + energySelect(op.energy);
    else if (op.op === "habit.create") h += f("name", "Habit", "text", op.name, 'maxlength="60"') + f("time", "Time (optional)", "time", op.time);
    h += '<p class="ai-err" data-edit-err role="alert"></p><div class="ai-row"><button type="button" class="btn btn-primary" data-sheet-act="edit-save" data-i="' + i + '">Save change</button><button type="button" class="btn btn-secondary" data-sheet-act="edit-cancel">Cancel</button></div></div>';
    return h;
  }
  // What you can lock: the plan items, weekly goals, tasks and habits JARVIS proposes. Locked means: a later adjustment never changes or removes it.
  function canLock(op) { return ["node.create", "weekgoal.create", "task.create", "habit.create"].indexOf(op.op) !== -1; }
  function madeByRules() { return !!(cur && cur.run && cur.run.source === "rules"); }
  // The ref of an op and of everything that sits under it (its children name it as their parent).
  function withDescendants(index) {
    const out = {}, start = cur.ops[index];
    if (!start) return out;
    out[index] = true;
    let grew = true;
    while (grew) {
      grew = false;
      cur.ops.forEach(function (o, i) {
        if (out[i] || !o.parent) return;
        const hit = Object.keys(out).some(function (k) { const p = cur.ops[k]; return p && p.ref && p.ref === o.parent; });
        if (hit) { out[i] = true; grew = true; }
      });
    }
    return out;
  }
  function canEdit(op) { return ["goal.create", "milestone.create", "node.create", "weekgoal.create", "task.create", "task.update", "habit.create"].indexOf(op.op) !== -1; }

  function rowsHtml() {
    if (!cur.rows.length) return '<p class="ai-dim">There are no changes in this proposal.</p>';
    return '<ul class="ai-ops">' + cur.rows.map(function (r) {
      const off = r.status === "locked" || r.status === "missing";
      const op = cur.ops[r.index];
      return '<li class="ai-op is-' + esc(r.status) + (r.sensitive ? " is-sens" : "") + '"><label class="ai-op-main"><input type="checkbox" data-ai-pick="' + r.index + '"' + (cur.picked[r.index] ? " checked" : "") + (off ? " disabled" : "") + ' aria-label="Apply: ' + esc(r.kind + " " + r.title) + '">' +
        '<span class="ai-op-text"><span class="ai-op-kind">' + esc(r.kind) + '</span> <span class="ai-op-title">' + esc(r.title) + '</span></span></label>' +
        '<div class="ai-op-sub">' + (r.detail ? '<span>' + esc(r.detail) + '</span>' : "") + (r.parent ? '<span class="ai-op-parent">Part of: ' + esc(r.parent) + '</span>' : "") +
        (r.why ? '<span class="ai-dim">' + esc(r.why) + '</span>' : "") +
        (op.locked && r.status !== "locked" ? '<span class="ai-badge">🔒 Locked by you</span>' : "") +
        (r.status === "duplicate" ? '<span class="ai-badge">Already have it</span>' : "") + (r.status === "missing" ? '<span class="ai-badge">No longer there</span>' : "") + (r.status === "locked" ? '<span class="ai-badge">🔒 Locked</span>' : "") +
        (r.warning ? '<span class="ai-warn">' + esc(r.warning) + '</span>' : "") + '</div>' +
        '<span class="ai-op-tools">' + (canEdit(op) && !off ? '<button type="button" class="ai-link" data-sheet-act="edit" data-i="' + r.index + '">Edit</button>' : "") +
        (canLock(op) && !off && madeByRules() ? '<button type="button" class="ai-link" data-sheet-act="lock" data-i="' + r.index + '" aria-pressed="' + !!op.locked + '" aria-label="' + esc((op.locked ? "Unlock: " : "Lock: ") + r.title) + '">' + (op.locked ? "Unlock" : "Lock") + '</button>' : "") +
        (madeByRules() && !off ? '<button type="button" class="ai-link" data-sheet-act="remove" data-i="' + r.index + '" aria-label="' + esc("Remove from this plan: " + r.title) + '">Remove</button>' : "") + '</span>' +
        (cur.editing === r.index ? editFormHtml(op, r.index) : "") + '</li>';
    }).join("") + '</ul>';
  }
  function pickedCount() { return Object.keys(cur.picked).filter(function (i) { return cur.picked[i]; }).length; }

  function bodyHtml() {
    const run = cur.run, r = run.result || { summary: "", notes: [], ops: [] };
    if (cur.done) return doneHtml();
    let h = '<p class="ai-sum">' + esc(r.summary) + '</p>';
    if (run.fallback) h += '<p class="ai-dim">A backup model prepared this one.</p>';
    if (madeByRules()) h += '<p class="ai-dim ai-rules-note">JARVIS worked this out from your goal, its date and its numbers. No AI was used. Edit, lock or remove anything, then approve. Nothing exists until you do.</p>';
    if (r.notes && r.notes.length) h += '<ul class="ai-notes">' + r.notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join("") + '</ul>';
    // what the planner could not know: shown, never guessed (the answer belongs in the goal, then plan again)
    if (r.questions && r.questions.length) h += '<section class="ai-sec ai-qs"><h3 class="ai-h">Questions for you</h3><ul class="ai-notes">' + r.questions.map(function (q) { return '<li>' + esc(q) + '</li>'; }).join("") + '</ul><p class="ai-dim">Nothing was guessed for these. Answer them in your goal (its SMART steps), then plan again.</p></section>';
    h += extrasHtml(r);
    if (r.dropped && r.dropped.length) h += '<p class="ai-dim">' + r.dropped.length + ' suggested change' + (r.dropped.length === 1 ? " was" : "s were") + ' left out because ' + (r.dropped.length === 1 ? "it didn't" : "they didn't") + ' pass JARVIS\'s checks (' + esc(r.dropped.slice(0, 3).map(function (x) { return x.reason; }).join("; ").slice(0, 200)) + ').</p>';
    if (cur.rows.length) h += '<div class="ai-tools"><span class="ai-count" aria-live="polite">' + pickedCount() + ' of ' + cur.rows.length + ' selected</span><button type="button" class="ai-link" data-sheet-act="all">Select all</button><button type="button" class="ai-link" data-sheet-act="none">Select none</button></div>';
    h += rowsHtml();
    h += '<p class="ai-err" data-ai-err role="alert"></p>';
    h += '<div class="ai-actions">' + (cur.rows.length ? '<button type="button" class="btn btn-primary" data-sheet-act="apply"' + (pickedCount() ? "" : " disabled") + '>' + (run.kind === "daily" ? "Approve plan" : "Apply") + ' (' + pickedCount() + ')</button>' : "") +
      '<button type="button" class="btn btn-secondary" data-sheet-act="regen">' + (madeByRules() ? (run.kind === "replan" ? "Work it out again" : "Regenerate\u2026") : "Regenerate") + '</button>' +
      (run.kind === "daily" ? '<button type="button" class="btn btn-secondary" data-sheet-act="lighter">Lighter day</button><button type="button" class="btn btn-secondary" data-sheet-act="heavier">Heavier day</button>' : "") +
      '<button type="button" class="btn btn-secondary" data-sheet-act="dismiss">Not now</button></div>';
    return h;
  }
  function doneHtml() {
    const d = cur.done;
    if (d.undone) return '<p class="ai-sum">Undone. Everything this plan added has been removed' + (d.kept && d.kept.length ? ", except " + d.kept.length + " task" + (d.kept.length === 1 ? "" : "s") + " you had already finished" : "") + '.</p>';
    const c = d.summary.counts, parts = [];
    if (c.goals) parts.push(c.goals + " goal" + (c.goals === 1 ? "" : "s")); if (c.checkpoints) parts.push(c.checkpoints + " checkpoint" + (c.checkpoints === 1 ? "" : "s")); if (c.nodes) parts.push(c.nodes + " plan item" + (c.nodes === 1 ? "" : "s")); if (c.weekGoals) parts.push(c.weekGoals + " weekly goal" + (c.weekGoals === 1 ? "" : "s"));
    if (c.tasks) parts.push(c.tasks + " task" + (c.tasks === 1 ? "" : "s")); if (c.habits) parts.push(c.habits + " habit" + (c.habits === 1 ? "" : "s")); if (c.changed) parts.push(c.changed + " change" + (c.changed === 1 ? "" : "s") + " to existing items");
    let h = '<p class="ai-sum" role="status">' + (parts.length ? "Added " + esc(parts.join(", ")) + "." : "Nothing needed to be added.") + '</p>';
    if (d.summary.skipped.length) h += '<p class="ai-dim">Skipped ' + d.summary.skipped.length + ':</p><ul class="ai-notes">' + d.summary.skipped.slice(0, 8).map(function (s) { return '<li>' + esc(s.reason) + '</li>'; }).join("") + '</ul>';
    if (d.summary.notes && d.summary.notes.length) h += '<ul class="ai-notes">' + d.summary.notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join("") + '</ul>';
    h += '<p class="ai-dim">' + (madeByRules() ? "Everything it made is marked as made by the planner, so you can tell it from what you made. Edit, lock or remove it like anything else; \u201cAdjust plan\u201d on the goal never touches what you locked." : "Everything it made is marked AI, so you can tell it from what you made. Edit it like anything else.") + '</p><div class="ai-actions"><button type="button" class="btn btn-secondary" data-sheet-act="undo">Undo this plan</button>' +
      (cur.run.kind === "smart_goal" && cur.opts.onApplied && c.goals ? '<button type="button" class="btn btn-primary" data-sheet-act="plan-goal">Plan this goal</button>' : "") + '</div>';
    return h;
  }

  function draw(root) { const b = root.querySelector("[data-ai-body]"); if (b) b.innerHTML = bodyHtml(); }
  function setErr(root, msg) { const e = root.querySelector("[data-ai-err]"); if (e) e.textContent = msg || ""; }

  /* ---------------- acting ---------------- */

  function readEdit(root, i) {
    const box = root.querySelector('[data-edit="' + i + '"]'), patch = {};
    if (!box) return patch;
    Array.prototype.forEach.call(box.querySelectorAll("input[name], select[name]"), function (inp) {
      const k = inp.name, v = inp.value.trim();
      if (k === "durationMin") patch[k] = v === "" ? null : Number(v);
      else patch[k] = v === "" ? null : v;
    });
    return patch;
  }
  function onAct(act, btn, root) {
    if (!cur) return;
    const i = Number(btn.getAttribute("data-i"));
    if (act === "all") { cur.rows.forEach(function (r) { if (r.status === "new") cur.picked[r.index] = true; }); draw(root); return; }
    if (act === "none") { cur.picked = {}; draw(root); return; }
    if (act === "edit") { cur.editing = i; draw(root); const f = root.querySelector('[data-edit="' + i + '"] input'); if (f) f.focus(); return; }
    if (act === "edit-cancel") { cur.editing = -1; draw(root); return; }
    if (act === "edit-save") {
      const op = cur.ops[i], patch = readEdit(root, i), next = Object.assign({}, op);
      Object.keys(patch).forEach(function (k) { if (patch[k] === null) delete next[k]; else next[k] = patch[k]; });
      const v = S.checkOp(op.op, next), err = root.querySelector("[data-edit-err]");
      if (!v.ok) { if (err) err.textContent = "That doesn't look right: " + v.error.replace(/^[a-z.]+\./i, "") + "."; return; }
      if ((v.op.op === "task.create" || v.op.op === "task.update") && v.op.date && v.op.date < core().todayISODate()) { if (err) err.textContent = "Pick today or a later day."; return; }
      cur.ops[i] = v.op; cur.editing = -1; refreshRows(); draw(root); return;
    }
    if (act === "lock") {
      const op = cur.ops[i]; if (!op) return;
      cur.ops[i] = Object.assign({}, op, { locked: !op.locked });
      if (!cur.ops[i].locked) delete cur.ops[i].locked;
      refreshRows(); draw(root);
      const b = root.querySelector('[data-sheet-act="lock"][data-i="' + i + '"]'); if (b) b.focus();
      return;
    }
    if (act === "remove") {
      const gone = withDescendants(i), n = Object.keys(gone).length;
      if (!n) return;
      const label = (cur.rows.filter(function (r) { return r.index === i; })[0] || {}).title || "that item";
      const keep = [], pickedNow = {};
      cur.ops.forEach(function (o, k) { if (!gone[k]) { pickedNow[keep.length] = !!cur.picked[k]; keep.push(o); } });
      cur.ops = keep; cur.picked = pickedNow; cur.editing = -1;
      refreshRows(); draw(root);
      const live = root.querySelector(".ai-count"); if (live) live.setAttribute("data-removed", String(n));
      const note = root.querySelector("[data-ai-err]"); if (note) note.textContent = "Removed “" + label + "”" + (n > 1 ? " and the " + (n - 1) + (n === 2 ? " item" : " items") + " under it" : "") + " from this plan. Regenerate to get it back.";
      const first = root.querySelector('[data-sheet-act="remove"]'); if (first) first.focus();
      return;
    }
    if (act === "keep-insight") { const x = cur.run.result.insights[i]; if (x && ai().addInsight(x.text)) { btn.textContent = "Remembered"; btn.disabled = true; } return; }
    if (act === "dismiss") { ai().dismiss(cur.run.id); close(); return; }
    if ((act === "regen" || act === "lighter" || act === "heavier") && madeByRules()) {
      // A plan JARVIS worked out itself is made again from the goal, with settings you choose; it never goes to the AI.
      const GP = window.JarvisGoalPlan, run = cur.run, goalId = run.input && run.input.goalId;
      if (!GP || !goalId) return;
      if (run.kind === "replan") { close(); window.setTimeout(function () { GP.adjust(goalId); }, 60); return; }
      close(); window.setTimeout(function () { GP.regenerate(run); }, 60);
      return;
    }
    if (act === "regen" || act === "lighter" || act === "heavier") {
      const run = cur.run, input = Object.assign({}, run.input);
      if (act === "lighter") input.workload = "lighter"; if (act === "heavier") input.workload = "heavier";
      const b = root.querySelector("[data-ai-body]"); if (b) b.innerHTML = '<p class="ai-sum" role="status">JARVIS is preparing a new one…</p>';
      ai().request(run.kind, input, { regenerate: true }).then(function (r) { if (!cur || cur.root !== root) return; if (r.ok) { open(r.run, cur.opts); } else { cur.run = ai().run(run.id) || run; draw(root); setErr(root, r.error.message); } });
      return;
    }
    if (act === "apply") {
      const picked = Object.keys(cur.picked).filter(function (k) { return cur.picked[k]; }).map(Number);
      if (!picked.length) return;
      const r = ai().apply(cur.run.id, cur.ops, picked);
      if (!r.ok) { setErr(root, r.error.message); return; }
      cur.done = { summary: r.summary }; draw(root);
      const t = root.querySelector("#spSheetTitle"); if (t) { t.textContent = "Done"; t.focus(); }
      return;
    }
    if (act === "undo") {
      const r = ai().undo(cur.run.id);
      if (!r.ok) { setErr(root, r.error.message); return; }
      cur.done = { undone: true, kept: r.kept }; draw(root); return;
    }
    if (act === "plan-goal") {
      const opts = cur.opts, g = ai().readState().goals.filter(function (x) { return x.ai && x.ai.run === cur.run.id; })[0];
      close(); if (opts.onApplied && g) opts.onApplied(g);
    }
  }
  function refreshRows() { cur.rows = ai().preview(cur.ops); }

  function close() { const P = app(); if (P) P.closeSheet(); cur = null; }

  // opts: { onApplied(goal) }  — called by "Plan this goal" after a SMART goal is applied
  function open(run, opts) {
    const P = app();
    if (!P || !run || !run.result) return;
    const mine = { run: run, ops: run.result.ops.map(function (o) { return Object.assign({}, o); }), rows: [], picked: {}, editing: -1, done: null, opts: opts || {} };
    cur = mine;
    refreshRows();
    cur.rows.forEach(function (r) { if (r.checked) cur.picked[r.index] = true; });
    return P.openSheet({
      title: titleFor(run), body: '<div data-ai-body></div>', submit: "", focus: "[data-ai-body] button",
      onOpen: function (el) {
        mine.root = el; draw(el);
        el.addEventListener("keydown", function (e) {      // Enter in an edit box saves that edit; it must not close the whole review
          if (e.key === "Enter" && e.target && e.target.tagName === "INPUT" && e.target.type !== "checkbox") { e.preventDefault(); const save = el.querySelector('[data-sheet-act="edit-save"]'); if (save) save.click(); }
        });
      },
      onChange: function (el, root2) {
        if (cur !== mine || !el.hasAttribute || !el.hasAttribute("data-ai-pick")) return;
        mine.picked[el.getAttribute("data-ai-pick")] = el.checked;
        const c = root2.querySelector(".ai-count"); if (c) c.textContent = pickedCount() + " of " + mine.rows.length + " selected";
        const ap = root2.querySelector('[data-sheet-act="apply"]'); if (ap) { ap.disabled = !pickedCount(); ap.textContent = (mine.run.kind === "daily" ? "Approve plan" : "Apply") + " (" + pickedCount() + ")"; }
      },
      onAct: onAct, onClose: function () { if (cur === mine) cur = null; }
    });
  }

  window.JarvisAIReview = { open: open, titleFor: titleFor };
})();
