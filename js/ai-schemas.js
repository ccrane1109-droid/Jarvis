/* ==========================================================================
   JARVIS — AI planning: what the AI is allowed to answer with (pure functions, no page, storage or network).

   ONE source of truth, used twice:
     - the server (functions/lib/ai.js) sends buildSchema(task) to Claude as the required JSON shape, and validates what comes
       back with validateResult();
     - the app validates it AGAIN before showing it, so a damaged or hand-made answer never reaches your data.
   functions/lib/ai-schemas.js is a byte-for-byte copy of this file (a test fails if they ever differ), because the server is
   deployed on its own and can't read the app's folder.

   Every planning answer has the same envelope:
       { summary, questions, notes, ops: [ ... ], ...extras for that task }
   and "ops" is a list of small, checkable changes from one fixed vocabulary (create a goal, a plan item, a weekly goal, a task or a
   habit; move or archive a task; set the day's top three). The AI never touches your data: the app shows the ops, you approve,
   edit or drop them, and only then does the app apply them (js/ai-apply-logic.js).

   A reference ("ref") is a short label the AI gives to something it creates in the same answer ("g1", "n2"), so a task can say
   which goal or plan item it belongs to. A parent may also be the id of something that already exists (it must be in the context
   the app sent). Anything that points at something that isn't there is dropped, never guessed.

   JSON-schema note: structured outputs allow no min/max/length constraints, so the schema only fixes shapes, enums and which
   fields exist (every field is present, with null for "nothing"); the limits below are enforced by validateResult().
   ========================================================================== */

