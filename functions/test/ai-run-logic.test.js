"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../../js/ai-run-logic.js");

const NOW = Date.UTC(2026, 11, 3, 15);
const DAY = 86400000;
const mk = () => { let n = 0; return (p) => p + "_" + (++n); };

test("settings start with everything on, and reading never loses or invents a switch", () => {
  const s = R.readSettings(null);
  assert.equal(s.master, true);
  assert.deepEqual(Object.keys(s.features).sort(), R.FEATURES.map((f) => f.key).sort());
  assert.ok(Object.values(s.features).every((v) => v === true));
  assert.deepEqual(s.protected, []);
  const r = R.readSettings({ master: false, features: { daily: false, nonsense: false, weekly: "no" }, protected: [{ id: "a", label: "  Sleep ", days: [1, 1, 9, "x", 3], start: "22:30", end: "06:30" }, { id: "b", start: "bad", end: "07:00" }] });
  assert.equal(r.master, false);
  assert.equal(r.features.daily, false);
  assert.equal(r.features.weekly, true, "only real booleans count");
  assert.ok(!("nonsense" in r.features));
  assert.deepEqual(r.protected, [{ id: "a", label: "Sleep", days: [1, 3], start: "22:30", end: "06:30" }], "a bad entry is left out, the days are cleaned");
});

test("each feature can be switched on and off on its own", () => {
  let s = R.readSettings(null);
  s = R.setFeature(s, "monthly", false, NOW);
  assert.equal(R.enabled(s, "monthly"), false);
  assert.equal(R.enabled(s, "weekly"), true);
  assert.equal(s.updatedAt, NOW);
  assert.equal(R.setFeature(s, "bogus", false, NOW), s);
  s = R.setMaster(s, false, NOW + 1);
  assert.equal(R.enabled(s, "weekly"), false, "the master switch turns all of them off");
  assert.equal(R.enabled(s, "assistant"), false);
  assert.equal(R.enabled(R.readSettings(null), "assistant"), true, "the assistant and goal creation have no separate switch");
});

test("turning prioritisation or habits off removes those kinds of change from a proposal", () => {
  const ops = [{ op: "task.create" }, { op: "day.top3" }, { op: "week.top3" }, { op: "habit.create" }];
  let s = R.setFeature(R.readSettings(null), "prioritization", false, NOW);
  assert.deepEqual(R.filterOps(ops, s).map((o) => o.op), ["task.create", "habit.create"]);
  s = R.setFeature(s, "habits", false, NOW);
  assert.deepEqual(R.filterOps(ops, s).map((o) => o.op), ["task.create"]);
  assert.equal(R.filterOps(ops, R.readSettings(null)).length, 4);
});

test("protected times are checked before they are saved", () => {
  const s = R.readSettings(null), id = mk();
  assert.match(R.addProtected(s, { label: "", start: "22:00", end: "06:00" }, NOW, id).error, /name/);
  assert.match(R.addProtected(s, { label: "Sleep", start: "", end: "06:00" }, NOW, id).error, /start and an end/);
  assert.match(R.addProtected(s, { label: "Sleep", start: "06:00", end: "06:00" }, NOW, id).error, /can't be the same/);
  const ok = R.addProtected(s, { label: "Sleep", start: "22:30", end: "06:30", days: [] }, NOW, id);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.settings.protected[0].days, [0, 1, 2, 3, 4, 5, 6], "no days chosen means every day");
  assert.equal(R.removeProtected(ok.settings, ok.item.id, NOW + 1).protected.length, 0);
  let big = s; for (let i = 0; i < R.MAX_PROTECTED; i++) big = R.addProtected(big, { label: "P" + i, start: "10:00", end: "11:00" }, NOW, id).settings;
  assert.match(R.addProtected(big, { label: "One more", start: "10:00", end: "11:00" }, NOW, id).error, /12 protected times/);
});

test("learned insights are kept short, not repeated, and can be removed", () => {
  const id = mk();
  let s = R.addInsight(R.readSettings(null), "Hard work goes best before noon.", NOW, id);
  s = R.addInsight(s, "  hard work goes best before NOON. ", NOW, id);
  assert.equal(s.insights.length, 1);
  s = R.addInsight(s, "x".repeat(400), NOW, id);
  assert.equal(s.insights[0].text.length, 200);
  assert.equal(R.removeInsight(s, s.insights[0].id, NOW).insights.length, 1);
});

