"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const ai = require("../lib/ai");
const schemas = require("../lib/ai-schemas");
const { ServerError } = require("../lib/errors");
const { OWNER, KEY, fakeDb, deps } = require("./helpers");

// These tests use a stand-in for the Anthropic client. They show what THIS code sends and what it does with each kind of answer.
// They do not show what the live API does with the request.

const TODAY = "2026-12-03";
const CONTEXT = { today: TODAY, goals: [{ id: "goal_1", name: "Reach $100k" }], tasks: { open: [{ id: "task_1", text: "Email the supplier" }] } };

function goalAnswer(over) {
  return Object.assign({
    summary: "A clear goal with a three-step path.", questions: [], notes: [],
    ops: [{ op: "goal.create", ref: "g1", name: "Reach $100k revenue", description: null, category: "business", priority: "high", due: "2028-12-01", trackMode: "numeric", unit: "$", startValue: null, targetValue: 100000,
      specific: "Reach $100k in sales", measurable: "Monthly sales total", achievable: "Grow in steps", relevant: "Supports the 5-year vision", startingPoint: null, obstacles: ["Time"], resources: ["Inventory"],
      milestones: [{ text: "First $1k", due: "2027-03-01" }], why: "It turns the vision into a number." }]
  }, over || {});
}
function reply(obj, over) {
  return Object.assign({ model: "claude-opus-5-5", stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(obj) }], usage: { input_tokens: 2100, output_tokens: 640 } }, over || {});
}
// answers: a list of replies, or { throws: { status, name, message } }; every request is kept in .requests
function fakeClient(answers) {
  const requests = [];
  const client = { requests, beta: { messages: { create: async (req) => {
    requests.push(req);
    const a = answers.length > 1 ? answers.shift() : answers[0];
    if (a && a.throws) { const e = new Error(a.throws.message || "upstream"); e.status = a.throws.status; e.name = a.throws.name || "Error"; throw e; }
    return a;
  } } } };
  return client;
}
function d(client, over) {
  return deps(Object.assign({ makeClient: (key) => { client.keyUsed = key; return client; }, model: "claude-opus-5-5", dailyLimit: 60 }, over));
}
function run(over) {
  return Object.assign({ action: "run", task: "smart_goal", requestId: "req_abcdefgh_1", input: { text: "I want to make $100k from Gratiel in two years" }, context: CONTEXT, today: TODAY }, over || {});
}

test("only the owner may use it", async () => {
  await assert.rejects(ai.handle(null, run(), d(fakeClient([reply(goalAnswer())]))), (e) => e instanceof ServerError && e.code === "unauthenticated");
  await assert.rejects(ai.handle("someone-else", run(), d(fakeClient([reply(goalAnswer())]))), (e) => e.code === "permission-denied");
  await assert.rejects(ai.handle(OWNER, { action: "nope" }, d(fakeClient([]))), (e) => e.code === "invalid-argument");
});

test("status says whether a key is set, which model, and how much of today's limit is used", async () => {
  const c = fakeClient([reply(goalAnswer())]);
  const s0 = await ai.handle(OWNER, { action: "status" }, d(c));
  assert.deepEqual([s0.configured, s0.model, s0.usedToday, s0.limit], [true, "claude-opus-5-5", 0, 60]);
  assert.ok(s0.tasks.includes("daily") && s0.tasks.includes("assistant"));
  await ai.handle(OWNER, run(), d(c));
  const s1 = await ai.handle(OWNER, { action: "status" }, d(c, { db: fakeDb() }));
  assert.equal(s1.usedToday, 0, "a different database starts at 0");
  const noKey = await ai.handle(OWNER, { action: "status" }, d(c, { apiKey: "" }));
  assert.equal(noKey.configured, false);
});

test("a run sends exactly the documented request, with the key only in the client", async () => {
  const c = fakeClient([reply(goalAnswer())]);
  const out = await ai.handle(OWNER, run(), d(c));
  assert.equal(out.ok, true);
  assert.equal(c.keyUsed, KEY);
  const req = c.requests[0];
  assert.equal(req.model, "claude-opus-5-5");
  assert.deepEqual(req.thinking, { type: "adaptive" });
  assert.equal(req.output_config.effort, "medium");
  assert.equal(req.output_config.format.type, "json_schema");
  assert.deepEqual(req.output_config.format.schema, schemas.buildSchema("smart_goal"));
  assert.deepEqual(req.betas, [ai.FALLBACK_BETA]);
  assert.equal(req.fallbacks, "default");
  assert.equal(req.max_tokens, schemas.TASKS.smart_goal.maxTokens);
  ["temperature", "top_p", "top_k", "tool_choice"].forEach((k) => assert.ok(!(k in req), k + " must not be sent"));
  assert.match(req.system, /Never invent facts/);
  assert.match(req.system, /Task: turn what the person said/);
  assert.equal(req.messages.length, 1);
  assert.equal(req.messages[0].role, "user");
  assert.match(req.messages[0].content, /<request kind="smart_goal">/);
  assert.match(req.messages[0].content, /Reach \$100k/);
  assert.ok(!JSON.stringify(req).includes(KEY), "the key is never part of the request body");
});