(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.JarvisAiSchemas = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const CATEGORIES = ["business", "health", "learning", "personal", "other"];
  const PRIORITIES = ["high", "medium", "low"];
  const ENERGY = ["deep", "moderate", "light"];
  const NODE_TYPES = ["objective", "priority", "milestone"];
  const STATUSES = ["active", "paused", "dropped"];
  const ASSESS = ["on_track", "at_risk", "behind", "not_enough_data"];
  const INSIGHT_KINDS = ["win", "challenge", "pattern", "suggestion"];
  const OPEN_TARGETS = ["goals", "calendar", "habits", "planning", "review", "nutrition", "workout"];
  const HORIZON_DAYS = 400;               // a task is never planned further out than this

  /* ---------------- field specs (one description drives both the JSON schema and the checks) ---------------- */

  function f(kind, extra) { return Object.assign({ k: kind, opt: false }, extra || {}); }
  const T = {
    str: function (max, desc) { return f("str", { max: max, desc: desc || "" }); },
    date: function (desc) { return f("date", { desc: desc || "YYYY-MM-DD" }); },
    month: function (desc) { return f("month", { desc: desc || "YYYY-MM" }); },
    time: function (desc) { return f("time", { desc: desc || "24-hour HH:MM" }); },
    int: function (lo, hi, desc) { return f("int", { lo: lo, hi: hi, desc: desc || "" }); },
    num: function (desc) { return f("num", { desc: desc || "" }); },
    bool: function (desc) { return f("bool", { desc: desc || "" }); },
    enm: function (list, desc) { return f("enum", { list: list, desc: desc || "" }); },
    ref: function (desc) { return f("ref", { desc: desc || "" }); },
    strs: function (maxItems, maxLen, desc) { return f("strs", { maxItems: maxItems, max: maxLen, desc: desc || "" }); },
    refs: function (maxItems, desc) { return f("refs", { maxItems: maxItems, desc: desc || "" }); },
    ints: function (lo, hi, maxItems, desc) { return f("ints", { lo: lo, hi: hi, maxItems: maxItems, desc: desc || "" }); },
    list: function (shape, maxItems, desc) { return f("list", { shape: shape, maxItems: maxItems, desc: desc || "" }); },
    obj: function (shape, desc) { return f("obj", { shape: shape, desc: desc || "" }); }
  };
  function opt(spec) { return Object.assign({}, spec, { opt: true }); }

  const WHY = T.str(200, "One plain sentence: why this change helps. No pressure or blame.");

  // The operations the AI may ask for. "sensitive" ones change something you already decided (a deadline, a status): they are
  // shown switched off, and are applied only if you switch them on.
  const OPS = {
    "goal.create": { sensitive: false, shape: {
      ref: T.ref("A short label for this goal, e.g. g1"),
      name: T.str(80, "The goal as a short title"),
      description: opt(T.str(500)),
      category: opt(T.enm(CATEGORIES)),
      priority: opt(T.enm(PRIORITIES)),
      due: T.date("The target completion date"),
      trackMode: T.enm(["milestones", "numeric", "manual"], "numeric only when there is a real number to reach"),
      unit: opt(T.str(16, "unit of the number, e.g. $, lb, books")),
      startValue: opt(T.num("Where the user is NOW. null unless they told you; never guess")),
      targetValue: opt(T.num("The number to reach")),
      specific: T.str(300, "The specific objective"),
      measurable: T.str(300, "How success is measured"),
      achievable: T.str(300, "Why it is achievable and the milestones that get there"),
      relevant: T.str(300, "How it supports the user's long-term vision"),
      startingPoint: opt(T.str(300, "The user's current starting point in their own words. null if not provided")),
      obstacles: T.strs(6, 160, "Realistic obstacles"),
      resources: T.strs(8, 160, "Resources needed"),
      milestones: T.list({ text: T.str(80), due: opt(T.date()) }, 8, "Achievable milestones in order"),
      why: WHY } },
    "node.create": { sensitive: false, shape: {
      ref: T.ref(),
      nodeType: T.enm(NODE_TYPES, "objective = a year, priority = a quarter, milestone = a month"),
      title: T.str(140),
      criteria: opt(T.str(500, "How you know it is done")),
      successMetric: opt(T.str(140)),
      parent: opt(T.ref("The ref or existing id of the plan item this sits under")),
      goal: T.ref("The ref or existing id of the SMART goal this belongs to"),
      year: opt(T.int(2000, 2100)),
      quarter: opt(T.int(1, 4)),
      month: opt(T.month()),
      due: opt(T.date()),
      weight: opt(T.int(1, 5, "importance")),
      priority: opt(T.enm(PRIORITIES, "How much it matters")),
      dependsOn: opt(T.refs(4, "Plan items (refs or ids) that have to be finished before this one can be")),
      checkpoints: opt(T.refs(6, "The checkpoints (refs or existing ids) of the SMART goal this plan item works toward: it is done when they are")),
      assumed: opt(T.bool("true when its date or requirement is your assumption, not something the person told you; the person must approve it")),
      locked: opt(T.bool("true only when the user asked for it to be locked")),
      why: WHY } },
    // A checkpoint: a milestone of the SMART goal itself, in the order things have to happen. Made by the AI only; the rule-based planner uses the checkpoints you wrote.
    "milestone.create": { sensitive: false, shape: {
      ref: T.ref(),
      goal: T.ref("The SMART goal (ref or id) this checkpoint belongs to"),
      text: T.str(80, "The checkpoint as a short title"),
      due: opt(T.date("When it should be reached. null when the person gave no date and none can be fairly inferred")),
      requirement: T.str(200, "How you will know it is done: something that can be checked"),
      priority: opt(T.enm(PRIORITIES)),
      dependsOn: opt(T.refs(4, "Checkpoints (refs or existing ids) that have to be reached first")),
      assumed: opt(T.bool("true when the date or the requirement is your assumption, not something the person told you; the person must approve it")),
      why: WHY } },
    "weekgoal.create": { sensitive: false, shape: {
      ref: T.ref(),
      weekStart: T.date("The first day of the week this is for"),
      title: T.str(140),
      parent: opt(T.ref("The plan item (ref or id) this supports")),
      goal: T.ref("The SMART goal (ref or id) this belongs to"),
      steps: T.strs(6, 140, "Short actionable steps"),
      criteria: opt(T.str(200, "How you know the week's goal is done")),
      due: opt(T.date("The last day it should be done by")),
      priority: opt(T.enm(PRIORITIES)),
      locked: opt(T.bool("true only when the user asked for it to be locked")),
      why: WHY } },
    "task.create": { sensitive: false, shape: {
      ref: T.ref(),
      text: T.str(140, "One clear action"),
      date: T.date(),
      time: opt(T.time("Start time, only when scheduling it")),
      durationMin: opt(T.int(5, 480, "estimated minutes")),
      priority: opt(T.enm(PRIORITIES)),
      energy: opt(T.enm(ENERGY, "How much concentration it needs: deep = hard or creative work, moderate = medium, light = easy admin")),
      category: opt(T.str(40)),
      checkpoint: opt(T.ref("The checkpoint (ref or existing id) this task is the deadline for: finishing the task reaches it")),
      goal: opt(T.ref("The SMART goal (ref or id) it serves")),
      parent: opt(T.ref("The plan item or weekly goal (ref or id) it belongs to")),
      locked: opt(T.bool("true only when the user asked for it to be locked")),
      why: WHY } },
    "task.update": { sensitive: false, shape: {
      id: T.ref("The id of an existing task from the context"),
      date: opt(T.date()),
      time: opt(T.time()),
      durationMin: opt(T.int(5, 480)),
      priority: opt(T.enm(PRIORITIES)),
      energy: opt(T.enm(ENERGY)),
      text: opt(T.str(140)),
      why: WHY } },
    "task.archive": { sensitive: false, shape: {
      id: T.ref("The id of an existing task that is no longer relevant"),
      why: WHY } },
    "habit.create": { sensitive: false, shape: {
      ref: T.ref(),
      name: T.str(60),
      time: opt(T.time()),
      durationMin: opt(T.int(5, 480)),
      days: opt(T.ints(0, 6, 7, "Days of the week, 0 = Sunday. null for every day")),
      times: opt(T.strs(5, 5, "More times of day (24-hour HH:MM) for a habit done more than once a day; null for one time")),
      goal: T.ref("The SMART goal (ref or id) it supports"),
      locked: opt(T.bool("true only when the user asked for it to be locked")),
      why: WHY } },
    "day.top3": { sensitive: false, shape: {
      date: T.date(),
      items: T.refs(3, "Up to three tasks (refs or ids) that matter most that day"),
      why: WHY } },
    "week.top3": { sensitive: false, shape: {
      weekStart: T.date(),
      items: T.refs(3, "Up to three tasks (refs or ids) that matter most that week"),
      why: WHY } },
    // Used when a plan is adjusted after your progress changed: only what JARVIS made and you did not lock, and only wording and dates.
    "node.retarget": { sensitive: false, shape: {
      id: T.ref("The id of an existing plan item"),
      title: opt(T.str(140)),
      successMetric: opt(T.str(140)),
      due: opt(T.date()),
      why: WHY } },
    "weekgoal.update": { sensitive: false, shape: {
      id: T.ref("The id of an existing weekly goal"),
      title: opt(T.str(140)),
      steps: opt(T.strs(6, 140, "The whole list of steps; a step with the same words keeps its tick")),
      why: WHY } },
    "node.update": { sensitive: true, shape: {
      id: T.ref("The id of an existing plan item"),
      due: opt(T.date()),
      status: opt(T.enm(STATUSES)),
      title: opt(T.str(140)),
      why: WHY } },
    "goal.update": { sensitive: true, shape: {
      id: T.ref("The id of an existing goal"),
      due: opt(T.date()),
      name: opt(T.str(80)),
      why: WHY } }
  };

  const ENVELOPE_EXTRAS = {
    roadmap: T.list({ label: T.str(60), period: T.str(40, "e.g. 2027 Q1 or Year 3"), outcome: T.str(200) }, 24, "The whole-duration roadmap, high level only"),
    priorities: T.strs(5, 140, "The recommended priorities, most important first"),
    insights: T.list({ kind: T.enm(INSIGHT_KINDS), text: T.str(240) }, 8, "Observations from the user's own records"),
    assessments: T.list({ goalId: T.ref("An existing goal id"), status: T.enm(ASSESS), reason: T.str(300), nextSteps: T.strs(3, 140) }, 12, "One per goal"),
    open: opt(T.enm(OPEN_TARGETS, "A screen worth opening next, or null"))
  };

  // What each kind of request may return. requireParent: every created plan item, weekly goal and task must say which goal it serves.
  const TASKS = {
    smart_goal: { ops: ["goal.create"], maxOps: 1, extras: [], requireParent: false, effort: "medium", maxTokens: 6000, summaryMax: 400 },
    breakdown: { ops: ["milestone.create", "node.create", "weekgoal.create", "task.create", "habit.create"], maxOps: 70, extras: ["roadmap"], requireParent: true, effort: "high", maxTokens: 16000, summaryMax: 500 },
    monthly: { ops: ["node.create", "weekgoal.create", "task.create", "habit.create"], maxOps: 40, extras: ["priorities"], requireParent: true, effort: "medium", maxTokens: 12000, summaryMax: 500 },
    weekly: { ops: ["weekgoal.create", "task.create", "task.update", "week.top3", "habit.create"], maxOps: 50, extras: ["priorities"], requireParent: true, effort: "medium", maxTokens: 12000, summaryMax: 500 },
    replan: { ops: ["node.retarget", "weekgoal.update", "weekgoal.create", "task.create", "task.update", "task.archive"], maxOps: 60, extras: [], requireParent: false, effort: "high", maxTokens: 12000, summaryMax: 500 },
    daily: { ops: ["task.create", "task.update", "day.top3"], maxOps: 40, extras: [], requireParent: false, effort: "medium", maxTokens: 8000, summaryMax: 400 },
    reschedule: { ops: ["task.update", "task.archive", "task.create", "node.update", "goal.update"], maxOps: 40, extras: [], requireParent: false, effort: "medium", maxTokens: 8000, summaryMax: 400 },
    review: { ops: ["task.update", "task.create", "habit.create"], maxOps: 10, extras: ["insights"], requireParent: false, effort: "medium", maxTokens: 6000, summaryMax: 500 },
    progress: { ops: ["task.create"], maxOps: 12, extras: ["assessments"], requireParent: false, effort: "medium", maxTokens: 8000, summaryMax: 500 },
    assistant: { ops: ["task.create", "task.update", "task.archive", "goal.create", "habit.create", "day.top3"], maxOps: 15, extras: ["open"], requireParent: false, effort: "low", maxTokens: 6000, summaryMax: 1200 }
  };

  /* ---------------- JSON schema ---------------- */

  function nullable(s) { return { anyOf: [s, { type: "null" }] }; }
  function specSchema(spec) {
    let s;
    switch (spec.k) {
      case "str": case "date": case "month": case "time": case "ref": s = { type: "string" }; break;
      case "int": s = { type: "integer" }; break;
      case "num": s = { type: "number" }; break;
      case "bool": s = { type: "boolean" }; break;
      case "enum": s = { type: "string", enum: spec.list.slice() }; break;
      case "strs": case "refs": s = { type: "array", items: { type: "string" } }; break;
      case "ints": s = { type: "array", items: { type: "integer" } }; break;
      case "list": s = { type: "array", items: shapeSchema(spec.shape) }; break;
      case "obj": s = shapeSchema(spec.shape); break;
      default: s = { type: "string" };
    }
    if (spec.desc) s.description = spec.desc;
    return spec.opt ? nullable(s) : s;
  }
  function shapeSchema(shape) {
    const props = {}, req = [];
    Object.keys(shape).forEach(function (k) { props[k] = specSchema(shape[k]); req.push(k); });
    return { type: "object", properties: props, required: req, additionalProperties: false };
  }
  function opSchema(name) {
    const shape = OPS[name].shape, s = shapeSchema(shape);
    s.properties = Object.assign({ op: { type: "string", enum: [name] } }, s.properties);
    s.required = ["op"].concat(s.required);
    return s;
  }
  function buildSchema(task) {
    const t = TASKS[task];
    if (!t) return null;
    const props = {
      summary: { type: "string", description: "A short, kind summary of what you are proposing, in plain words" },
      questions: { type: "array", items: { type: "string" }, description: "Only essential questions you cannot answer from the context. Empty otherwise" },
      notes: { type: "array", items: { type: "string" }, description: "Assumptions or things the user should know" },
      ops: { type: "array", items: { anyOf: t.ops.map(opSchema) } }
    };
    t.extras.forEach(function (k) { props[k] = specSchema(ENVELOPE_EXTRAS[k]); });
    return { type: "object", properties: props, required: Object.keys(props), additionalProperties: false };
  }

  /* ---------------- checking ---------------- */

  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function oneLine(v, max) { return String(v === undefined || v === null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max); }
  function isDate(s) {
    if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const p = s.split("-").map(Number), d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    return d.getUTCFullYear() === p[0] && d.getUTCMonth() === p[1] - 1 && d.getUTCDate() === p[2];
  }
  function dayNo(s) { const p = s.split("-").map(Number); return Math.round(Date.UTC(p[0], p[1] - 1, p[2]) / 86400000); }
  function isMonth(s) { return typeof s === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(s); }
  function isTime(s) { return typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s); }
  function empty(v) { return v === undefined || v === null || (typeof v === "string" && v.trim() === ""); }

  // -> { ok, value, error }   (value is the cleaned value, undefined for an empty optional)
  function check(spec, v, path) {
    if (empty(v)) {
      if (spec.opt) return { ok: true, value: undefined };
      if (spec.k === "strs" || spec.k === "refs" || spec.k === "ints" || spec.k === "list") return { ok: true, value: [] };
      return { ok: false, error: path + " is missing" };
    }
    switch (spec.k) {
      case "str": return { ok: true, value: oneLine(v, spec.max) };
      case "ref": { const s = oneLine(v, 80); return s ? { ok: true, value: s } : { ok: false, error: path + " is empty" }; }
      case "date": return isDate(v) ? { ok: true, value: v } : { ok: false, error: path + " is not a date" };
      case "month": return isMonth(v) ? { ok: true, value: v } : { ok: false, error: path + " is not a month" };
      case "time": return isTime(v) ? { ok: true, value: v } : { ok: false, error: path + " is not a time" };
      case "int": {
        const n = typeof v === "number" ? v : Number(v);
        return Number.isInteger(n) && n >= spec.lo && n <= spec.hi ? { ok: true, value: n } : { ok: false, error: path + " must be " + spec.lo + " to " + spec.hi };
      }
      case "num": { const n = typeof v === "number" ? v : Number(v); return isFinite(n) ? { ok: true, value: n } : { ok: false, error: path + " is not a number" }; }
      case "bool": return typeof v === "boolean" ? { ok: true, value: v } : { ok: false, error: path + " is not true or false" };
      case "enum": return spec.list.indexOf(v) !== -1 ? { ok: true, value: v } : { ok: false, error: path + " is not one of the allowed values" };
      case "strs": case "refs": {
        if (!Array.isArray(v)) return { ok: false, error: path + " is not a list" };
        const out = [];
        v.forEach(function (x) { const s = oneLine(x, spec.k === "refs" ? 80 : spec.max); if (s && out.indexOf(s) === -1) out.push(s); });
        return { ok: true, value: out.slice(0, spec.maxItems) };
      }
      case "ints": {
        if (!Array.isArray(v)) return { ok: false, error: path + " is not a list" };
        const out = [];
        v.forEach(function (x) { const n = Number(x); if (Number.isInteger(n) && n >= spec.lo && n <= spec.hi && out.indexOf(n) === -1) out.push(n); });
        return { ok: true, value: out.slice(0, spec.maxItems) };
      }
      case "list": {
        if (!Array.isArray(v)) return { ok: false, error: path + " is not a list" };
        const out = [];
        for (let i = 0; i < v.length && out.length < spec.maxItems; i++) {
          const r = checkShape(spec.shape, v[i], path + "[" + i + "]");
          if (r.ok) out.push(r.value);       // one bad item in a list is left out, not fatal
        }
        return { ok: true, value: out };
      }
      case "obj": return checkShape(spec.shape, v, path);
      default: return { ok: false, error: path + " has an unknown kind" };
    }
  }
  function checkShape(shape, v, path) {
    if (!isObj(v)) return { ok: false, error: path + " is not an object" };
    const out = {};
    for (const k of Object.keys(shape)) {
      const r = check(shape[k], v[k], path + "." + k);
      if (!r.ok) return r;
      if (r.value !== undefined) out[k] = r.value;
    }
    return { ok: true, value: out };
  }

  // One op checked on its own (used when you edit a proposed change before applying it): -> { ok, op } or { ok: false, error }
  function checkOp(name, op) {
    if (!OPS[name]) return { ok: false, error: "Unknown change." };
    const r = checkShape(OPS[name].shape, op, name);
    return r.ok ? { ok: true, op: Object.assign({ op: name }, r.value, { sensitive: !!OPS[name].sensitive }) } : { ok: false, error: r.error };
  }

  // ops that name a parent (goal/parent/...) and which of them is required
  const PARENT_FIELDS = { "milestone.create": ["goal"], "node.create": ["goal"], "weekgoal.create": ["goal"], "task.create": ["goal", "parent"], "habit.create": ["goal"] };

  // The whole answer. env: { today: "YYYY-MM-DD", ids: [every id in the context, any kind] }.
  // -> { ok, result: { summary, questions, notes, ops, ...extras, dropped: [{ index, reason }] }, errors: [] }
  // An op that fails a check is DROPPED (and listed in `dropped`); the answer is refused only if its envelope is unusable.
  function validateResult(task, raw, env) {
    const t = TASKS[task], e = env || {}, errors = [];
    if (!t) return { ok: false, errors: ["Unknown kind of request."] };
    if (!isObj(raw)) return { ok: false, errors: ["The answer was not a JSON object."] };
    const today = isDate(e.today) ? e.today : "";
    const known = {};
    (Array.isArray(e.ids) ? e.ids : []).forEach(function (id) { if (typeof id === "string" && id) known[id] = true; });

    const result = { summary: oneLine(raw.summary, t.summaryMax), questions: [], notes: [], ops: [], dropped: [] };
    if (!result.summary) return { ok: false, errors: ["The answer has no summary."] };
    (Array.isArray(raw.questions) ? raw.questions : []).forEach(function (q) { const s = oneLine(q, 240); if (s && result.questions.length < 4) result.questions.push(s); });
    (Array.isArray(raw.notes) ? raw.notes : []).forEach(function (q) { const s = oneLine(q, 300); if (s && result.notes.length < 6) result.notes.push(s); });
    for (const k of t.extras) {
      const r = check(ENVELOPE_EXTRAS[k], raw[k], k);
      if (!r.ok) { errors.push(r.error); continue; }
      result[k] = r.value === undefined ? (ENVELOPE_EXTRAS[k].k === "enum" ? null : r.value) : r.value;
    }
    if (errors.length) return { ok: false, errors: errors };
    if (result.assessments) result.assessments = result.assessments.filter(function (a) { return known[a.goalId]; });

    const refs = {};                       // ref -> the op name that made it
    const ops = Array.isArray(raw.ops) ? raw.ops : [];
    if (result.questions.length && task === "smart_goal") {
      // essential questions come first: nothing is proposed until they are answered
      return { ok: true, result: Object.assign(result, { ops: [] }) };
    }
    ops.forEach(function (op, index) {
      if (result.ops.length >= t.maxOps) { result.dropped.push({ index: index, reason: "more changes than one plan may hold" }); return; }
      const name = isObj(op) ? op.op : "";
      if (t.ops.indexOf(name) === -1) { result.dropped.push({ index: index, reason: "a kind of change this request may not make" }); return; }
      // the top three: keep only things that exist (made earlier in this answer, or already saved), THEN the first three
      const src = (name === "day.top3" || name === "week.top3") && Array.isArray(op.items)
        ? Object.assign({}, op, { items: op.items.filter(function (id) { return typeof id === "string" && (refs[id] || known[id]); }) }) : op;
      const r = checkShape(OPS[name].shape, src, name);
      if (!r.ok) { result.dropped.push({ index: index, reason: r.error }); return; }
      const v = Object.assign({ op: name }, r.value);
      // references must point at something made earlier in this answer or at something that already exists
      for (const fld of ["parent", "goal", "id"]) {
        if (v[fld] !== undefined && !refs[v[fld]] && !known[v[fld]]) { result.dropped.push({ index: index, reason: fld + " points at something that is not there" }); return; }
      }
      // what a plan item or checkpoint comes after, and the checkpoint it works toward: kept only where they point at something that is there
      if (v.dependsOn) { v.dependsOn = v.dependsOn.filter(function (id) { return refs[id] || known[id]; }); if (!v.dependsOn.length) delete v.dependsOn; }
      if (v.checkpoints) { v.checkpoints = v.checkpoints.filter(function (id) { return refs[id] || known[id]; }); if (!v.checkpoints.length) delete v.checkpoints; }
      if (v.checkpoint !== undefined && !refs[v.checkpoint] && !known[v.checkpoint]) delete v.checkpoint;
      if (v.items) {
        const okItems = v.items.filter(function (id) { return refs[id] || known[id]; });
        v.items = okItems;
        if (!okItems.length) { result.dropped.push({ index: index, reason: "no task to put in the top three" }); return; }
      }
      if (t.requireParent && PARENT_FIELDS[name] && !PARENT_FIELDS[name].some(function (fld) { return v[fld] !== undefined; })) {
        result.dropped.push({ index: index, reason: "it is not connected to a goal" }); return;
      }
      if (name === "node.create") {
        if (v.nodeType === "objective" && v.year === undefined) { result.dropped.push({ index: index, reason: "a yearly objective needs its year" }); return; }
        if (v.nodeType === "priority" && (v.year === undefined || v.quarter === undefined)) { result.dropped.push({ index: index, reason: "a quarterly priority needs its year and quarter" }); return; }
        if (v.nodeType === "milestone" && v.month === undefined) { result.dropped.push({ index: index, reason: "a monthly milestone needs its month" }); return; }
      }
      if (name === "task.create" || name === "task.update") {
        if (v.date !== undefined && today) {
          const d = dayNo(v.date) - dayNo(today);
          if (d < 0) { result.dropped.push({ index: index, reason: "its date is in the past" }); return; }
          if (d > HORIZON_DAYS) { result.dropped.push({ index: index, reason: "its date is too far away" }); return; }
        }
        if (name === "task.update" && v.date === undefined && v.time === undefined && v.durationMin === undefined && v.priority === undefined && v.text === undefined && v.energy === undefined) {
          result.dropped.push({ index: index, reason: "it changes nothing" }); return;
        }
      }
      if (name === "node.retarget" && v.due === undefined && v.title === undefined && v.successMetric === undefined) { result.dropped.push({ index: index, reason: "it changes nothing" }); return; }
      if (name === "weekgoal.update" && v.title === undefined && v.steps === undefined) { result.dropped.push({ index: index, reason: "it changes nothing" }); return; }
      if (name === "node.update" && v.due === undefined && v.status === undefined && v.title === undefined) { result.dropped.push({ index: index, reason: "it changes nothing" }); return; }
      if (name === "goal.update" && v.due === undefined && v.name === undefined) { result.dropped.push({ index: index, reason: "it changes nothing" }); return; }
      if (v.ref !== undefined) {
        if (refs[v.ref] || known[v.ref]) { result.dropped.push({ index: index, reason: "its label is used twice" }); return; }
        refs[v.ref] = name;
      }
      v.sensitive = !!OPS[name].sensitive;
      result.ops.push(v);
    });
    if (ops.length && !result.ops.length && !result.questions.length) {
      return { ok: false, errors: ["None of the proposed changes could be used (" + (result.dropped[0] ? result.dropped[0].reason : "unknown") + ")."] };
    }
    return { ok: true, result: result };
  }

  // Every id found in the context the app sends (goals, plan items, tasks, habits, weekly goals...), so references can be checked.
  function collectIds(value, depth, out) {
    const o = out || [], d = depth || 0;
    if (d > 4 || value === null || typeof value !== "object") return o;
    if (Array.isArray(value)) { value.forEach(function (x) { collectIds(x, d + 1, o); }); return o; }
    Object.keys(value).forEach(function (k) {
      const x = value[k];
      if (k === "id" && typeof x === "string" && x && o.length < 5000) o.push(x);
      else if (x && typeof x === "object") collectIds(x, d + 1, o);
    });
    return o;
  }

  return {
    collectIds: collectIds, CATEGORIES: CATEGORIES, PRIORITIES: PRIORITIES, NODE_TYPES: NODE_TYPES, STATUSES: STATUSES, ASSESS: ASSESS, INSIGHT_KINDS: INSIGHT_KINDS, OPEN_TARGETS: OPEN_TARGETS,
    HORIZON_DAYS: HORIZON_DAYS, OPS: OPS, TASKS: TASKS, ENVELOPE_EXTRAS: ENVELOPE_EXTRAS,
    buildSchema: buildSchema, validateResult: validateResult, checkOp: checkOp, isDate: isDate, isTime: isTime, isMonth: isMonth
  };
});
