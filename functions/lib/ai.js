/* ==========================================================================
   JARVIS — AI planning (owner only, server side).

   What it does: takes a planning request from the app (a kind of request, a small `input`, and a compact `context` made from the
   person's own saved goals, plan, tasks, habits, calendar and reviews), asks Claude for a structured answer, checks that answer
   against ai-schemas.js, and returns it. It never writes to the person's data and never applies anything: the app shows the
   proposal and the person decides.

   Why it lives on the server: the Anthropic API key must never be in the page. It is a Firebase secret (ANTHROPIC_API_KEY) that
   only this function can read. Without the key every request returns a clear "not set up yet" message and nothing is sent anywhere.

   Firestore (written only by the server; browsers have no rule for these, so they cannot read or write them):
     aiUsage/{uid}_{YYYY-MM-DD}   { requests, inputTokens, outputTokens }     the day's count, for the daily limit
     aiResults/{uid}_{requestId}  { status: running|done, task, result, meta, startedAt, finishedAt, expiresAt }
                                  what was returned for a request id, so a refresh or a second tap that repeats the same request id
                                  gets the SAME answer back instead of a second (billed) generation.

   Cost controls: a daily request limit (AI_DAILY_LIMIT, default 60; the app also avoids repeat requests), a cap on how much
   context one request may carry, and a token cap per kind of request. Logs carry counts and codes only, never the person's text.

   Model: AI_MODEL (default claude-opus-5-5). Refused requests fall back server-side with fallbacks: "default" (Anthropic's own
   routing). This file has been tested against a stand-in for the Anthropic client that checks the exact request it would send and
   feeds it recorded-shape answers; it has not been run against the live API from where it was written.
   ========================================================================== */

"use strict";

const errors = require("./errors");
const schemas = require("./ai-schemas");
const prompts = require("./ai-prompts");

const DEFAULT_MODEL = "claude-opus-5-5";
const FALLBACK_BETA = "server-side-fallback-2026-07-01";
const DEFAULT_DAILY_LIMIT = 60;
const MAX_CONTEXT_CHARS = 120000;
const MAX_INPUT_CHARS = 12000;
const RESULT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const RUNNING_STALE_MS = 3 * 60 * 1000;            // a "running" marker older than this is a request that died; it may be repeated
const REQUEST_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const ACTIONS = ["status", "run"];

function pad(n) { return (n < 10 ? "0" : "") + n; }
function dayKey(d) { return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()); }

function jsonSize(v) { try { return JSON.stringify(v).length; } catch (e) { return Infinity; } }
function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }

// What the person sees when Anthropic's service says no. Only the status is used; the service's own message is never passed on.
function describeUpstream(err) {
  const status = err && typeof err.status === "number" ? err.status : 0;
  if (status === 401 || status === 403) return { code: "failed-precondition", message: "The AI key was rejected. Check the ANTHROPIC_API_KEY secret (see functions/README.md).", refund: true };
  if (status === 429) return { code: "resource-exhausted", message: "The AI service is busy right now. Try again in a minute.", refund: true };
  if (status === 529 || status >= 500) return { code: "unavailable", message: "The AI service had a problem. Try again in a moment.", refund: true };
  if (status === 400 || status === 404 || status === 422) return { code: "internal", message: "The AI service could not accept this request.", refund: true, log: true };
  const name = String((err && (err.name || (err.constructor && err.constructor.name))) || "");
  if (/Timeout|Connection/i.test(name) || (err && /timed? ?out|ECONN|ENOTFOUND|network/i.test(String(err.message || "")))) return { code: "unavailable", message: "Couldn't reach the AI service. Check your connection and try again.", refund: true };
  return { code: "internal", message: "Unexpected server error.", refund: true, log: true };
}

// The request exactly as it is sent to Anthropic. Exported so tests can check it without any network.
function buildRequest(task, input, context, o) {
  const t = schemas.TASKS[task], opts = o || {};
  const user = "<request kind=\"" + task + "\">\n" + JSON.stringify(input || {}) + "\n</request>\n<context>\n" + JSON.stringify(context || {}) + "\n</context>";
  return {
    model: opts.model || DEFAULT_MODEL,
    max_tokens: t.maxTokens,
    thinking: { type: "adaptive" },
    output_config: { effort: t.effort, format: { type: "json_schema", schema: schemas.buildSchema(task) } },
    system: prompts.SYSTEM + "\n\n" + prompts.TASK[task],
    messages: [{ role: "user", content: user }],
    betas: [FALLBACK_BETA],
    fallbacks: "default"
  };
}

async function readUsage(db, key) {
  const snap = await db.doc("aiUsage/" + key).get();
  return snap.exists ? (snap.data() || {}) : {};
}