test("the answer is checked before it is returned, and usage is recorded", async () => {
  const db = fakeDb();
  const c = fakeClient([reply(goalAnswer())]);
  const out = await ai.handle(OWNER, run(), d(c, { db }));
  assert.equal(out.task, "smart_goal");
  assert.equal(out.result.ops[0].name, "Reach $100k revenue");
  assert.equal(out.result.ops[0].startValue, undefined, "no starting number is made up");
  assert.deepEqual([out.meta.model, out.meta.inputTokens, out.meta.outputTokens, out.meta.fallback], ["claude-opus-5-5", 2100, 640, false]);
  const usage = db.store.get("aiUsage/" + OWNER + "_2026-10-14");
  assert.deepEqual([usage.requests, usage.inputTokens, usage.outputTokens], [1, 2100, 640]);
  assert.equal(db.store.get("aiResults/" + OWNER + "_req_abcdefgh_1").status, "done");
});

test("the same request id gives back the same answer and is not billed twice", async () => {
  const db = fakeDb(), c = fakeClient([reply(goalAnswer())]);
  const first = await ai.handle(OWNER, run(), d(c, { db }));
  const again = await ai.handle(OWNER, run({ input: { text: "different words, same id" } }), d(c, { db }));
  assert.equal(c.requests.length, 1, "Claude was asked once");
  assert.equal(again.meta.repeated, true);
  assert.deepEqual(again.result, first.result);
  assert.equal(db.store.get("aiUsage/" + OWNER + "_2026-10-14").requests, 1);
});

test("a request that is still running is not started twice, but a dead one can be repeated", async () => {
  const live = fakeDb({ ["aiResults/" + OWNER + "_req_abcdefgh_1"]: { status: "running", startedAt: new Date("2026-10-14T14:59:00Z").getTime() } });
  const c1 = fakeClient([reply(goalAnswer())]);
  await assert.rejects(ai.handle(OWNER, run(), d(c1, { db: live })), (e) => e.code === "aborted" && /still being prepared/.test(e.message));
  assert.equal(c1.requests.length, 0);
  const dead = fakeDb({ ["aiResults/" + OWNER + "_req_abcdefgh_1"]: { status: "running", startedAt: new Date("2026-10-14T14:00:00Z").getTime() } });
  const c2 = fakeClient([reply(goalAnswer())]);
  const out = await ai.handle(OWNER, run(), d(c2, { db: dead }));
  assert.equal(out.ok, true);
  assert.equal(c2.requests.length, 1);
});

test("the daily limit stops requests before anything is sent", async () => {
  const db = fakeDb({ ["aiUsage/" + OWNER + "_2026-10-14"]: { requests: 3 } });
  const c = fakeClient([reply(goalAnswer())]);
  await assert.rejects(ai.handle(OWNER, run(), d(c, { db, dailyLimit: 3 })), (e) => e.code === "resource-exhausted" && /limit of 3/.test(e.message));
  assert.equal(c.requests.length, 0);
});

test("with no key set nothing is sent and the message says how to fix it", async () => {
  const c = fakeClient([reply(goalAnswer())]);
  await assert.rejects(ai.handle(OWNER, run(), d(c, { apiKey: "" })), (e) => e.code === "failed-precondition" && /ANTHROPIC_API_KEY/.test(e.message));
  assert.equal(c.requests.length, 0);
});

test("bad requests are refused before any money is spent", async () => {
  const c = fakeClient([reply(goalAnswer())]);
  await assert.rejects(ai.handle(OWNER, run({ task: "nope" }), d(c)), (e) => e.code === "invalid-argument");
  await assert.rejects(ai.handle(OWNER, run({ requestId: "x" }), d(c)), (e) => e.code === "invalid-argument");
  await assert.rejects(ai.handle(OWNER, run({ input: null }), d(c)), (e) => e.code === "invalid-argument");
  await assert.rejects(ai.handle(OWNER, run({ input: { text: "x".repeat(13000) } }), d(c)), (e) => e.code === "invalid-argument");
  await assert.rejects(ai.handle(OWNER, run({ context: { blob: "x".repeat(ai.MAX_CONTEXT_CHARS + 1) } }), d(c)), (e) => e.code === "invalid-argument" && /too much saved information/.test(e.message));
  assert.equal(c.requests.length, 0);
});

