/* ==========================================================================
   JARVIS — AI planning: settings, the history of what was proposed, and when it may run on its own (pure functions; no page, storage
   or network, so they can be tested outside the browser).

   Storage (see backup-logic.js):
     jarvisAiSettings  one record  { updatedAt, master, features: { breakdown, monthly, weekly, daily, prioritization, rescheduling,
                                      habits, review, progress }, protected: [{ id, label, days, start, end }], insights: [{ id, text, at }] }
                       backed up, newest copy wins.
     jarvisAiRuns      a list of runs { id, kind, key, input, status, createdAt, updatedAt, auto, model, tokens, result?, applied? }
                       backed up, matched by id. A run is one request to the AI and what became of it: proposed, applied, dismissed,
                       undone, failed, or running. Its `key` is the period it was for ("monthly|2026-12", "weekly|2026-11-30",
                       "daily|2026-12-03", "breakdown|<goal id>"), so there is never a second automatic plan for the same period,
                       on this phone or another one that has synced.
     jarvisAiState     this phone only: whether the server answered last time (set up, not set up, failing), so the app does not
                       keep asking a server that has no key.
     jarvisAiChat      this phone only: the assistant conversation.

   Nothing runs on its own unless: the master switch and that feature's switch are on, you are signed in, the server has not recently
   said it is not set up, and no run exists yet for that period (a dismissed one counts: "Not now" is an answer).
   ========================================================================== */

