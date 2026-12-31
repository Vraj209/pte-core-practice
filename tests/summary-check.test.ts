import assert from "node:assert/strict";
import { test } from "node:test";
import { POST } from "../src/app/api/summary-check/route";
import { sessionReader } from "../src/lib/auth-server";
import { bank, index, wordCount } from "../src/lib/practice";
import { isSummary, summaryForm, summaryMax, summaryTotal } from "../src/lib/summary-score";

const origin = "http://localhost:3000";
const words = (n: number) => "Example ".repeat(n).trim() + ".";
const check = (questionId: string, answer: string) =>
  POST(
    new Request(origin + "/api/summary-check", {
      method: "POST",
      headers: { origin, host: "localhost:3000", "content-type": "application/json" },
      body: JSON.stringify({ answer, questionId }),
    }),
  );

test("summary Form uses the separate written and spoken bands and excludes invalid formats", () => {
  for (const kind of ["summary", "spokenSummary"] as const) {
    const [min, max] = kind === "summary" ? [25, 50] : [20, 30];
    for (const [n, score] of [
      [4, 0],
      [5, 1],
      [min - 1, 1],
      [min, 2],
      [max, 2],
      [max + 1, 1],
      [max + 10, 1],
      [max + 11, 0],
    ]) {
      assert.equal(summaryForm(kind, words(n)).score, score, kind + " " + n);
    }
    assert.equal(summaryForm(kind, words(26).toUpperCase()).score, 0);
    assert.equal(summaryForm(kind, words(26).slice(0, -1)).score, 0);
    assert.equal(summaryForm(kind, "- Save energy at home.\n- Buy fewer disposable items.").score, 0);
    assert.equal(summaryForm(kind, "1. Save energy.\n2. Reduce waste.").score, 0);
    assert.equal(summaryForm(kind, words(13) + " " + words(13)).score, 2);
  }
  const tasks = bank.filter(isSummary);
  assert.equal(tasks.filter((q) => q.kind === "summary").length, 37);
  assert.equal(tasks.filter((q) => q.kind === "spokenSummary").length, 10);
  for (const q of tasks) {
    assert.ok(q.kind === "summary" ? q.passage : q.audio);
    assert.equal(summaryForm(q.kind, q.answers[0]).score, 2, q.id + " " + wordCount(q.answers[0]));
  }
});

test("signed-out users cannot check spoken or written summaries", async (t) => {
  t.mock.method(sessionReader, "currentUser", async () => null);
  const api = t.mock.method(globalThis, "fetch", async () => {
    throw Error("Unexpected AI call");
  });
  assert.equal((await check("swt-1", words(26))).status, 401);
  assert.equal((await check("sst-1", "Too short.")).status, 401);
  assert.equal(api.mock.callCount(), 0);
});

test("empty, invalid or unrelated requests and zero Form never call OpenAI", async (t) => {
  t.mock.method(sessionReader, "currentUser", async () => ({ id: "learner" }));
  const api = t.mock.method(globalThis, "fetch", async () => {
    throw Error("Unexpected AI call");
  });
  for (const id of ["pdf-email-001", "wfd-1", "aloud-1", "missing"]) {
    assert.equal((await check(id, words(26))).status, 400);
  }
  assert.equal((await check("swt-1", "  ")).status, 400);
  for (const id of ["swt-1", "summary-3", "sst-1"]) {
    const result = await (await check(id, "Too short.")).json();
    assert.equal(result.assessment, null);
    assert.equal(result.kind, index.get(id)?.kind);
    assert.equal(summaryTotal(result), 0);
  }
  assert.equal(api.mock.callCount(), 0);
});

test("checks use the task passage or actual audio script, with SST-only spelling and zero gates", async (t) => {
  t.mock.method(sessionReader, "currentUser", async () => ({ id: "learner" }));
  const env = process.env;
  process.env = { ...env, NODE_ENV: "test", OPENAI_API_KEY: "fixture" };
  t.after(() => {
    process.env = env;
  });
  const full = { score: 2, feedback: "Clear and accurate." };
  const written = { content: full, grammar: full, vocabulary: full, nextStep: "Keep the same focus." };
  const spoken = {
    ...written,
    spelling: { errors: 0, feedback: "No spelling errors." },
    fragmentsOnly: false,
  };
  let output: object = written;
  let payload: { store: boolean; input: string } | undefined;
  let clock = Date.now();
  t.mock.method(Date, "now", () => (clock += 5_000));
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    payload = JSON.parse(String(init.body));
    return Response.json({
      status: "completed",
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(output) }] }],
    });
  });
  for (const q of bank.filter(isSummary)) {
    const isSpoken = q.kind === "spokenSummary";
    output = isSpoken ? spoken : written;
    const response = await check(q.id, words(26));
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(summaryTotal(result), isSpoken ? 10 : 8);
    assert.equal(summaryMax(result.kind), isSpoken ? 10 : 8);
    assert.equal("spelling" in result.assessment, isSpoken);
    assert.ok(payload);
    assert.equal(payload.store, false);
    assert.deepEqual(JSON.parse(payload.input), {
      source: isSpoken ? q.audio : q.passage,
      answer: words(26),
    });
  }
  output = written;
  const good =
    "Teenage girls outperform boys in English, while the differences between boys and girls in mathematics and science have almost disappeared according to the latest results.";
  const base = await (await check("summary-3", good)).json();
  assert.equal(base.assessment.content.feedback, full.feedback);
  const extra = await (
    await check("summary-3", good.replace("girls outperform", "girls in England outperform"))
  ).json();
  assert.match(extra.assessment.content.feedback, /England/);
  assert.equal(summaryTotal(extra), 8);
  output = spoken;
  const sst = await (
    await check(
      "sst-1",
      "During phone interviews in London, listen carefully and pause. Consider your response before speaking clearly with plenty of energy and enthusiasm.",
    )
  ).json();
  assert.match(sst.assessment.content.feedback, /London/);
  assert.doesNotMatch(sst.assessment.content.feedback, /During|Consider/);
  for (const [errors, score] of [
    [1, 2],
    [2, 1],
    [3, 1],
    [4, 0],
  ]) {
    output = { ...spoken, spelling: { ...spoken.spelling, errors } };
    const result = await (await check("sst-1", words(26))).json();
    assert.equal(result.assessment.spelling.score, score);
  }
  output = { ...written, content: { ...full, score: 0 } };
  assert.equal(summaryTotal(await (await check("summary-3", words(26))).json()), 0);
  output = { ...spoken, fragmentsOnly: true };
  const fragments = await (await check("sst-1", words(26))).json();
  assert.equal(fragments.form.score, 0);
  assert.equal(fragments.assessment, null);
  output = written;
  assert.equal((await check("sst-1", words(26))).status, 502);
});