test("when the service says no, the person gets a plain message and the attempt is not counted", async () => {
  const cases = [
    [{ status: 401, message: "invalid x-api-key sk-ant-SECRET" }, "failed-precondition", /key was rejected/],
    [{ status: 429, message: "rate_limit" }, "resource-exhausted", /busy/],
    [{ status: 529, message: "overloaded" }, "unavailable", /problem/],
    [{ status: 500, message: "boom" }, "unavailable", /problem/],
    [{ status: 400, message: "bad schema detail" }, "internal", /could not accept/],
    [{ name: "APIConnectionTimeoutError", message: "Request timed out." }, "unavailable", /Couldn't reach/]
  ];
  for (const [err, code, re] of cases) {
    const db = fakeDb(), c = fakeClient([{ throws: err }]), dep = d(c, { db });
    await assert.rejects(ai.handle(OWNER, run(), dep), (e) => e.code === code && re.test(e.message) && !/SECRET|bad schema detail/.test(e.message), JSON.stringify(err));
    assert.equal((db.store.get("aiUsage/" + OWNER + "_2026-10-14") || {}).requests || 0, 0, "refunded: " + JSON.stringify(err));
    assert.ok(!db.store.has("aiResults/" + OWNER + "_req_abcdefgh_1"), "no leftover marker");
    assert.ok(!JSON.stringify(dep.logs).includes("SECRET"), "the service's message is never logged");
  }
});

test("a refusal, a cut-off answer and an unreadable answer each give a clear message and leave no marker", async () => {
  const cases = [
    [reply({}, { stop_reason: "refusal", content: [] }), "failed-precondition", /declined/],
    [reply(goalAnswer(), { stop_reason: "max_tokens" }), "resource-exhausted", /too long/],
    [{ model: "m", stop_reason: "end_turn", content: [{ type: "text", text: "Sure! Here is your plan" }], usage: {} }, "internal", /could not be read/],
    [reply({ summary: "", questions: [], notes: [], ops: [] }), "internal", /didn't pass/]
  ];
  for (const [answer, code, re] of cases) {
    const db = fakeDb();
    await assert.rejects(ai.handle(OWNER, run(), d(fakeClient([answer]), { db })), (e) => e.code === code && re.test(e.message));
    assert.ok(!db.store.has("aiResults/" + OWNER + "_req_abcdefgh_1"));
  }
});

test("changes that point at things that don't exist are removed from the answer", async () => {
  const bad = goalAnswer(), good = goalAnswer().ops[0];
  const answer = { summary: "Plan.", questions: [], notes: [], priorities: [], ops: [
    { op: "task.create", ref: "t1", text: "Real", date: "2026-12-04", time: null, durationMin: 20, priority: null, category: null, goal: "goal_1", parent: null, why: "x" },
    { op: "task.create", ref: "t2", text: "Ghost parent", date: "2026-12-04", time: null, durationMin: 20, priority: null, category: null, goal: "goal_zzz", parent: null, why: "x" }
  ] };
  const out = await ai.handle(OWNER, run({ task: "weekly", input: { weekStart: "2026-12-07" } }), d(fakeClient([reply(answer)])));
  assert.deepEqual(out.result.ops.map((o) => o.ref), ["t1"]);
  assert.equal(out.result.dropped.length, 1);
  assert.ok(bad && good);
});

test("a fallback to another model is reported", async () => {
  const answer = reply(goalAnswer(), { model: "claude-opus-4-8", usage: { input_tokens: 10, output_tokens: 5, iterations: [{ type: "message" }, { type: "fallback_message" }] } });
  const out = await ai.handle(OWNER, run(), d(fakeClient([answer])));
  assert.equal(out.meta.fallback, true);
  assert.equal(out.meta.model, "claude-opus-4-8");
});

test("the person's words never reach the logs", async () => {
  const dep = d(fakeClient([{ model: "m", stop_reason: "end_turn", content: [{ type: "text", text: "not json Email the supplier" }], usage: {} }]));
  await assert.rejects(ai.handle(OWNER, run({ context: Object.assign({}, CONTEXT, { secretDiary: "my private diary line" }) }), dep));
  assert.ok(!JSON.stringify(dep.logs).includes("private diary"));
  assert.ok(!JSON.stringify(dep.logs).includes("Email the supplier"));
});

test("every kind of request builds a valid request", () => {
  Object.keys(schemas.TASKS).forEach((task) => {
    const r = ai.buildRequest(task, { x: 1 }, { today: TODAY }, { model: "claude-opus-5-5" });
    assert.equal(r.output_config.effort, schemas.TASKS[task].effort, task);
    assert.ok(r.system.length > 800, task + " has instructions");
    assert.ok(r.max_tokens >= 4000 && r.max_tokens <= 16000, task);
  });
});

test("the real SDK turns the request into the HTTP call the docs describe (no network: a fake fetch answers)", async () => {
  const Anthropic = require("@anthropic-ai/sdk");
  const Client = Anthropic.default || Anthropic;
  const seen = [];
  const fakeFetch = async (url, init) => {
    seen.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) });
    return new Response(JSON.stringify(reply(goalAnswer(), { id: "msg_1", type: "message", role: "assistant" })), { status: 200, headers: { "content-type": "application/json", "request-id": "req_x" } });
  };
  const client = new Client({ apiKey: "test-key-not-real", fetch: fakeFetch, maxRetries: 0 });
  const out = await ai.handle(OWNER, run(), d({ beta: client.beta }, { makeClient: () => client }));
  assert.equal(out.ok, true);
  const call = seen[0];
  assert.match(call.url, /\/v1\/messages/);
  const h = {}; Object.keys(call.headers || {}).forEach((k) => { h[k.toLowerCase()] = call.headers[k]; });
  const beta = h["anthropic-beta"] || (call.headers && call.headers.get ? call.headers.get("anthropic-beta") : "");
  assert.match(String(beta), /server-side-fallback-2026-07-01/);
  assert.equal(call.body.fallbacks, "default");
  assert.equal(call.body.model, "claude-opus-5-5");
  assert.deepEqual(call.body.thinking, { type: "adaptive" });
  assert.equal(call.body.output_config.format.type, "json_schema");
  assert.ok(!("betas" in call.body), "betas travel as a header, not in the body");
});