test("one plan per period: a running, proposed or applied run is reused", () => {
  const key = "monthly|2026-12";
  const base = R.newRun({ id: "r1", kind: "monthly", key: key, now: NOW });
  assert.equal(R.findReusable([base], key, NOW + 1000).id, "r1", "a request in flight");
  assert.equal(R.findReusable([base], key, NOW + R.RUNNING_STALE_MS + 1), null, "a request that never finished is not reused");
  const proposed = Object.assign({}, base, { status: "proposed", result: { summary: "x" } });
  assert.ok(R.findReusable([proposed], key, NOW + 5 * DAY));
  assert.equal(R.findReusable([proposed], key, NOW + 11 * DAY), null, "an old proposal is not");
  assert.ok(R.findReusable([Object.assign({}, base, { status: "applied" })], key, NOW + 40 * DAY), "an applied plan is the plan for its period");
  assert.equal(R.findReusable([Object.assign({}, base, { status: "dismissed" })], key, NOW), null);
  assert.equal(R.findReusable([proposed], "", NOW), null, "a request with no period is never reused");
  assert.equal(R.findReusable([proposed], "monthly|2027-01", NOW), null);
});

test("automatic generation: only when allowed, signed in, set up, and not already asked for that period", () => {
  const key = "weekly|2026-11-30", settings = R.readSettings(null), state = R.readState(null);
  const base = { kind: "weekly", key: key, settings: settings, runs: [], state: state, signedIn: true, now: NOW };
  assert.equal(R.autoDecision(base).go, true);
  assert.equal(R.autoDecision(Object.assign({}, base, { signedIn: false })).go, false);
  assert.equal(R.autoDecision(Object.assign({}, base, { settings: R.setFeature(settings, "weekly", false, NOW) })).go, false);
  assert.equal(R.autoDecision(Object.assign({}, base, { settings: R.setMaster(settings, false, NOW) })).go, false);
  assert.equal(R.autoDecision(Object.assign({}, base, { kind: "assistant", key: "" })).go, false, "the assistant never starts by itself");
  for (const status of ["running", "proposed", "applied", "dismissed"]) {
    const run = Object.assign(R.newRun({ id: "r", kind: "weekly", key: key, now: NOW - 1000 }), { status: status });
    assert.equal(R.autoDecision(Object.assign({}, base, { runs: [run] })).go, false, status + " counts as asked");
  }
  const failed = Object.assign(R.newRun({ id: "r", kind: "weekly", key: key, now: NOW - 5 * 60000 }), { status: "failed" });
  assert.equal(R.autoDecision(Object.assign({}, base, { runs: [failed] })).go, false, "a failure a moment ago is not retried at once");
  assert.equal(R.autoDecision(Object.assign({}, base, { runs: [Object.assign({}, failed, { updatedAt: NOW - 2 * 3600000 })] })).go, true, "but is, later");
});

