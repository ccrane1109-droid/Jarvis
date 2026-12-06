/* ==========================================================================
   JARVIS — SMART goals: the guided creation (pure functions: no page, storage or network, so they can be tested outside the browser).

   A SMART goal is made in three steps, and nothing is saved until you approve the last one:

     1  Basics         name, category (eight standard ones, or your own), starting date, target date, duration, priority, where you are now
     2  SMART          one page for each of Specific, Measurable, Achievable, Relevant, Time-bound, each with guiding questions and examples
     3  Final goal     the answers written as one SMART goal statement that you read, edit and approve

   What is saved is the goal record (see goals-logic.js) plus `framework`: your answers, in your own words, and the approved statement. Nothing here
   makes up a number, a date or a requirement. Where something important is missing, followUps() says what is missing (a starting number, a
   checkpoint, a money target) and the person decides; the goal is never filled in with a guess.

   Editing a goal opens the same steps with what was saved. Saving keeps what already happened (progress made on a metric, checkpoints ticked off,
   tasks linked, history) and never touches the plan that was approved from it: a change that matters to the plan is shown as a suggestion instead
   (smart-adapt-logic.js).
   ========================================================================== */

(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./goals-logic.js"));
  else root.JarvisSmartGoal = factory(root.JarvisGoalsLogic);
})(typeof self !== "undefined" ? self : this, function (GL) {
  "use strict";

  const STEPS = ["basics", "specific", "measurable", "achievable", "relevant", "timebound", "statement"];
  const SMART_STEPS = ["specific", "measurable", "achievable", "relevant", "timebound"];
  const DURATIONS = [{ key: "6m", label: "6 months", months: 6 }, { key: "1y", label: "1 year", months: 12 }, { key: "2y", label: "2 years", months: 24 }, { key: "3y", label: "3 years", months: 36 }, { key: "5y", label: "5 years", months: 60 }];
  const REVIEW_EVERY = [["weekly", "Every week"], ["monthly", "Every month"], ["quarterly", "Every quarter"]];
  const METRIC_KINDS = [["money", "Money ($)"], ["number", "A number"], ["percent", "A percentage"], ["recurring", "A repeated action (how many times)"]];
  const MAX = { name: 80, text: 400, line: 140, list: 8, checkpoints: 24, steps: 8, pictures: 4 };

  // The guiding questions and examples shown on each page. The wording is the whole prompt: nothing is filled in for you.
  const GUIDE = {
    basics: { title: "The basics", intro: "Start with what the goal is and when it runs." },
    specific: { title: "Specific", letter: "S", intro: "A clear goal says exactly what you will accomplish.", fields: [
      { key: "what", q: "What exactly do I want to accomplish?", example: "e.g. Launch my clothing brand and sell the first collection online", rows: 3 },
      { key: "success", q: "What does success look like?", example: "e.g. A live store, 300 orders, and a second collection planned", rows: 3 },
      { key: "outcomes", q: "What are the main outcomes?", example: "One per line, e.g.\nA finished first collection\nA store that takes orders\nA repeatable way to make and ship", rows: 4, list: true }] },
    measurable: { title: "Measurable", letter: "M", intro: "You will know you are getting there because you can measure it.", fields: [
      { key: "how", q: "How will I measure success?", example: "e.g. Total sales, orders shipped, and checkpoints reached", rows: 2 },
      { key: "startingPoint", q: "What is my current starting point?", example: "e.g. No product yet, $1,200 saved, 0 followers", rows: 2 }] },
    achievable: { title: "Achievable", letter: "A", intro: "Be honest about what you have, what you need, and what could get in the way.", fields: [
      { key: "resources", q: "What resources do I currently have?", example: "One per line, e.g.\n$1,200 saved\nA sewing machine\nWeekends free", rows: 3, list: true },
      { key: "skills", q: "What skills do I need to develop?", example: "One per line, e.g.\nPattern making\nRunning a Shopify store", rows: 3, list: true },
      { key: "obstacles", q: "What obstacles could prevent me from succeeding?", example: "One per line, e.g.\nSchool exams in May\nLimited budget", rows: 3, list: true },
      { key: "realistic", q: "What makes this goal realistic?", example: "e.g. I have already made three samples and a supplier quoted me", rows: 3 }] },
    relevant: { title: "Relevant", letter: "R", intro: "A goal you care about is a goal you keep working on.", fields: [
      { key: "why", q: "Why is this goal important to me?", example: "e.g. I want to build something of my own", rows: 3 },
      { key: "alignment", q: "How does it align with my long-term vision?", example: "e.g. It is the first step toward running a business full time", rows: 3 },
      { key: "impact", q: "What impact will accomplishing it have on my life?", example: "e.g. Income I control, and the skills to start the next thing", rows: 3 }] },
    timebound: { title: "Time-bound", letter: "T", intro: "A deadline, the checkpoints on the way, and when you will look at progress.", fields: [
      { key: "deadline", q: "When must the goal be completed?", example: "Set in the basics. Change it there." },
      { key: "checkpoints", q: "What are the major checkpoints along the way?", example: "What has to be true first? e.g. Samples approved, Store built, First 50 orders. Give each a date and how you will know it is done." },
      { key: "reviewEvery", q: "When should progress be reviewed?", example: "Pick how often you will look at progress." }] },
    statement: { title: "Your SMART goal", intro: "Read it, change any word, then approve it." }
  };

  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function str(v, max) { return String(v === undefined || v === null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max || MAX.text); }
  function text(v, max) { return String(v === undefined || v === null ? "" : v).replace(/\r\n?/g, "\n").trim().slice(0, max || 600); }
  function isDate(d) { return GL.isDate(d); }
  function list(v, max, len) {
    const raw = Array.isArray(v) ? v : typeof v === "string" ? v.split(/\r?\n/) : [];
    return raw.map(function (x) { return str(String(x).replace(/^[\s\-*•\d.)]+/, ""), len || MAX.line); }).filter(Boolean).slice(0, max || MAX.list);
  }
  function ids(v) { return (Array.isArray(v) ? v : []).filter(function (x) { return typeof x === "string" && x; }).slice(0, MAX.pictures); }
  function numOrNull(v) { if (v === undefined || v === null || String(v).trim() === "") return null; const n = Number(String(v).replace(/[$,\s]/g, "")); return isFinite(n) ? n : NaN; }
  function pad(n) { return String(n).padStart(2, "0"); }
  function addMonths(d, n) {
    const y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7)) - 1, day = Number(d.slice(8, 10)), t = m + n, ny = y + Math.floor(t / 12), nm = ((t % 12) + 12) % 12;
    const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
    return ny + "-" + pad(nm + 1) + "-" + pad(Math.min(day, last));
  }
  function monthsBetween(a, b) { return (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7)) + (Number(b.slice(8, 10)) >= Number(a.slice(8, 10)) ? 0 : -1); }
  // "2 years", "18 months", "10 weeks": the length of the goal in words (empty without two dates).
  function durationLabel(start, target) {
    if (!isDate(start) || !isDate(target) || target <= start) return "";
    const days = GL.diffDays(start, target), m = monthsBetween(start, target);
    if (days < 70) { const w = Math.max(1, Math.round(days / 7)); return w + (w === 1 ? " week" : " weeks"); }
    if (m >= 24 && m % 12 === 0) return (m / 12) + " years";
    if (m >= 12 && m % 12 === 0) return "1 year";
    if (m >= 36) { const y = Math.round(m / 12 * 2) / 2; return (y % 1 === 0 ? y : y.toFixed(1)) + " years"; }
    return Math.max(1, m) + (m === 1 ? " month" : " months");
  }
  function targetFromDuration(start, key) { const d = DURATIONS.filter(function (x) { return x.key === key; })[0]; return d && isDate(start) ? addMonths(start, d.months) : ""; }
  function durationKey(start, target) { for (let i = 0; i < DURATIONS.length; i++) if (isDate(start) && addMonths(start, DURATIONS[i].months) === target) return DURATIONS[i].key; return "custom"; }

  /* ---------------- the answers ---------------- */

  function blank(today) {
    return { v: 1,
      basics: { name: "", category: "", startDate: isDate(today) ? today : "", targetDate: "", duration: "", priority: "medium", situation: "", imageIds: [] },
      specific: { what: "", success: "", outcomes: [] },
      measurable: { how: "", startingPoint: "", metrics: [] },
      achievable: { resources: [], skills: [], obstacles: [], realistic: "" },
      relevant: { why: "", alignment: "", impact: "" },
      timebound: { checkpoints: [], reviewEvery: "weekly" },
      statement: "", statementEdited: false, approvedAt: 0 };
  }
  // A clean copy of anything the form hands over: right types, trimmed, no extra fields. Never throws.
  function clean(input) {
    const i = isObj(input) ? input : {}, b = isObj(i.basics) ? i.basics : {}, s = isObj(i.specific) ? i.specific : {}, m = isObj(i.measurable) ? i.measurable : {}, a = isObj(i.achievable) ? i.achievable : {}, r = isObj(i.relevant) ? i.relevant : {}, t = isObj(i.timebound) ? i.timebound : {};
    const pr = GL.PRIORITIES.indexOf(b.priority) !== -1 ? b.priority : "medium";
    return { v: 1,
      basics: { name: str(b.name, MAX.name), category: str(b.category, 40), startDate: isDate(b.startDate) ? b.startDate : "", targetDate: isDate(b.targetDate) ? b.targetDate : "", duration: str(b.duration, 12), priority: pr, situation: text(b.situation, 600), imageIds: (Array.isArray(b.imageIds) ? b.imageIds : []).filter(function (x) { return typeof x === "string" && x; }).slice(0, MAX.pictures) },
      specific: { what: text(s.what), success: text(s.success), outcomes: list(s.outcomes) },
      measurable: { how: text(m.how), startingPoint: text(m.startingPoint, 600), metrics: (Array.isArray(m.metrics) ? m.metrics : []).filter(isObj).slice(0, GL.METRIC_LIMIT).map(cleanMetric) },
      achievable: { resources: list(a.resources), skills: list(a.skills), obstacles: list(a.obstacles), realistic: text(a.realistic) },
      relevant: { why: text(r.why), alignment: text(r.alignment), impact: text(r.impact) },
      timebound: { checkpoints: (Array.isArray(t.checkpoints) ? t.checkpoints : []).filter(isObj).slice(0, MAX.checkpoints).map(cleanCheckpoint), reviewEvery: REVIEW_EVERY.some(function (x) { return x[0] === t.reviewEvery; }) ? t.reviewEvery : "weekly" },
      statement: text(i.statement, 1600), statementEdited: !!i.statementEdited, approvedAt: typeof i.approvedAt === "number" ? i.approvedAt : 0 };
  }
  function cleanMetric(m) {
    const kind = GL.METRIC_KINDS.indexOf(m.kind) !== -1 ? m.kind : "number", st = numOrNull(m.start), tg = numOrNull(m.target);
    const out = { key: str(m.key || m.id, 40), id: typeof m.id === "string" ? m.id : "", name: str(m.name, 60), kind: kind, unit: str(m.unit, 20), start: st === null || isNaN(st) ? "" : st, target: tg === null || isNaN(tg) ? "" : tg, weight: Math.max(1, Math.min(5, Math.round(Number(m.weight) || 1))) };
    if (typeof m.habitId === "string" && m.habitId) out.habitId = m.habitId;
    // While the steps are being filled in the source may be half chosen (an exercise not picked yet): it is kept as typed, and validate() asks for the rest.
    const rs = isObj(m.source) ? m.source : null;
    if (rs && rs.type === "tasks") out.source = { type: "tasks" };
    else if (rs && rs.type === "workout") out.source = { type: "workout", exerciseId: str(rs.exerciseId, 80), measure: rs.measure === "e1rm" ? "e1rm" : "heaviest" };
    else if (rs && rs.type === "reading") out.source = { type: "reading", bookId: str(rs.bookId, 80) };
    const cu = numOrNull(m.current); if (cu !== null && !isNaN(cu)) out.current = cu;           // only set when an older goal's number is read into the steps
    if (st !== null && isNaN(st)) out.badStart = true;
    if (tg !== null && isNaN(tg)) out.badTarget = true;
    return out;
  }
  function cleanCheckpoint(c) {
    return { key: str(c.key || c.id, 40), id: typeof c.id === "string" ? c.id : "", text: str(c.text, GL.MS_MAX), due: isDate(c.due) ? c.due : "", requirement: str(c.requirement, 200),
      priority: GL.PRIORITIES.indexOf(c.priority) !== -1 ? c.priority : "", dependsOn: (Array.isArray(c.dependsOn) ? c.dependsOn : []).filter(function (d) { return typeof d === "string" && d; }).slice(0, 8), steps: list(c.steps, MAX.steps) };
  }

  /* ---------------- checking each step ---------------- */

  function hasCycle(cps) {
    const by = {}; cps.forEach(function (c) { by[c.key] = c; });
    const state = {};
    function visit(k) { if (state[k] === 1) return true; if (state[k] === 2) return false; state[k] = 1; const c = by[k]; const bad = c && c.dependsOn.some(function (d) { return by[d] && visit(d); }); state[k] = 2; return !!bad; }
    return cps.some(function (c) { return visit(c.key); });
  }
  // -> { ok, errors: { field: message }, warnings: [message] }. errors stop you moving on; warnings are shown and do not.
  function validate(fw, step, today) {
    const f = clean(fw), e = {}, w = [], b = f.basics;
    if (step === "basics") {
      if (!b.name) e.name = "Give the goal a name.";
      if (!b.category) e.category = "Pick a category, or type your own.";
      if (!b.startDate) e.startDate = "Pick the day it starts.";
      if (!b.targetDate) e.targetDate = "Pick the day it must be finished by.";
      else if (b.startDate && b.targetDate <= b.startDate) e.targetDate = "The target date has to be after the starting date.";
      else if (isDate(today) && b.targetDate < today) e.targetDate = "That date has already passed.";
      if (b.startDate && b.targetDate && b.targetDate > b.startDate) {
        const m = monthsBetween(b.startDate, b.targetDate);
        if (m < 12) w.push("This is shorter than a year. It is fine, but it will be planned in smaller steps.");
        else if (m > 60) w.push("This is longer than five years. It is fine; the roadmap will plan the first part in detail.");
      }
    } else if (step === "specific") {
      if (!f.specific.what) e.what = "Say what exactly you want to accomplish.";
      if (!f.specific.success) e.success = "Say what success looks like.";
      if (!f.specific.outcomes.length) w.push("No main outcomes yet. They make the goal clearer, and the roadmap can use them.");
    } else if (step === "measurable") {
      if (!f.measurable.how && !f.measurable.metrics.length) e.how = "Say how you will measure success.";
      f.measurable.metrics.forEach(function (m, i) {
        if (!m.name) e["metric_" + i + "_name"] = "Name this metric.";
        const sourced = m.source && (m.source.type === "tasks" || m.source.type === "reading");           // its target can come from the tasks assigned / the book's total pages
        if (m.source && m.source.type === "workout" && !m.source.exerciseId) e["metric_" + i + "_source"] = "Pick the exercise.";
        if (m.source && m.source.type === "reading" && !m.source.bookId) e["metric_" + i + "_source"] = "Pick the book.";
        if (m.badTarget || (m.target === "" && !sourced)) e["metric_" + i + "_target"] = m.kind === "recurring" ? "How many times in total?" : "Enter the number you are aiming for.";
        if (m.badStart) e["metric_" + i + "_start"] = "Enter a number, or leave it empty.";
        if (m.kind !== "recurring" && m.kind !== "percent" && m.start === "" && !m.badStart && !m.source) w.push("“" + (m.name || "Metric " + (i + 1)) + "” has no starting number. Progress on it will wait until you enter where you are now.");
        if (m.kind !== "recurring" && m.start !== "" && m.target !== "" && m.start === m.target) e["metric_" + i + "_target"] = "The target has to be different from the starting number.";
      });
      if (!f.measurable.metrics.length) w.push("No metric yet: progress will be measured by your checkpoints only.");
    } else if (step === "achievable") {
      const a = f.achievable;
      if (!a.resources.length && !a.skills.length && !a.obstacles.length && !a.realistic) e.realistic = "Answer at least one question: what you have, what you need, what could stop you, or why it is realistic.";
      else if (!a.realistic) w.push("What makes this goal realistic? It is worth a sentence.");
    } else if (step === "relevant") {
      if (!f.relevant.why) e.why = "Say why this goal is important to you.";
    } else if (step === "timebound") {
      const cps = f.timebound.checkpoints;
      cps.forEach(function (c, i) {
        if (!c.text) e["cp_" + i + "_text"] = "Name this checkpoint.";
        if (!c.due) e["cp_" + i + "_due"] = "Give it a date.";
        else if (b.startDate && c.due < b.startDate) e["cp_" + i + "_due"] = "That is before the goal starts.";
        else if (b.targetDate && c.due > b.targetDate) e["cp_" + i + "_due"] = "That is after the target date.";
      });
      if (hasCycle(cps)) e.checkpoints = "Two checkpoints wait for each other. Remove one of the “comes after” links.";
      else cps.forEach(function (c) { c.dependsOn.forEach(function (d) { const dep = cps.filter(function (x) { return x.key === d; })[0]; if (dep && dep.due && c.due && dep.due > c.due) w.push("“" + c.text + "” comes after “" + dep.text + "”, but its date is earlier.") ; }); });
      if (!cps.length) w.push("No checkpoints yet. Without them JARVIS cannot tell what has to happen first; you can add some later, or ask JARVIS AI to propose them for your approval.");
      else if (cps.some(function (c) { return !c.requirement; })) w.push("Some checkpoints do not say how you will know they are done.");
    } else if (step === "statement") {
      if (!f.statement) e.statement = "The goal statement can't be empty.";
    }
    return { ok: Object.keys(e).length === 0, errors: e, warnings: w };
  }
  // Every step must be fine before the goal can be approved. -> { ok, firstBad, results }
  function validateAll(fw, today) {
    const results = {}; let firstBad = "";
    STEPS.forEach(function (s) { const r = validate(fw, s, today); results[s] = r; if (!r.ok && !firstBad) firstBad = s; });
    return { ok: !firstBad, firstBad: firstBad, results: results };
  }

  /* ---------------- the final statement ---------------- */

  // Sentence parts are joined mid-sentence, so a leading "A" or "The" is lowered. Anything else keeps your own capitals (names, brands, acronyms);
  // force is for an answer that starts with a verb ("Launch my brand" -> "launch my brand").
  const SOFT = { a: 1, an: 1, the: 1, my: 1, our: 1, some: 1, no: 1, more: 1, less: 1, all: 1, both: 1 };
  function lowerFirst(s, force) {
    const w = String(s || "").split(/\s+/)[0];
    if (!/^[A-Z][a-z']*$/.test(w) || /^I(['’].*)?$/.test(w)) return s;
    return force || SOFT[w.toLowerCase()] ? s.charAt(0).toLowerCase() + s.slice(1) : s;
  }
  function noDot(s) { return String(s || "").replace(/[\s.]+$/, ""); }
  function joinList(a) { return a.length <= 1 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]; }
  function longDate(d) { return isDate(d) ? new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }) : ""; }
  function fmtNum(n, unit, kind) {
    const s = Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 });
    return kind === "money" ? (unit || "$") + s : kind === "percent" ? s + "%" : s + (unit && kind !== "recurring" ? " " + unit : "");
  }
  function metricPhrase(m) {
    if (m.source && m.source.type === "tasks") return m.name + ": the tasks I assign (" + (m.target === "" ? "all the points assigned so far" : fmtNum(m.target, "", "number") + " points") + ")";
    if (m.source && m.source.type === "reading" && m.target === "") return m.name + ": my progress through the book I am reading";
    if (m.kind === "recurring") return m.name + ": " + fmtNum(m.target, "", "recurring") + " " + (m.unit || "times") + " in total";
    return m.name + (m.start === "" ? " up to " : " from ") + (m.start === "" ? "" : fmtNum(m.start, m.kind === "number" ? "" : m.unit, m.kind) + " to ") + fmtNum(m.target, m.unit, m.kind);
  }
  // The answers as one paragraph, in the person's words. A template, not an AI: it only arranges what was written.
  function statement(fw) {
    const f = clean(fw), b = f.basics, out = [];
    if (f.specific.what) out.push("I will " + lowerFirst(noDot(f.specific.what), true) + ".");
    if (f.specific.success) out.push("Success means " + lowerFirst(noDot(f.specific.success), true) + ".");
    if (f.specific.outcomes.length) out.push("The main outcomes are: " + f.specific.outcomes.map(function (x) { return lowerFirst(noDot(x)); }).join("; ") + ".");
    const mp = f.measurable.metrics.filter(function (m) { return m.name && (m.target !== "" || m.source); }).map(metricPhrase);
    if (mp.length || f.measurable.how) out.push("I will measure it by " + (mp.length ? mp.join("; ") : "") + (mp.length && f.measurable.how ? " (" + lowerFirst(noDot(f.measurable.how), true) + ")" : !mp.length ? lowerFirst(noDot(f.measurable.how), true) : "") + ".");
    const start = f.measurable.startingPoint || b.situation;
    if (start) out.push("I am starting from: " + lowerFirst(noDot(start), true) + ".");
    const a = f.achievable, have = [];
    if (a.resources.length) have.push("I have " + joinList(a.resources.map(function (x) { return lowerFirst(x); })));
    if (a.skills.length) have.push("I need to develop " + joinList(a.skills.map(function (x) { return lowerFirst(x); })));
    if (a.obstacles.length) have.push("I will plan for " + joinList(a.obstacles.map(function (x) { return lowerFirst(x); })));
    if (have.length) out.push(have.join("; ") + ".");
    if (a.realistic) out.push("It is realistic because " + lowerFirst(noDot(a.realistic), true) + ".");
    const r = f.relevant, why = [];
    if (r.why) why.push("It matters to me because " + lowerFirst(noDot(r.why), true));
    if (r.alignment) why.push("it fits my long-term vision: " + lowerFirst(noDot(r.alignment), true));
    if (why.length) out.push(why.join("; ") + ".");
    if (r.impact) out.push("The impact on my life: " + lowerFirst(noDot(r.impact), true) + ".");
    if (b.targetDate) {
      const cps = f.timebound.checkpoints.filter(function (c) { return c.text && c.due; }).slice().sort(function (x, y) { return x.due < y.due ? -1 : x.due > y.due ? 1 : 0; });
      out.push("I will complete it by " + longDate(b.targetDate) + (b.startDate ? ", starting " + longDate(b.startDate) : "") + (cps.length ? ". Checkpoints: " + cps.map(function (c) { return noDot(c.text) + " by " + longDate(c.due); }).join("; ") : "") + ". I will review my progress " + ({ weekly: "every week", monthly: "every month", quarterly: "every quarter" }[f.timebound.reviewEvery] || "every week") + ".");
    }
    return out.join(" ");
  }

  /* ---------------- what is missing (asked, never guessed) ---------------- */

  // -> [ { id, step, text } ]. Each is a question to the person; none is answered for them.
  function followUps(fw) {
    const f = clean(fw), q = [], b = f.basics;
    f.measurable.metrics.forEach(function (m, i) {
      if (m.kind !== "recurring" && m.kind !== "percent" && m.start === "" && m.name && !m.source) q.push({ id: "metric_" + i + "_start", step: "measurable", text: "Where are you now on “" + m.name + "”? JARVIS will not assume a starting number." });
    });
    const moneyish = ["business", "finances", "Business", "Finances"].indexOf(b.category) !== -1 || /money|revenue|sales|income|save|saving|profit|\$/i.test(f.specific.what + " " + f.specific.success + " " + f.measurable.how);
    if (moneyish && !f.measurable.metrics.some(function (m) { return m.kind === "money"; })) q.push({ id: "money_target", step: "measurable", text: "Is there a money amount you are aiming for (revenue, savings, budget)? None is set, and JARVIS will not pick one." });
    if (!f.timebound.checkpoints.length) q.push({ id: "checkpoints", step: "timebound", text: "What has to happen first? Add your checkpoints, or ask JARVIS AI to propose some for your approval. Without them the roadmap can only follow the dates you gave." });
    f.timebound.checkpoints.forEach(function (c, i) { if (c.text && !c.requirement) q.push({ id: "cp_" + i + "_requirement", step: "timebound", text: "How will you know “" + c.text + "” is done?" }); });
    if (!f.achievable.obstacles.length) q.push({ id: "obstacles", step: "achievable", text: "What could get in the way? None are listed yet." });
    return q;
  }

  /* ---------------- reading an older goal into the steps ---------------- */

  // Every goal can be opened in the steps. A goal made before them is read from what it has (its SMART fields, number, milestones).
  function fromGoal(g, today) {
    const fw = blank(today);
    if (!isObj(g)) return fw;
    if (isObj(g.framework) && g.framework.v === 1) {
      const c = clean(g.framework);
      c.basics.name = str(g.name, MAX.name) || c.basics.name; c.basics.targetDate = isDate(g.targetDate) ? g.targetDate : c.basics.targetDate; c.basics.startDate = GL.startOf(g) || c.basics.startDate;
      c.basics.priority = GL.priorityOf(g); c.basics.category = str(g.category, 40) || c.basics.category;
      c.basics.duration = durationKey(c.basics.startDate, c.basics.targetDate); c.basics.imageIds = ids(g.imageIds);
      c.measurable.metrics = GL.metrics(g).map(function (m) { return { key: m.id, id: m.id, name: m.name, kind: m.kind, unit: m.unit, start: m.startKnown ? m.start : "", current: m.startKnown ? m.current : undefined, target: m.target, weight: m.weight, habitId: m.habitId || undefined, source: m.source || undefined }; });
      c.timebound.checkpoints = GL.milestones(g).map(function (m) { return { key: m.id, id: m.id, text: m.text, due: m.due, requirement: m.requirement, priority: m.priority, dependsOn: m.dependsOn, steps: m.steps }; });
      c.statement = text(g.framework.statement, 1600); c.statementEdited = !!g.framework.statementEdited; c.approvedAt = g.framework.approvedAt || 0;
      return c;
    }
    const sm = isObj(g.smart) ? g.smart : {};
    fw.basics.name = str(g.name, MAX.name); fw.basics.category = str(g.category, 40); fw.basics.startDate = GL.startOf(g) || fw.basics.startDate; fw.basics.targetDate = isDate(g.targetDate) ? g.targetDate : ""; fw.basics.priority = GL.priorityOf(g);
    fw.basics.duration = durationKey(fw.basics.startDate, fw.basics.targetDate); fw.basics.situation = text(sm.startingPoint, 600); fw.basics.imageIds = ids(g.imageIds);
    fw.specific.what = text(sm.specific || g.description, 400); fw.measurable.how = text(sm.measurable, 400); fw.measurable.startingPoint = text(sm.startingPoint, 600);
    fw.achievable.realistic = text(sm.achievable, 400); fw.achievable.obstacles = list(sm.obstacles); fw.achievable.resources = list(sm.resources); fw.relevant.why = text(sm.relevant, 400);
    const md = GL.mode(g);
    if (md === "numeric") fw.measurable.metrics = [{ key: "m1", id: "", name: str(g.name, 60), kind: g.unit === "$" ? "money" : "number", unit: g.unit === "$" ? "$" : str(g.unit, 20), start: sm.needsStart ? "" : Number(g.startValue) || 0, target: Number(g.targetValue) || 0, weight: 1, current: isFinite(Number(g.currentValue)) ? Number(g.currentValue) : undefined }];
    else if (md === "metrics") fw.measurable.metrics = GL.metrics(g).map(function (m) { return { key: m.id, id: m.id, name: m.name, kind: m.kind, unit: m.unit, start: m.startKnown ? m.start : "", current: m.startKnown ? m.current : undefined, target: m.target, weight: m.weight, source: m.source || undefined }; });
    fw.timebound.checkpoints = GL.milestones(g).map(function (m) { return { key: m.id, id: m.id, text: m.text, due: m.due, requirement: m.requirement, priority: m.priority, dependsOn: m.dependsOn, steps: m.steps }; });
    return clean(fw);
  }

  // A goal that JARVIS AI drafted from a sentence (one goal.create op, see ai-schemas.js), as the answers of the steps, for the person to read, change and approve.
  // Nothing in it is added: a field the AI left empty stays empty (and is asked for). Checkpoints arrive without a "done when": that is asked, not guessed.
  function fromAiGoal(op, today) {
    const fw = blank(today), o = isObj(op) ? op : {};
    fw.basics.name = str(o.name, MAX.name); fw.basics.category = str(o.category, 40); fw.basics.priority = GL.PRIORITIES.indexOf(o.priority) !== -1 ? o.priority : "medium";
    fw.basics.targetDate = isDate(o.due) ? o.due : ""; fw.basics.duration = durationKey(fw.basics.startDate, fw.basics.targetDate); fw.basics.situation = text(o.startingPoint, 600);
    fw.specific.what = text(o.specific, 400); fw.specific.success = text(o.description, 400);
    fw.measurable.how = text(o.measurable, 400); fw.measurable.startingPoint = text(o.startingPoint, 600);
    if (o.trackMode === "numeric" && o.targetValue !== null && o.targetValue !== undefined && isFinite(Number(o.targetValue))) {
      fw.measurable.metrics = [{ key: "m1", id: "", name: str(o.name, 60), kind: o.unit === "$" ? "money" : "number", unit: o.unit === "$" ? "$" : str(o.unit, 20), start: o.startValue === null || o.startValue === undefined || !isFinite(Number(o.startValue)) ? "" : Number(o.startValue), target: Number(o.targetValue), weight: 1 }];
    }
    fw.achievable.realistic = text(o.achievable, 400); fw.achievable.obstacles = list(o.obstacles); fw.achievable.resources = list(o.resources);
    fw.relevant.why = text(o.relevant || o.why, 400);
    fw.timebound.checkpoints = (Array.isArray(o.milestones) ? o.milestones : []).filter(isObj).slice(0, MAX.checkpoints).map(function (m, i) { return { key: "k" + (i + 1), id: "", text: str(m.text, GL.MS_MAX), due: isDate(m.due) ? m.due : "", requirement: "", priority: "", dependsOn: [], steps: [] }; });
    return clean(fw);
  }

  /* ---------------- saving ---------------- */

  function legacySmart(f, existing) {
    const mp = f.measurable.metrics.filter(function (m) { return m.name && (m.target !== "" || m.source); }).map(metricPhrase);
    const sm = { specific: [f.specific.what, f.specific.success].filter(Boolean).join(" ").slice(0, 300), measurable: (mp.join("; ") || f.measurable.how).slice(0, 300), achievable: (f.achievable.realistic || joinList(f.achievable.resources)).slice(0, 300),
      relevant: f.relevant.why.slice(0, 300), timeBound: f.basics.targetDate, startingPoint: (f.measurable.startingPoint || f.basics.situation).slice(0, 300), obstacles: f.achievable.obstacles.slice(0, 6), resources: f.achievable.resources.slice(0, 8) };
    if (existing && existing.needsStart === true && f.measurable.metrics.some(function (m) { return m.kind !== "recurring" && m.kind !== "percent" && m.start === ""; })) sm.needsStart = true;
    return sm;
  }
  // The answers become a goal record. goals: the saved list. existingId: edit that goal (its progress, ticks, tasks and history are kept), or "" for a new one.
  // fw.statement must be approved (approvedAt set by the caller). -> { ok, goals, goal, changes } | { ok: false, errors, firstBad }
  function save(goals, fw, ctx, existingId) {
    const c = ctx || {}, now = typeof c.now === "number" ? c.now : Date.now(), list0 = Array.isArray(goals) ? goals : [], f = clean(fw);
    const v = validateAll(f, null);
    if (!v.ok) return { ok: false, errors: v.results[v.firstBad].errors, firstBad: v.firstBad };
    const cur = existingId ? list0.filter(function (g) { return isObj(g) && g.id === existingId; })[0] : null;
    if (existingId && !cur) return { ok: false, errors: { name: "That goal isn't there any more." }, firstBad: "basics" };
    let n = 0;
    const mk = function (p) { return c.makeId ? c.makeId(p) : p + "_" + now + "_" + (n++); };
    // checkpoints: a row that came from a saved one keeps its id and everything that happened to it (ticked, task, date it was done)
    const oldCp = {}; (cur && Array.isArray(cur.milestones) ? cur.milestones : []).forEach(function (m) { if (isObj(m) && m.id) oldCp[m.id] = m; });
    const keyToId = {};
    f.timebound.checkpoints.forEach(function (cp) { keyToId[cp.key] = cp.id && oldCp[cp.id] ? cp.id : mk("milestone"); });
    const milestones = f.timebound.checkpoints.filter(function (cp) { return cp.text; }).map(function (cp) {
      const id = keyToId[cp.key], base = oldCp[id] || { done: false };
      const m = Object.assign({}, base, { id: id, text: cp.text, requirement: cp.requirement, steps: cp.steps, dependsOn: cp.dependsOn.map(function (d) { return keyToId[d]; }).filter(function (d) { return d && d !== id; }) });
      if (cp.due) m.due = cp.due; else delete m.due;
      if (cp.priority) m.priority = cp.priority; else delete m.priority;
      if (!m.requirement) delete m.requirement; if (!m.steps || !m.steps.length) delete m.steps; if (!m.dependsOn.length) delete m.dependsOn;
      return m;
    });
    const oldM = {}; (cur && Array.isArray(cur.metrics) ? cur.metrics : []).forEach(function (m) { if (isObj(m) && m.id) oldM[m.id] = m; });
    const metrics = f.measurable.metrics.filter(function (m) { return m.name; }).map(function (m) {
      const id = m.id && oldM[m.id] ? m.id : mk("metric"), base = oldM[id] || {};
      const rec = Object.assign({}, base, { id: id, name: m.name, kind: m.kind, unit: m.unit, target: m.target, weight: m.weight });
      if (m.start !== "") { rec.start = m.start; if (rec.current === undefined) rec.current = m.current !== undefined ? m.current : m.start; } else if (base.start === undefined) delete rec.start;
      if (m.kind === "recurring") { delete rec.start; if (rec.current === undefined) rec.current = 0; }
      if (m.habitId) rec.habitId = m.habitId; else delete rec.habitId;
      if (m.current !== undefined && !m.source && m.start !== "") rec.current = m.current;                 // "where I am now", typed in the steps
      if (m.source) {
        rec.source = m.source.type === "tasks" ? { type: "tasks", auto: m.target === "" } : m.source;
        if (m.source.type === "tasks") { rec.kind = "number"; rec.unit = rec.unit || "points"; rec.start = 0; if (rec.current === undefined) rec.current = 0; if (m.target === "") rec.target = 0; }
        if (m.source.type === "reading") { rec.kind = "number"; rec.unit = rec.unit || "pages"; if (m.target === "") rec.target = 0; }
      } else delete rec.source;
      return rec;
    });
    const category = f.basics.category;
    const longTerm = f.basics.startDate && f.basics.targetDate ? GL.diffDays(f.basics.startDate, f.basics.targetDate) >= 330 : false;
    const framework = { v: 1, basics: f.basics, specific: f.specific, measurable: { how: f.measurable.how, startingPoint: f.measurable.startingPoint }, achievable: f.achievable, relevant: f.relevant, timebound: { reviewEvery: f.timebound.reviewEvery }, statement: f.statement, statementEdited: f.statementEdited, approvedAt: f.approvedAt || now };
    delete framework.basics.duration;
    const fields = { imageIds: f.basics.imageIds, name: f.basics.name, category: category, targetDate: f.basics.targetDate, startDate: f.basics.startDate, priority: f.basics.priority, description: f.specific.what.slice(0, 500),
      trackMode: metrics.length ? "metrics" : "milestones", hasNumericTarget: false, metrics: metrics, milestones: milestones, framework: framework, smart: legacySmart(f, cur && cur.smart), longTerm: longTerm, horizon: longTerm ? "long" : "short", updatedAt: now };
    let goal;
    if (cur) { goal = Object.assign({}, cur, fields); if (GL.priorityOf(cur) !== GL.priorityOf(goal)) goal.priorityShift = { from: GL.priorityOf(cur), to: GL.priorityOf(goal), at: now }; }
    else goal = Object.assign({ startValue: 0, currentValue: 0, targetValue: 0, unit: "", manualProgressPct: 0 }, fields, { id: mk("goal"), completed: false, createdAt: now, history: [], notes: [], obstacles: [], reviews: [] });
    if (!cur && !goal.longTerm) delete goal.longTerm;
    return { ok: true, goals: cur ? list0.map(function (g) { return g === cur ? goal : g; }) : list0.concat([goal]), goal: goal, changes: cur ? changes(cur, goal) : null };
  }

  // What changed in a goal that the approved plan depends on, so the plan can be offered a matching adjustment. -> { targetDate, checkpoints: { added, removed, moved, retitled }, metricsTargets }
  function changes(a, b) {
    const ca = {}, cb = {}; GL.milestones(a).forEach(function (m) { ca[m.id] = m; }); GL.milestones(b).forEach(function (m) { cb[m.id] = m; });
    const out = { targetDate: a.targetDate !== b.targetDate ? { from: a.targetDate || "", to: b.targetDate || "" } : null, added: [], removed: [], moved: [], retitled: [], metricTargets: [] };
    Object.keys(cb).forEach(function (k) { if (!ca[k]) out.added.push(cb[k]); else { if (ca[k].due !== cb[k].due) out.moved.push({ id: k, text: cb[k].text, from: ca[k].due, to: cb[k].due }); if (ca[k].text !== cb[k].text) out.retitled.push({ id: k, from: ca[k].text, to: cb[k].text }); } });
    Object.keys(ca).forEach(function (k) { if (!cb[k]) out.removed.push(ca[k]); });
    const ma = {}; GL.metrics(a).forEach(function (m) { ma[m.id] = m; });
    GL.metrics(b).forEach(function (m) { if (ma[m.id] && ma[m.id].target !== m.target) out.metricTargets.push({ id: m.id, name: m.name, from: ma[m.id].target, to: m.target }); });
    out.any = !!(out.targetDate || out.added.length || out.removed.length || out.moved.length || out.retitled.length || out.metricTargets.length);
    return out;
  }

  return {
    STEPS: STEPS, SMART_STEPS: SMART_STEPS, DURATIONS: DURATIONS, REVIEW_EVERY: REVIEW_EVERY, METRIC_KINDS: METRIC_KINDS, GUIDE: GUIDE, MAX: MAX,
    blank: blank, fromAiGoal: fromAiGoal, clean: clean, validate: validate, validateAll: validateAll, statement: statement, followUps: followUps, fromGoal: fromGoal, save: save, changes: changes,
    durationLabel: durationLabel, targetFromDuration: targetFromDuration, durationKey: durationKey, addMonths: addMonths, hasCycle: hasCycle, longDate: longDate, fmtNum: fmtNum
  };
});