async function handle(uid, data, deps) {
  errors.requireOwner(uid, deps);
  const d = isObj(data) ? data : {};
  if (ACTIONS.indexOf(d.action) === -1) throw new errors.ServerError("invalid-argument", "Unknown action.");
  const now = deps.now(), usageKey = uid + "_" + dayKey(now);
  const limit = Number.isInteger(deps.dailyLimit) && deps.dailyLimit > 0 ? deps.dailyLimit : DEFAULT_DAILY_LIMIT;
  const model = deps.model || DEFAULT_MODEL;

  if (d.action === "status") {
    const u = await readUsage(deps.db, usageKey);
    return { ok: true, configured: !!deps.apiKey, model: model, usedToday: u.requests || 0, limit: limit, tasks: Object.keys(schemas.TASKS) };
  }

  /* ---- run ---- */
  const task = d.task;
  if (!schemas.TASKS[task]) throw new errors.ServerError("invalid-argument", "Unknown kind of request.");
  const requestId = typeof d.requestId === "string" ? d.requestId : "";
  if (!REQUEST_ID_RE.test(requestId)) throw new errors.ServerError("invalid-argument", "The request has no valid id.");
  if (!isObj(d.input) || jsonSize(d.input) > MAX_INPUT_CHARS) throw new errors.ServerError("invalid-argument", "The request is empty or too long.");
  const context = isObj(d.context) ? d.context : {};
  if (jsonSize(context) > MAX_CONTEXT_CHARS) throw new errors.ServerError("invalid-argument", "There is too much saved information to send in one request. Try a smaller scope.");
  if (!deps.apiKey || !deps.makeClient) throw new errors.ServerError("failed-precondition", "AI isn't set up on your JARVIS server yet. Add the ANTHROPIC_API_KEY secret and redeploy (steps in functions/README.md).");

  // Same request id again (a refresh, a second tap, a retry): give back what that request produced instead of generating twice.
  const resultRef = deps.db.doc("aiResults/" + uid + "_" + requestId);
  const prior = await resultRef.get();
  if (prior.exists) {
    const p = prior.data() || {};
    if (p.status === "done" && p.result) return { ok: true, task: p.task, result: p.result, meta: Object.assign({}, p.meta, { repeated: true }) };
    if (p.status === "running" && now.getTime() - (p.startedAt || 0) < RUNNING_STALE_MS) throw new errors.ServerError("aborted", "This plan is still being prepared. Give it a moment.");
  }

  const used = await readUsage(deps.db, usageKey);
  if ((used.requests || 0) >= limit) throw new errors.ServerError("resource-exhausted", "You've reached today's limit of " + limit + " AI requests. It resets at midnight (UTC), or raise AI_DAILY_LIMIT.");
  await deps.db.doc("aiUsage/" + usageKey).set({ requests: deps.increment(1) }, { merge: true });
  await resultRef.set({ status: "running", task: task, startedAt: now.getTime(), expiresAt: now.getTime() + RESULT_TTL_MS });

  const refund = async () => {
    try { await deps.db.doc("aiUsage/" + usageKey).set({ requests: deps.increment(-1) }, { merge: true }); } catch (e) { /* the count is only a guard */ }
    try { await resultRef.delete(); } catch (e) { /* ignore */ }
  };

  let response;
  try {
    const client = deps.makeClient(deps.apiKey);
    response = await client.beta.messages.create(buildRequest(task, d.input, context, { model: model }));
  } catch (err) {
    const info = describeUpstream(err);
    if (info.log) deps.log.error("AI request failed", { fn: "ai", task: task, status: err && err.status, name: err && err.name });
    if (info.refund) await refund();
    throw new errors.ServerError(info.code, info.message);
  }

  const usage = response && response.usage ? response.usage : {};
  const spent = { inputTokens: usage.input_tokens || 0, outputTokens: usage.output_tokens || 0 };
  try { await deps.db.doc("aiUsage/" + usageKey).set({ inputTokens: deps.increment(spent.inputTokens), outputTokens: deps.increment(spent.outputTokens) }, { merge: true }); } catch (e) { /* ignore */ }

  if (!response || response.stop_reason === "refusal") {
    // a refusal before any output is not billed; keep the request counted so repeated refusals can't loop
    await resultRef.delete().catch(function () {});
    throw new errors.ServerError("failed-precondition", "The AI declined to plan this one. Try rewording it.");
  }
  if (response.stop_reason === "max_tokens") {
    await resultRef.delete().catch(function () {});
    throw new errors.ServerError("resource-exhausted", "The plan was too long to finish. Try a smaller scope (a shorter period or fewer goals).");
  }
  const text = (Array.isArray(response.content) ? response.content : []).filter(function (b) { return b && b.type === "text" && typeof b.text === "string"; }).map(function (b) { return b.text; }).join("");
  let raw;
  try { raw = JSON.parse(text); } catch (e) {
    deps.log.error("AI answer was not JSON", { fn: "ai", task: task, chars: text.length });
    await resultRef.delete().catch(function () {});
    throw new errors.ServerError("internal", "The AI's answer could not be read. Try again.");
  }
  const checked = schemas.validateResult(task, raw, { today: typeof d.today === "string" ? d.today : (context.today || ""), ids: schemas.collectIds(context) });
  if (!checked.ok) {
    deps.log.error("AI answer failed validation", { fn: "ai", task: task, problems: checked.errors.slice(0, 3).length });
    await resultRef.delete().catch(function () {});
    throw new errors.ServerError("internal", "The AI's answer didn't pass JARVIS's checks, so nothing was proposed. Try again. (" + checked.errors[0] + ")");
  }

  const fellBack = Array.isArray(usage.iterations) && usage.iterations.some(function (e) { return e && e.type === "fallback_message"; });
  const meta = { model: response.model || model, inputTokens: spent.inputTokens, outputTokens: spent.outputTokens, fallback: fellBack, at: now.getTime() };
  await resultRef.set({ status: "done", task: task, result: checked.result, meta: meta, startedAt: now.getTime(), finishedAt: now.getTime(), expiresAt: now.getTime() + RESULT_TTL_MS });
  return { ok: true, task: task, result: checked.result, meta: meta };
}

module.exports = { handle, buildRequest, describeUpstream, ACTIONS, DEFAULT_MODEL, DEFAULT_DAILY_LIMIT, FALLBACK_BETA, MAX_CONTEXT_CHARS };