test("a server that is not set up, or keeps failing, is left alone for a while", () => {
  let st = R.readState(null);
  st = R.noteFailure(st, { kind: "notSetup", message: "no key" }, NOW);
  assert.equal(st.backend, "notSetup");
  assert.match(R.backendBlocked(st, NOW + 1000), /isn't set up/);
  assert.equal(R.backendBlocked(st, NOW + 7 * 3600000), "", "checked again after six hours");
  let f = R.readState(null);
  f = R.noteFailure(f, { kind: "unavailable", message: "down" }, NOW);
  assert.equal(R.backendBlocked(f, NOW + 1000), "", "one failure is not enough");
  f = R.noteFailure(f, { kind: "unavailable", message: "down" }, NOW + 10);
  assert.match(R.backendBlocked(f, NOW + 1000), /failing/);
  assert.equal(R.backendBlocked(R.noteSuccess(f, NOW + 5), NOW + 1000), "", "a success clears it");
  assert.equal(R.readState({ backend: "bogus" }).backend, "unknown");
});

test("the history stays small and an applied run keeps only what Undo needs", () => {
  const old = Object.assign(R.newRun({ id: "old", kind: "daily", key: "daily|x", now: NOW - 100 * DAY }), { status: "applied" });
  const stale = Object.assign(R.newRun({ id: "stale", kind: "daily", key: "daily|y", now: NOW - 20 * DAY }), { status: "dismissed", result: { summary: "kept words" } });
  const applied = Object.assign(R.newRun({ id: "app", kind: "weekly", key: "weekly|z", now: NOW - DAY }), { status: "applied", result: { summary: "Week plan", ops: [1, 2, 3] }, applied: { undo: { run: "app" } } });
  const fresh = Object.assign(R.newRun({ id: "fresh", kind: "weekly", key: "weekly|w", now: NOW - 3600000 }), { status: "proposed", result: { summary: "New", ops: [1] } });
  const hung = R.newRun({ id: "hung", kind: "daily", key: "daily|q", now: NOW - 10 * 60000 });
  const out = R.prune([old, stale, applied, fresh, hung], NOW);
  assert.deepEqual(out.map((r) => r.id).sort(), ["app", "fresh", "hung", "stale"], "runs older than 90 days go");
  const byId = Object.fromEntries(out.map((r) => [r.id, r]));
  assert.equal(byId.app.result, undefined);
  assert.equal(byId.app.summary, "Week plan");
  assert.deepEqual(byId.app.applied, { undo: { run: "app" } });
  assert.equal(byId.stale.result, undefined, "an old dismissed proposal drops its body");
  assert.ok(byId.fresh.result, "a recent proposal keeps it");
  assert.equal(byId.hung.status, "failed", "a request that never finished is marked failed");
  const many = []; for (let i = 0; i < 120; i++) many.push(Object.assign(R.newRun({ id: "r" + i, kind: "daily", key: "d" + i, now: NOW - i * 1000 }), { status: "dismissed" }));
  assert.equal(R.prune(many, NOW).length, R.MAX_RUNS);
});

test("pending proposals are the recent ones that still have their body, newest first", () => {
  const a = Object.assign(R.newRun({ id: "a", kind: "weekly", key: "k1", now: NOW - 2 * DAY }), { status: "proposed", result: { summary: "a" } });
  const b = Object.assign(R.newRun({ id: "b", kind: "monthly", key: "k2", now: NOW - DAY }), { status: "proposed", result: { summary: "b" } });
  const c = Object.assign(R.newRun({ id: "c", kind: "daily", key: "k3", now: NOW }), { status: "applied" });
  assert.deepEqual(R.pending([a, b, c], NOW).map((r) => r.id), ["b", "a"]);
});

test("errors from the server become plain sentences that say what to do", () => {
  const f = (code, message) => R.friendlyError({ code: "functions/" + code, message: message });
  assert.equal(f("unauthenticated", "x").kind, "signedOut");
  assert.equal(f("not-found", "function not found").kind, "notSetup");
  assert.match(f("not-found", "").message, /functions\/README\.md/);
  assert.equal(f("internal", "internal").kind, "notSetup", "the SDK's bare 'internal' means nothing answered");
  assert.equal(f("failed-precondition", "AI isn't set up on your JARVIS server yet. Add the ANTHROPIC_API_KEY secret").kind, "notSetup");
  assert.equal(f("resource-exhausted", "You've reached today's limit of 60 AI requests.").message, "You've reached today's limit of 60 AI requests.", "the server's own safe message is shown");
  assert.equal(f("deadline-exceeded", "").kind, "timeout");
  assert.equal(f("unavailable", "").kind, "offline");
  assert.match(R.friendlyError(new Error("Failed to fetch")).message, /Check your connection/);
  assert.match(R.friendlyError({}).message, /Nothing was changed/);
  assert.equal(R.friendlyError({ kind: "invalid", message: "bad" }).message, "bad");
});

test("the assistant's conversation is kept short", () => {
  let chat = [];
  for (let i = 0; i < 60; i++) chat = R.appendChat(chat, { role: i % 2 ? "assistant" : "user", text: "m" + i + "x".repeat(2000), at: i });
  assert.equal(chat.length, 40);
  assert.equal(chat[39].text.length, 1500);
  assert.deepEqual(R.readChat([{ role: "system", text: "no" }, { role: "user", text: "yes" }, 5]), [{ role: "user", text: "yes" }]);
});
