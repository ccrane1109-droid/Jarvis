/* ==========================================================================
   JARVIS — After-school check-in: the rules (pure functions; no page, storage or network, so they can be tested outside the browser).

   A five-minute check-in, one question at a time, then a short afternoon plan that balances rest, responsibilities and self-control.

   The seven questions:   1 school   2 feeling (mental, physical)   3 stress 1–10   4 urge   5 triggers   6 reset   7 priorities
   When question 4 says there is an urge, a PAUSE step comes before question 5: your own 10-10-10 method is shown (you write it once; JARVIS
   never assumes what it is) and you make an intentional decision before going on.

   Records live in the plan's storage (jarvisPlanCheckins, a list; backed up and merged by id like the other planner records):

     check-in   { id: "ci_" + the date, kind: "checkin", date, at,
                  answers: { school, feeling, stress, urge, pause, triggers, reset, priorities },
                  plan:    { items: [ ... ], guardrails: [ ... ], ... }       (the plan as it was made; see buildPlan)
                  doneIds: [ plan item ids ticked by hand ],
                  createdAt, updatedAt, deletedAt? }
     settings   { id: "ci_settings", kind: "settings", method: "your 10-10-10, in your words", createdAt, updatedAt }

   Honesty: the plan is made by the rules below from your own answers. It is not an AI, and it says so. Nothing is added to your tasks or to
   the day's top three until you approve it. A check-in is never scored: it is kept, summarised plainly ("5 of the last 7 days"), and an
   unfinished priority is information, not a failure.
   ========================================================================== */