test("a SMART goal breakdown: the instructions say not to invent numbers and to build on checkpoints, and a good answer passes the checks (the AI path; the live API is not exercised)", async () => {
  const ans = { summary: "A roadmap from your three checkpoints, with one assumed.", questions: ["What is the most you can spend on the first run?"], notes: ["The yearly sales figure is left out: no figure was given."], roadmap: [{ label: "2027", period: "2027", outcome: "Samples, a first run and a store" }],
    ops: [
      { op: "milestone.create", ref: "k1", goal: "goal_1", text: "Pay the manufacturer's deposit", due: "2027-03-01", requirement: "Deposit paid and receipt kept", dependsOn: ["c1"], priority: "high", assumed: true, why: "Production can't start without it; the date is assumed from your first-run date." },
      { op: "node.create", ref: "y1", nodeType: "objective", title: "2027: first run and store", year: 2027, goal: "goal_1", checkpoints: ["c1", "k1"], criteria: "First run delivered and the store takes an order", successMetric: "2 checkpoints reached", due: "2027-12-31", priority: "high", why: "The checkpoints dated in 2027." }
    ] };
  const c = fakeClient([reply(ans)]);
  const ctx = { today: TODAY, goals: [{ id: "goal_1", name: "Launch the brand", checkpoints: [{ id: "c1", text: "Samples approved", due: "2027-02-01" }] }], tasks: { open: [] } };
  const out = await ai.handle(OWNER, run({ task: "breakdown", requestId: "req_abcdefgh_9", input: { goalId: "goal_1" }, context: ctx }), d(c));
  assert.equal(out.ok, true);
  const sys = c.requests[0].system;
  assert.match(sys, /NEVER invent a number/);
  assert.match(sys, /assumed: true/);
  assert.match(sys, /not equal slices of time/);
  assert.match(sys, /only for the quarter that is current/);
  assert.doesNotMatch(sys, /never create nodeType objective/, "the old 'no yearly level' rule is gone");
  const ops = out.result.ops;
  assert.deepEqual(ops.map((o) => o.op), ["milestone.create", "node.create"]);
  assert.equal(ops[0].assumed, true, "what was assumed is flagged for the person to approve");
  assert.deepEqual(ops[1].checkpoints, ["c1", "k1"]);
  assert.deepEqual(out.result.questions, ["What is the most you can spend on the first run?"], "it asks instead of guessing the budget");
});
