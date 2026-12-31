import assert from "node:assert/strict";
import { test } from "node:test";
import { POST } from "../src/app/api/email-check/route";
import { sessionReader } from "../src/lib/auth-server";
import { emailForm, emailTotal } from "../src/lib/email-score";
import { index } from "../src/lib/practice";

const task = index.get("pdf-email-001")!;
const origin = "http://localhost:3000";
const request = (answer: string, questionId = task.id, site = origin) =>
  POST(
    new Request(origin + "/api/email-check", {
      method: "POST",
      headers: { "content-type": "application/json", origin: site, host: "localhost:3000" },
      body: JSON.stringify({ questionId, answer }),
    }),
  );

const trait = { score: 2, feedback: "Appropriate for parents." };
const assessment = {
  content: { ...trait, score: 3 },
  conventions: trait,
  organization: trait,
  vocabulary: trait,
  grammar: trait,
  spelling: trait,
  coverage: ["met", "met", "met"],
  nextStep: "Keep the invitation date clear.",
};
const words = (n: number) => "Hello ".repeat(n).trim() + ".";

test("Form follows PTE Core boundaries, capitalization and punctuation rules", () => {
  for (const [n, score] of [
    [29, 0],
    [30, 1],
    [49, 1],
    [50, 2],
    [120, 2],
    [121, 1],
    [140, 1],
    [141, 0],
  ]) {
    assert.equal(emailForm(words(n)).score, score, String(n));
  }
  assert.equal(emailForm(words(80).toUpperCase()).score, 0);
  assert.equal(emailForm(words(80).slice(0, -1)).score, 0);
});

test("the email endpoint only accepts same-site answers to PDF emails and skips zero Form", async (t) => {
  t.mock.method(sessionReader, "currentUser", async () => ({ id: "learner" }));
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    throw Error("unexpected call");
  });
  assert.equal((await request(" ")).status, 400);
  assert.equal((await request("a".repeat(5001))).status, 400);
  assert.equal((await request(words(80), "summary-3")).status, 400);
  assert.equal((await request(words(80), "email-1")).status, 400);
  assert.equal((await request(words(80), task.id, "https://other.example")).status, 403);
  assert.equal((await request(words(80), task.id, "https://localhost:3000")).status, 403);
  const result = await (await request("Dear parents,")).json();
  assert.equal(result.form.score, 0);
  assert.equal(result.assessment, null);
  assert.equal(emailTotal(result), 0);
  assert.equal(fetch.mock.callCount(), 0);
});

test("email checks require a session, including zero Form and loopback requests", async (t) => {
  const env = process.env;
  process.env = {
    ...env,
    NODE_ENV: "production",
    OPENAI_API_KEY: "",
    OPEN_AI_API_KEY: "",
    PTE_EMAIL_LOCAL_GUESTS: "",
  };
  t.after(() => {
    process.env = env;
  });
  t.mock.method(sessionReader, "currentUser", async () => null);
  assert.equal((await request(words(80))).status, 401);
  process.env.PTE_EMAIL_LOCAL_GUESTS = "1";
  assert.equal((await request(words(80))).status, 401);
  assert.equal((await request("Dear parents,")).status, 401);
  const remote = await POST(
    new Request("https://practice.example/api/email-check", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://practice.example",
        host: "practice.example",
      },
      body: JSON.stringify({ questionId: task.id, answer: words(80) }),
    }),
  );
  assert.equal(remote.status, 401);
});

test("the server sends the actual prompt and points to OpenAI, validates feedback and enforces zero Content", async (t) => {
  t.mock.method(sessionReader, "currentUser", async () => ({ id: "learner" }));
  const env = process.env;
  process.env = { ...env, OPENAI_API_KEY: "", OPEN_AI_API_KEY: "fixture" };
  t.after(() => {
    process.env = env;
  });
  let output = assessment;
  let status = 200;
  let sent: RequestInit | undefined;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    sent = init;
    if (status !== 200) return new Response("private provider error", { status });
    return Response.json({
      status: "completed",
      output: [
        { type: "reasoning" },
        { type: "message", content: [{ type: "output_text", text: JSON.stringify(output) }] },
      ],
    });
  });
  const result = await (await request(words(80))).json();
  assert.equal(emailTotal(result), 15);
  assert.equal(new Headers(sent?.headers).get("authorization"), "Bearer fixture");
  const payload = JSON.parse(String(sent?.body));
  assert.equal(payload.store, false);
  assert.equal(payload.text.format.strict, true);
  assert.deepEqual(JSON.parse(payload.input), {
    prompt: task.prompt,
    points: task.points,
    answer: words(80),
  });
  assert.ok(!JSON.stringify(payload).includes(task.answers[0]));
  output = { ...assessment, coverage: ["met", "met", "missing"] };
  const incomplete = await (await request(words(80))).json();
  assert.equal(incomplete.assessment.content.score, 2);
  assert.match(incomplete.assessment.content.feedback, /point 3/i);
  assert.equal(emailTotal(incomplete), 14);
  output = { ...assessment, content: { ...trait, score: 0 } };
  assert.equal(emailTotal(await (await request(words(80))).json()), 0);
  output = { ...assessment, grammar: { ...trait, score: 5 } };
  assert.equal((await request(words(80))).status, 502);
  status = 429;
  const failure = await request(words(80));
  assert.equal(failure.status, 429);
  assert.doesNotMatch(await failure.text(), /private provider error|fixture/);
});