(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.JarvisAiRun = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const KEYS = { settings: "jarvisAiSettings", runs: "jarvisAiRuns", state: "jarvisAiState", chat: "jarvisAiChat" };
  const FEATURES = [
    { key: "breakdown", label: "Automatic SMART goal breakdown", hint: "After you approve a long-term goal, prepare its roadmap, quarterly, monthly and weekly goals and first tasks for you to review." },
    { key: "monthly", label: "Monthly goal generation", hint: "On the first open of a month, prepare that month's goals from your quarterly priorities and last month's progress." },
    { key: "weekly", label: "Weekly goal generation", hint: "On the first open of a week, prepare a weekly plan with goals, steps and a realistic schedule." },
    { key: "daily", label: "Daily plan generation", hint: "When you open the Daily plan, prepare the day with your top three and time blocks." },
    { key: "prioritization", label: "Task prioritization", hint: "Let plans recommend your top three for the day and the week." },
    { key: "rescheduling", label: "Rescheduling suggestions", hint: "Suggest what to do with tasks you missed: move, split, re-rank or put away." },
    { key: "habits", label: "Habit suggestions", hint: "Let plans suggest supporting habits (you approve each one)." },
    { key: "review", label: "Review analysis", hint: "After you finish a daily or weekly review, look for patterns and suggest practical adjustments." },
    { key: "progress", label: "Goal progress recommendations", hint: "Say whether each goal looks on track and what to do next." }
  ];
  const KIND_FEATURE = { smart_goal: "", breakdown: "breakdown", monthly: "monthly", weekly: "weekly", daily: "daily", reschedule: "rescheduling", review: "review", progress: "progress", assistant: "" };
  const MAX_PROTECTED = 12, MAX_INSIGHTS = 12, MAX_RUNS = 80, MAX_CHAT = 40;
  const DAY_MS = 86400000;
  const KEEP_PROPOSAL_DAYS = 10, KEEP_RESULT_DAYS = 14, KEEP_RUN_DAYS = 90, RUNNING_STALE_MS = 3 * 60000;
  const NOT_SETUP_RECHECK_MS = 6 * 3600000, FAIL_BACKOFF_MS = 60 * 60000, MAX_FAILS = 2;

  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function list(v) { return Array.isArray(v) ? v : []; }
  function oneLine(v, max) { return String(v === undefined || v === null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max); }
  function isTime(s) { return typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s); }

  /* ---------------- settings ---------------- */

  function defaultFeatures() { const f = {}; FEATURES.forEach(function (x) { f[x.key] = true; }); return f; }
  function readSettings(raw) {
    const r = isObj(raw) ? raw : {}, feats = defaultFeatures();
    FEATURES.forEach(function (x) { if (isObj(r.features) && typeof r.features[x.key] === "boolean") feats[x.key] = r.features[x.key]; });
    const prot = list(r.protected).filter(function (p) { return isObj(p) && typeof p.id === "string" && isTime(p.start) && isTime(p.end); }).slice(0, MAX_PROTECTED).map(function (p) {
      return { id: p.id, label: oneLine(p.label, 30) || "Protected time", days: cleanDays(p.days), start: p.start, end: p.end };
    });
    const ins = list(r.insights).filter(function (x) { return isObj(x) && typeof x.id === "string" && oneLine(x.text, 200); }).slice(0, MAX_INSIGHTS).map(function (x) { return { id: x.id, text: oneLine(x.text, 200), at: Number(x.at) || 0 }; });
    return { updatedAt: Number(r.updatedAt) || 0, master: r.master === false ? false : true, features: feats, protected: prot, insights: ins };
  }
  function cleanDays(d) { const out = []; list(d).forEach(function (x) { const n = Number(x); if (Number.isInteger(n) && n >= 0 && n <= 6 && out.indexOf(n) === -1) out.push(n); }); return out.length ? out.sort() : [0, 1, 2, 3, 4, 5, 6]; }
  function stamp(s, now) { return Object.assign({}, s, { updatedAt: now }); }
  function setMaster(s, on, now) { return stamp(Object.assign({}, s, { master: !!on }), now); }
  function setFeature(s, key, on, now) {
    if (!FEATURES.some(function (x) { return x.key === key; })) return s;
    return stamp(Object.assign({}, s, { features: Object.assign({}, s.features, (function () { const o = {}; o[key] = !!on; return o; })()) }), now);
  }
  // A protected time: { label, days, start, end }. An end earlier than the start runs past midnight (sleep).
  function addProtected(s, p, now, makeId) {
    const label = oneLine(p && p.label, 30), start = p && p.start, end = p && p.end;
    if (!label) return { ok: false, error: "Give it a name, for example Sleep." };
    if (!isTime(start) || !isTime(end)) return { ok: false, error: "Choose a start and an end time." };
    if (start === end) return { ok: false, error: "The start and the end can't be the same." };
    if (s.protected.length >= MAX_PROTECTED) return { ok: false, error: "You can keep " + MAX_PROTECTED + " protected times. Remove one first." };
    const rec = { id: makeId("pt"), label: label, days: cleanDays(p.days), start: start, end: end };
    return { ok: true, settings: stamp(Object.assign({}, s, { protected: s.protected.concat([rec]) }), now), item: rec };
  }
  function removeProtected(s, id, now) { return stamp(Object.assign({}, s, { protected: s.protected.filter(function (p) { return p.id !== id; }) }), now); }
  function addInsight(s, text, now, makeId) {
    const t = oneLine(text, 200);
    if (!t) return s;
    if (s.insights.some(function (x) { return x.text.toLowerCase() === t.toLowerCase(); })) return s;
    return stamp(Object.assign({}, s, { insights: [{ id: makeId("in"), text: t, at: now }].concat(s.insights).slice(0, MAX_INSIGHTS) }), now);
  }
  function removeInsight(s, id, now) { return stamp(Object.assign({}, s, { insights: s.insights.filter(function (x) { return x.id !== id; }) }), now); }
  function featureOf(kind) { return KIND_FEATURE[kind] || ""; }
  function enabled(s, kind) { if (!s.master) return false; const f = featureOf(kind); return !f || s.features[f] !== false; }
  // The proposal without the kinds of change you have switched off.
  function filterOps(ops, s) {
    return list(ops).filter(function (op) {
      if ((op.op === "day.top3" || op.op === "week.top3") && s.features.prioritization === false) return false;
      if (op.op === "habit.create" && s.features.habits === false) return false;
      return true;
    });
  }

  /* ---------------- runs ---------------- */

  function readRuns(raw) { return list(raw).filter(function (r) { return isObj(r) && typeof r.id === "string" && r.id && typeof r.kind === "string"; }); }
  function newRun(o) {
    const now = o.now;
    return { id: o.id, kind: o.kind, key: o.key || "", input: o.input || {}, status: "running", createdAt: now, updatedAt: now, auto: !!o.auto, today: o.today || "" };
  }
  function put(runs, run) { const has = runs.some(function (r) { return r.id === run.id; }); return has ? runs.map(function (r) { return r.id === run.id ? run : r; }) : runs.concat([run]); }
  function patch(runs, id, p, now) { return runs.map(function (r) { return r.id === id ? Object.assign({}, r, p, { updatedAt: now }) : r; }); }
  function byId(runs, id) { return runs.filter(function (r) { return r.id === id; })[0] || null; }
  // A run for the same period that is still useful: running, proposed (not too old) or applied. One plan per period.
  function findReusable(runs, key, now) {
    if (!key) return null;
    const hits = runs.filter(function (r) {
      if (r.key !== key) return false;
      if (r.status === "running") return now - r.updatedAt < RUNNING_STALE_MS;
      if (r.status === "proposed") return now - r.updatedAt < KEEP_PROPOSAL_DAYS * DAY_MS;
      return r.status === "applied";
    });
    hits.sort(function (a, b) { return b.updatedAt - a.updatedAt; });
    return hits[0] || null;
  }
  // The latest run for a period whatever became of it, or null: a dismissed or failed one still counts as "already asked this period".
  function latestFor(runs, key) {
    const hits = runs.filter(function (r) { return r.key === key && r.status !== "undone"; });
    hits.sort(function (a, b) { return b.updatedAt - a.updatedAt; });
    return hits[0] || null;
  }
  function pending(runs, now) {
    return runs.filter(function (r) { return r.status === "proposed" && now - r.updatedAt < KEEP_PROPOSAL_DAYS * DAY_MS && r.result; }).sort(function (a, b) { return b.updatedAt - a.updatedAt; });
  }
  // Keeps the history small: old proposals and results go, applied runs keep only what Undo needs.
  function prune(runs, now) {
    let out = runs.filter(function (r) { return now - r.updatedAt < KEEP_RUN_DAYS * DAY_MS; }).map(function (r) {
      if (r.status === "running" && now - r.updatedAt >= RUNNING_STALE_MS) return Object.assign({}, r, { status: "failed", error: "It did not finish." });
      if (r.result && (r.status === "applied" || r.status === "undone" || now - r.updatedAt >= KEEP_RESULT_DAYS * DAY_MS)) {
        const c = Object.assign({}, r); delete c.result; c.summary = r.summary || (r.result && r.result.summary) || ""; return c;
      }
      return r;
    });
    if (out.length > MAX_RUNS) out = out.sort(function (a, b) { return b.updatedAt - a.updatedAt; }).slice(0, MAX_RUNS);
    return out;
  }

  /* ---------------- the server's state, and when to try on your own ---------------- */

  function readState(raw) {
    const r = isObj(raw) ? raw : {};
    return { backend: ["ready", "notSetup", "error", "unknown"].indexOf(r.backend) !== -1 ? r.backend : "unknown", checkedAt: Number(r.checkedAt) || 0, fails: Number(r.fails) || 0, lastError: oneLine(r.lastError, 200) };
  }
  function noteSuccess(st, now) { return { backend: "ready", checkedAt: now, fails: 0, lastError: "" }; }
  function noteFailure(st, err, now) {
    const setup = err && err.kind === "notSetup";
    return { backend: setup ? "notSetup" : "error", checkedAt: now, fails: setup ? st.fails : st.fails + 1, lastError: oneLine(err && err.message, 200) };
  }
  // Is it worth trying the server on its own right now? (A person pressing a button always may.)
  function backendBlocked(st, now) {
    if (st.backend === "notSetup" && now - st.checkedAt < NOT_SETUP_RECHECK_MS) return "AI isn't set up on your JARVIS server yet.";
    if (st.backend === "error" && st.fails >= MAX_FAILS && now - st.checkedAt < FAIL_BACKOFF_MS) return "The AI service has been failing; it will try again later.";
    return "";
  }
  // -> { go, why }
  function autoDecision(o) {
    const s = o.settings;
    if (!o.signedIn) return { go: false, why: "signed out" };
    if (!enabled(s, o.kind) || !featureOf(o.kind)) return { go: false, why: "switched off" };
    const blocked = backendBlocked(o.state, o.now);
    if (blocked) return { go: false, why: blocked };
    if (!o.key) return { go: false, why: "no period" };
    if (latestFor(o.runs, o.key) && latestFor(o.runs, o.key).status !== "failed") return { go: false, why: "already asked for this period" };
    const failed = latestFor(o.runs, o.key);
    if (failed && failed.status === "failed" && o.now - failed.updatedAt < 30 * 60000) return { go: false, why: "failed a moment ago" };
    return { go: true, why: "" };
  }

  /* ---------------- what the person is told when it goes wrong ---------------- */

  // err: what the Firebase callable rejected with ({ code: "functions/...", message }) or a plain Error.
  function friendlyError(err) {
    const code = String((err && err.code) || "").replace(/^functions\//, ""), msg = String((err && err.message) || "");
    if (err && err.kind === "invalid") return { kind: "invalid", message: msg };
    if (code === "unauthenticated" || /Sign in to JARVIS/.test(msg)) return { kind: "signedOut", message: "Sign in to JARVIS to use AI planning." };
    if (code === "not-found") return { kind: "notSetup", message: "AI planning isn't deployed on your JARVIS server yet. The steps are in functions/README.md (step B3)." };
    if (code === "failed-precondition" && /isn't set up|ANTHROPIC_API_KEY/.test(msg)) return { kind: "notSetup", message: "AI isn't set up on your JARVIS server yet. Add the ANTHROPIC_API_KEY secret and redeploy (functions/README.md, step B3)." };
    if (code === "internal" && (msg === "internal" || msg === "INTERNAL" || msg === "")) return { kind: "notSetup", message: "JARVIS couldn't reach its AI function. It may not be deployed yet (functions/README.md, step B3)." };
    if (code === "deadline-exceeded") return { kind: "timeout", message: "That took too long. Try again, or ask for a smaller plan." };
    if (code === "unavailable" && !/AI service|Couldn't reach the AI/.test(msg)) return { kind: "offline", message: "Couldn't reach your JARVIS server. Check your connection and try again." };
    if (["failed-precondition", "resource-exhausted", "unavailable", "aborted", "invalid-argument", "permission-denied", "internal"].indexOf(code) !== -1 && msg) return { kind: code, message: msg };
    if (/network|offline|Failed to fetch/i.test(msg)) return { kind: "offline", message: "Couldn't reach your JARVIS server. Check your connection and try again." };
    return { kind: "unknown", message: msg && msg.length < 200 ? msg : "Something went wrong while preparing that. Nothing was changed." };
  }

  /* ---------------- the assistant's conversation ---------------- */

  function readChat(raw) { return list(raw).filter(function (m) { return isObj(m) && (m.role === "user" || m.role === "assistant") && typeof m.text === "string"; }).slice(-MAX_CHAT); }
  function appendChat(chat, msg) { return readChat(chat).concat([Object.assign({ at: msg.at || 0 }, msg, { text: String(msg.text).slice(0, 1500) })]).slice(-MAX_CHAT); }

  return {
    KEYS: KEYS, FEATURES: FEATURES, KIND_FEATURE: KIND_FEATURE, MAX_PROTECTED: MAX_PROTECTED, MAX_RUNS: MAX_RUNS, KEEP_PROPOSAL_DAYS: KEEP_PROPOSAL_DAYS, RUNNING_STALE_MS: RUNNING_STALE_MS,
    readSettings: readSettings, setMaster: setMaster, setFeature: setFeature, addProtected: addProtected, removeProtected: removeProtected, addInsight: addInsight, removeInsight: removeInsight,
    featureOf: featureOf, enabled: enabled, filterOps: filterOps,
    readRuns: readRuns, newRun: newRun, put: put, patch: patch, byId: byId, findReusable: findReusable, latestFor: latestFor, pending: pending, prune: prune,
    readState: readState, noteSuccess: noteSuccess, noteFailure: noteFailure, backendBlocked: backendBlocked, autoDecision: autoDecision,
    friendlyError: friendlyError, readChat: readChat, appendChat: appendChat
  };
});