(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.JarvisCheckinLogic = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const SCHOOL = [["great", "Great"], ["good", "Good"], ["okay", "Okay"], ["rough", "Rough"], ["awful", "Awful"]];
  const MENTAL = [["calm", "Calm"], ["good", "Good"], ["okay", "Okay"], ["low", "Low"], ["overwhelmed", "Overwhelmed"]];
  const PHYSICAL = [["energized", "Energized"], ["fine", "Fine"], ["tired", "Tired"], ["sore", "Sore or achy"], ["unwell", "Unwell"]];
  const URGE = [["none", "No, I feel steady"], ["some", "A little: it is there, but I can handle it"], ["strong", "Yes, I want relief right now"]];
  const URGE_FOR = [["stress", "Stress relief"], ["boredom", "Boredom"], ["other", "Something else"]];
  // [id, label, the least minutes it needs]
  const RESETS = [["walk", "Walk or get outside", 10], ["water", "Water and a snack", 5], ["wash", "Wash up or change clothes", 5], ["music", "Music", 10], ["move", "Stretch or move", 5],
    ["breathe", "Slow breathing", 5], ["rest", "Lie down and rest (with a timer)", 15], ["tidy", "Tidy my space", 10], ["talk", "Talk to someone", 10], ["other", "Something else", 10]];
  const DECIDE = [["wait", "I will wait until after my reset, then decide again"], ["instead", "I will do something else on purpose instead"], ["help", "I will tell someone or ask for help"], ["choose", "I have paused and thought it through. I am choosing:"]];
  const STEPS = ["school", "feeling", "stress", "urge", "pause", "triggers", "reset", "priorities"];
  const ASK = {
    school: "How was school today?",
    feeling: "How are you feeling mentally and physically?",
    stress: "How stressed are you, from 1 to 10?",
    urge: "Are you experiencing any unwanted urges, or looking for temporary relief from stress or boredom?",
    pause: "Pause before you decide",
    triggers: "What potential triggers do you need to avoid this afternoon?",
    reset: "What can you do to mentally reset before starting your work?",
    priorities: "What are your three most important priorities for the rest of today?"
  };
  const MAX = { note: 300, trigger: 80, triggers: 5, priority: 120, priorities: 3, method: 600, decision: 200, resetText: 80 };
  const PLAN_NOTE = "Made by rules from your answers. It is not an AI.";
  const HISTORY_SHOWN = 14, TOMBSTONE_KEEP_MS = 30 * 86400000;

  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function list(v) { return Array.isArray(v) ? v : []; }
  function oneLine(v, max) { return String(v === undefined || v === null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max); }
  function note(v, max) { return String(v === undefined || v === null ? "" : v).replace(/\r\n?/g, "\n").trim().slice(0, max || MAX.note); }
  function isDate(d) { return typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d + "T12:00:00Z")); }
  function addDays(d, n) { const t = new Date(d + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }
  function pick(table, id) { return table.filter(function (r) { return r[0] === id; })[0] || null; }
  function labelOf(table, id) { const r = pick(table, id); return r ? r[1] : ""; }
  function valid(table, id) { return typeof id === "string" && !!pick(table, id); }

  /* ---------------- the answers ---------------- */

  function blank() {
    return { school: { rating: "", note: "" }, feeling: { mental: "", physical: "", note: "" }, stress: null, urge: { level: "", for: "", note: "" }, pause: { decision: "", text: "" },
      triggers: [], reset: { choice: "", text: "" }, priorities: [] };
  }
  // Anything is accepted and cleaned: unknown words become empty, text is trimmed and cut, the stress is a whole number from 1 to 10 or null.
  function clean(a) {
    const x = isObj(a) ? a : {}, b = blank();
    const s = isObj(x.school) ? x.school : {}, f = isObj(x.feeling) ? x.feeling : {}, u = isObj(x.urge) ? x.urge : {}, p = isObj(x.pause) ? x.pause : {}, r = isObj(x.reset) ? x.reset : {};
    b.school = { rating: valid(SCHOOL, s.rating) ? s.rating : "", note: note(s.note) };
    b.feeling = { mental: valid(MENTAL, f.mental) ? f.mental : "", physical: valid(PHYSICAL, f.physical) ? f.physical : "", note: note(f.note) };
    const st = typeof x.stress === "number" ? x.stress : (typeof x.stress === "string" && x.stress.trim() !== "" ? Number(x.stress) : NaN);
    b.stress = isFinite(st) && Math.round(st) >= 1 && Math.round(st) <= 10 ? Math.round(st) : null;
    b.urge = { level: valid(URGE, u.level) ? u.level : "", for: valid(URGE_FOR, u.for) ? u.for : "", note: note(u.note) };
    b.pause = { decision: valid(DECIDE, p.decision) ? p.decision : "", text: oneLine(p.text, MAX.decision) };
    const seen = {};
    b.triggers = list(x.triggers).map(function (t) { return oneLine(t, MAX.trigger); }).filter(function (t) { const k = t.toLowerCase(); if (!t || seen[k]) return false; seen[k] = true; return true; }).slice(0, MAX.triggers);
    b.reset = { choice: valid(RESETS, r.choice) ? r.choice : "", text: oneLine(r.text, MAX.resetText) };
    const ps = [];
    list(x.priorities).forEach(function (q) {
      const o = isObj(q) ? q : { text: q }, t = oneLine(o.text, MAX.priority);
      if (t && ps.length < MAX.priorities && !ps.some(function (y) { return y.text.toLowerCase() === t.toLowerCase(); })) ps.push({ text: t, taskId: typeof o.taskId === "string" ? o.taskId.slice(0, 80) : "" });
    });
    b.priorities = ps;
    return b;
  }

  function band(stress) { return stress === null || stress === undefined ? "" : stress <= 4 ? "low" : stress <= 7 ? "medium" : "high"; }
  // What the answers say, in the few facts the plan and the wording are built from.
  function flags(answers) {
    const a = clean(answers), mental = a.feeling.mental, phys = a.feeling.physical;
    const urge = a.urge.level === "some" || a.urge.level === "strong";
    const heavy = (a.stress !== null && a.stress >= 8) || mental === "overwhelmed" || phys === "unwell" || a.school.rating === "awful";
    return { band: band(a.stress), urge: urge, strongUrge: a.urge.level === "strong", lowEnergy: phys === "tired" || phys === "sore" || phys === "unwell", heavy: heavy,
      reachOut: (a.stress !== null && a.stress >= 9) || mental === "overwhelmed" };
  }
  // The steps this check-in goes through: the pause only when there is an urge.
  function stepsFor(answers) { const f = flags(answers); return STEPS.filter(function (s) { return s !== "pause" || f.urge; }); }
  function numberOf(step, answers) { const s = stepsFor(answers).filter(function (x) { return x !== "pause"; }); const i = s.indexOf(step); return i === -1 ? 0 : i + 1; }

  // -> { ok, error }  The reasons are short and kind; the one thing each step needs is named.
  function validate(answers, step) {
    const a = clean(answers), fail = function (error) { return { ok: false, error: error }; };
    if (step === "school") return a.school.rating ? { ok: true } : fail("Pick the one that fits best.");
    if (step === "feeling") return a.feeling.mental && a.feeling.physical ? { ok: true } : fail(a.feeling.mental ? "Pick how your body feels." : "Pick how your mind feels.");
    if (step === "stress") return a.stress !== null ? { ok: true } : fail("Pick a number from 1 to 10.");
    if (step === "urge") return a.urge.level ? { ok: true } : fail("Pick the one that fits best. An honest answer is the useful one.");
    if (step === "pause") {
      if (!a.pause.decision) return fail("Choose what you will do next. Deciding on purpose is the point.");
      if (a.pause.decision === "choose" && a.pause.text.length < 2) return fail("Write what you are choosing, in a few words.");
      return { ok: true };
    }
    if (step === "triggers") return { ok: true };
    if (step === "reset") return a.reset.choice ? { ok: true } : fail("Pick one thing that helps you reset.");
    if (step === "priorities") return a.priorities.length ? { ok: true } : fail("Write at least one thing. One clear priority is a fine plan.");
    return { ok: true };
  }

  /* ---------------- what is said back (kind, never a score) ---------------- */

  function acknowledge(step, answers) {
    const a = clean(answers), f = flags(a);
    if (step === "school") return ({ great: "Glad it went well.", good: "Good to hear.", okay: "Okay is fine.", rough: "Sounds like a hard one. Thank you for saying so.", awful: "That sounds really hard. You do not have to fix all of it this afternoon." })[a.school.rating] || "";
    if (step === "feeling") {
      if (f.heavy) return "Thank you for being honest. We will keep this afternoon smaller, not harder.";
      if (f.lowEnergy) return "Your body is asking for something. We will leave room for rest.";
      return "Good. Let us use that.";
    }
    if (step === "stress") {
      if (a.stress === null) return "";
      if (a.stress <= 3) return "Low stress is a good place to start work from.";
      if (a.stress <= 6) return "Some pressure is normal. A short reset will help.";
      if (a.stress <= 8) return "That is high. We will keep the afternoon smaller and give your reset more time.";
      return "That is very high. Be gentle with yourself: one clear priority, a longer reset, and someone you trust if it stays this heavy.";
    }
    if (step === "urge") {
      if (f.urge) return "Thank you for being honest about it. An urge is a signal, not a verdict. Let us pause before anything gets decided.";
      return a.urge.level === "none" ? "Good. We will build a plan that helps you keep it that way." : "";
    }
    return "";
  }
  // The pause step: what is shown. The method is the person's own words; if there are none yet, the step asks for them, once.
  function pauseScript(method) {
    const m = note(method, MAX.method);
    return { hasMethod: !!m, method: m,
      lines: ["Having an urge is not a failure. It is a signal, and you get to choose what happens next.",
        "Name it: what do I want right now, and what do I actually need (rest, a break, something to do, someone to talk to)?",
        m ? "Run your 10-10-10 now." : "Write your 10-10-10 below once, and it will be here every time.",
        "Then decide on purpose. Choosing is different from reacting."] };
  }
  const BREAK_TEXT = "A meaningful break restores you and has an end time. Wasting time just drifts: it has no end and leaves you more tired.";
  const REACH_OUT_TEXT = "If this feels too heavy to carry alone, tell someone you trust today.";

  /* ---------------- the afternoon plan ---------------- */

  // opts: { startMin: minutes since midnight the plan starts at, freeMin: free minutes left in the day (from the calendar) or null }
  // -> { lighter, items: [ { id, type, title, minutes, must, bonus, taskId?, start?, end?, why? } ], guardrails: [text], notes: [text], totalMin, startMin, freeMin, label }
  function buildPlan(answers, opts) {
    const a = clean(answers), f = flags(a), o = opts || {};
    const items = [], r = pick(RESETS, a.reset.choice) || RESETS[RESETS.length - 1];
    const resetLabel = a.reset.choice === "other" && a.reset.text ? a.reset.text : r[1];
    const baseMin = a.stress === null ? 5 : a.stress <= 4 ? 5 : a.stress <= 7 ? 10 : 15;
    const resetMin = Math.min(20, Math.max(r[2], baseMin + (f.heavy && a.stress !== null && a.stress >= 8 ? 5 : 0)));
    items.push({ id: "reset", type: "reset", title: "Reset: " + resetLabel, minutes: resetMin, must: true, why: "A reset first, so you start work clear instead of carrying the day in with you." });
    if (f.lowEnergy && !f.heavy && a.reset.choice !== "rest") items.push({ id: "rest", type: "rest", title: "Rest: sit or lie down quietly", minutes: 15, must: true, why: "Your body said it is tired. Rest is part of the plan, not a reward for finishing it." });
    const focus = f.heavy ? 20 : 25, brk = f.heavy ? 10 : 5;
    a.priorities.forEach(function (p, i) {
      items.push({ id: "p" + (i + 1), type: "work", title: p.text, minutes: focus, must: f.heavy ? i === 0 : true, priority: i + 1, taskId: p.taskId || "",
        why: i === 0 ? "Your first priority comes first." : f.heavy ? "If you have energy left." : "" });
      if (i < a.priorities.length - 1) items.push({ id: "b" + (i + 1), type: "break", title: "Meaningful break", minutes: brk, must: false, why: "Pick something that restores you, and set an end time." });
    });
    items.push({ id: "wrap", type: "wrap", title: "Wrap up: tick off what you finished and pick tomorrow's first step", minutes: 5, must: false });
    const notes = [];
    // time: items that would run past the free time left today are marked "if time allows" (the first priority never is)
    const free = typeof o.freeMin === "number" && o.freeMin >= 0 ? Math.round(o.freeMin) : null;
    let cum = 0, anyBonus = false;
    items.forEach(function (it) {
      cum += it.minutes;
      if (free !== null && cum > free && it.type === "work" && it.priority > 1) { it.bonus = true; it.must = false; anyBonus = true; }
    });
    const total = items.reduce(function (s, it) { return s + it.minutes; }, 0);
    if (anyBonus) notes.push("You have about " + free + " minutes free today, so the plan is priority 1 first and the rest only if time allows.");
    if (typeof o.startMin === "number" && o.startMin >= 0) {
      let t = Math.round(o.startMin);
      items.forEach(function (it) { it.start = t; it.end = t + it.minutes; t += it.minutes; });
    }
    if (f.heavy) notes.push("This is a lighter afternoon on purpose: one priority is the plan, the others are only if you have energy.");
    const guardrails = [];
    a.triggers.forEach(function (t) { guardrails.push("Trigger: " + t + ". If it shows up, I do my reset first (" + resetLabel.toLowerCase() + ")."); });
    if (f.urge) guardrails.push("If the urge comes back, I pause and run my 10-10-10 before I decide anything.");
    guardrails.push(BREAK_TEXT);
    return { lighter: f.heavy, items: items, guardrails: guardrails, notes: notes, totalMin: total, startMin: typeof o.startMin === "number" ? o.startMin : null, freeMin: free, label: PLAN_NOTE };
  }

  /* ---------------- the records ---------------- */

  function checkinId(date) { return "ci_" + date; }
  const SETTINGS_ID = "ci_settings";
  function liveCheckins(records) {
    return list(records).filter(function (r) { return isObj(r) && typeof r.id === "string" && r.kind === "checkin" && isDate(r.date) && !r.deletedAt && isObj(r.answers); })
      .sort(function (a, b) { return b.date.localeCompare(a.date); });
  }
  function forDate(records, date) { return liveCheckins(records).filter(function (r) { return r.date === date; })[0] || null; }
  function nowOf(ctx) { return ctx && typeof ctx.now === "number" ? ctx.now : Date.now(); }

  // Saves the check-in for a date (one a day: doing it again the same day replaces it). -> { ok, records, record } | { ok: false, records, error }
  function save(records, date, answers, plan, ctx) {
    const l = list(records), now = nowOf(ctx);
    if (!isDate(date)) return { ok: false, records: l, error: "That is not a day." };
    const a = clean(answers);
    if (!a.priorities.length || a.stress === null) return { ok: false, records: l, error: "The check-in is not finished yet." };
    const cur = l.filter(function (r) { return isObj(r) && r.id === checkinId(date); })[0] || null;
    const rec = { id: checkinId(date), kind: "checkin", date: date, at: now, answers: a, plan: isObj(plan) ? plan : buildPlan(a), doneIds: [], createdAt: cur && cur.createdAt ? cur.createdAt : now, updatedAt: now };
    return { ok: true, records: cur ? l.map(function (r) { return r === cur ? rec : r; }) : l.concat([rec]), record: rec };
  }
  function change(records, id, fn, ctx) {
    const l = list(records), cur = l.filter(function (r) { return isObj(r) && r.id === id && !r.deletedAt; })[0];
    if (!cur) return { ok: false, records: l, error: "That check-in is not there any more." };
    const next = fn(Object.assign({}, cur));
    next.updatedAt = Math.max(nowOf(ctx), (Number(cur.updatedAt) || 0) + 1);
    return { ok: true, records: l.map(function (r) { return r === cur ? next : r; }), record: next };
  }
  // Ticks one item of the plan by hand (an item linked to a task is ticked through the task).
  function setDone(records, date, itemId, done, ctx) {
    return change(records, checkinId(date), function (r) {
      const ids = list(r.doneIds).filter(function (x) { return typeof x === "string" && x !== itemId; });
      r.doneIds = done ? ids.concat([itemId]) : ids; return r;
    }, ctx);
  }
  // After "make these my top three": the tasks the priorities are now linked to. map: { p1: taskId, ... }
  function linkTasks(records, date, map, ctx) {
    return change(records, checkinId(date), function (r) {
      const m = isObj(map) ? map : {};
      r.answers = Object.assign({}, r.answers, { priorities: list(r.answers.priorities).map(function (p, i) { return m["p" + (i + 1)] ? Object.assign({}, p, { taskId: String(m["p" + (i + 1)]).slice(0, 80) }) : p; }) });
      r.plan = Object.assign({}, r.plan, { items: list(r.plan && r.plan.items).map(function (it) { return it && /^p\d$/.test(it.id) && m[it.id] ? Object.assign({}, it, { taskId: String(m[it.id]).slice(0, 80) }) : it; }) });
      return r;
    }, ctx);
  }
  function remove(records, id, ctx) {
    return change(records, id, function (r) { r.deletedAt = nowOf(ctx); return r; }, ctx);
  }
  // Brings a deleted check-in back (the undo of a delete).
  function restore(records, id, ctx) {
    const l = list(records), cur = l.filter(function (r) { return isObj(r) && r.id === id && r.deletedAt; })[0];
    if (!cur) return { ok: false, records: l, error: "Nothing to bring back." };
    const next = Object.assign({}, cur); delete next.deletedAt; next.updatedAt = Math.max(nowOf(ctx), (Number(cur.updatedAt) || 0) + 1);
    return { ok: true, records: l.map(function (r) { return r === cur ? next : r; }), record: next };
  }

  // Your own 10-10-10, in your words (one record, newest wins).
  function method(records) {
    const r = list(records).filter(function (x) { return isObj(x) && x.id === SETTINGS_ID && x.kind === "settings" && !x.deletedAt; })[0];
    return r ? note(r.method, MAX.method) : "";
  }
  function setMethod(records, text, ctx) {
    const l = list(records), now = nowOf(ctx), t = note(text, MAX.method), cur = l.filter(function (r) { return isObj(r) && r.id === SETTINGS_ID; })[0] || null;
    const rec = { id: SETTINGS_ID, kind: "settings", method: t, createdAt: cur && cur.createdAt ? cur.createdAt : now, updatedAt: Math.max(now, cur ? (Number(cur.updatedAt) || 0) + 1 : 0) };
    return { ok: true, records: cur ? l.map(function (r) { return r === cur ? rec : r; }) : l.concat([rec]), record: rec };
  }

  /* ---------------- reading them back ---------------- */

  // Is a plan item done? Ticked by hand, or the task it is linked to is finished.
  function itemDone(rec, item, tasks) {
    if (!rec || !item) return false;
    if (list(rec.doneIds).indexOf(item.id) !== -1) return true;
    if (item.taskId) { const t = list(tasks).filter(function (x) { return isObj(x) && x.id === item.taskId && !x.deletedAt; })[0]; return !!(t && t.completed); }
    return false;
  }
  // The priorities of one check-in and how many are done. -> { total, done, items: [ { text, done } ] }
  function prioritiesOf(rec, tasks) {
    if (!rec || !isObj(rec.plan)) return { total: 0, done: 0, items: [] };
    const items = list(rec.plan.items).filter(function (it) { return it && it.type === "work"; }).map(function (it) { return { id: it.id, text: it.title, done: itemDone(rec, it, tasks) }; });
    return { total: items.length, done: items.filter(function (x) { return x.done; }).length, items: items };
  }
  // The last check-in before `today`, and how its priorities went, said plainly and kindly. -> { date, total, done, items, line } | null
  function recap(records, today, tasks) {
    const prev = liveCheckins(records).filter(function (r) { return r.date < today; })[0];
    if (!prev) return null;
    const p = prioritiesOf(prev, tasks);
    if (!p.total) return null;
    const line = p.done === p.total ? "You finished all " + p.total + (p.total === 1 ? " priority" : " priorities") + ". Nice work."
      : p.done > 0 ? "You finished " + p.done + " of " + p.total + ". That is real progress."
        : "None of them got finished, and that is information, not a failure. What got in the way?";
    return { date: prev.date, total: p.total, done: p.done, items: p.items, line: line };
  }
  // A plain summary of the recent days. -> { daysOf7, shown: [ { date, stress, urge, total, done } ] }
  function summary(records, today, tasks) {
    const all = liveCheckins(records), from = addDays(today, -6);
    const shown = all.slice(0, HISTORY_SHOWN).map(function (r) { const p = prioritiesOf(r, tasks), a = clean(r.answers); return { id: r.id, date: r.date, stress: a.stress, urge: a.urge.level, school: a.school.rating, total: p.total, done: p.done }; });
    return { daysOf7: all.filter(function (r) { return r.date >= from && r.date <= today; }).length, shown: shown };
  }
  // The triggers you have named most often, to offer as one-tap choices. -> [text]
  function triggerSuggestions(records, n) {
    const count = {}, names = {};
    liveCheckins(records).slice(0, 30).forEach(function (r) { list(r.answers.triggers).forEach(function (t) { const k = oneLine(t, MAX.trigger).toLowerCase(); if (!k) return; count[k] = (count[k] || 0) + 1; names[k] = names[k] || oneLine(t, MAX.trigger); }); });
    return Object.keys(count).sort(function (a, b) { return count[b] - count[a] || a.localeCompare(b); }).slice(0, n || 6).map(function (k) { return names[k]; });
  }
  // The day's top three made from the priorities. -> [ { index, taskId, text } ] (a priority without a task yet has taskId "")
  function topChanges(priorities) { return clean({ priorities: priorities }).priorities.slice(0, 3).map(function (p, i) { return { index: i, taskId: p.taskId, text: p.text }; }); }

  return { SCHOOL: SCHOOL, MENTAL: MENTAL, PHYSICAL: PHYSICAL, URGE: URGE, URGE_FOR: URGE_FOR, RESETS: RESETS, DECIDE: DECIDE, STEPS: STEPS, ASK: ASK, MAX: MAX, PLAN_NOTE: PLAN_NOTE, BREAK_TEXT: BREAK_TEXT, REACH_OUT_TEXT: REACH_OUT_TEXT,
    SETTINGS_ID: SETTINGS_ID, TOMBSTONE_KEEP_MS: TOMBSTONE_KEEP_MS, labelOf: labelOf, blank: blank, clean: clean, band: band, flags: flags, stepsFor: stepsFor, numberOf: numberOf, validate: validate, acknowledge: acknowledge, pauseScript: pauseScript,
    buildPlan: buildPlan, checkinId: checkinId, liveCheckins: liveCheckins, forDate: forDate, save: save, setDone: setDone, linkTasks: linkTasks, remove: remove, restore: restore, method: method, setMethod: setMethod,
    itemDone: itemDone, prioritiesOf: prioritiesOf, recap: recap, summary: summary, triggerSuggestions: triggerSuggestions, topChanges: topChanges };
});
