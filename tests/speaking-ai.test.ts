import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { index } from "../src/lib/practice";
import { assessSpeaking, SpeakingError } from "../src/lib/speaking-ai";
import { speakingReportSchema, type SpeakingReport } from "../src/lib/speaking-report";

const audio = Buffer.from("fixture audio");
const signal = new AbortController().signal;
const repeat = index.get("repeat-1")!;
const report: SpeakingReport = {
  transcript: "We will change the classroom.",
  content: { score: 2, feedback: "You left out the reason for the change." },
  pronunciation: { score: 5, feedback: "Classroom sounded clear." },
  fluency: { score: 4, feedback: "You kept a steady rhythm." },
  nextStep: "Try adding the phrase “because this one is too small.”",
};

function result(value: unknown, status = "completed") {
  return Response.json({
    status,
    output: [
      { type: "reasoning" },
      { type: "message", content: [{ type: "output_text", text: JSON.stringify({ report: value }) }] },
    ],
  });
}

const failsWith = (status: number) => (error: unknown) => {
  assert.ok(error instanceof SpeakingError);
  assert.equal(error.status, status);
  assert.doesNotMatch(error.message, /private|fixture|unexpected/i);
  return true;
};

const env = process.env;
test.beforeEach(() => {
  process.env = { NODE_ENV: "test", OPENAI_API_KEY: " ", OPEN_AI_API_KEY: "fixture" };
});
test.afterEach(() => {
  process.env = env;
});

test("assesses the recording against the correct evidence for each speaking task", async (t) => {
  let sent: RequestInit | undefined;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    sent = init;
    const schema = JSON.parse(String(init.body)).text.format.schema;
    if (schema.properties.report.anyOf[0].properties.transcript.type === "array")
      return result({ ...report, transcript: [{ text: report.transcript, mistake: false }] });
    return result(report);
  });

  const cases = [
    ["repeat-1", "webm;codecs=opus"],
    ["aloud-1", "mp4"],
    ["short-47", "ogg"],
    ["situation-1", "wav"],
    ["describe-1", "mpeg"],
  ];
  for (const [id, mime] of cases) {
    const q = index.get(id)!;
    const checked = await assessSpeaking(q, audio, "audio/" + mime, signal);
    const verbatim = q.kind === "repeat" || q.kind === "aloud";
    if (q.kind === "short") {
      assert.deepEqual(checked.mistakes, []);
      assert.deepEqual(checked.fluency, { score: 0, feedback: "Not assessed for short answers." });
    } else assert.deepEqual(checked, verbatim ? report : { ...report, mistakes: [] });
    assert.equal(new Headers(sent?.headers).get("authorization"), "Bearer fixture");
    assert.equal(sent?.signal, signal);
    assert.equal(sent?.cache, "no-store");
    const payload = JSON.parse(String(sent?.body));
    assert.equal(payload.model, "gpt-6.3-astra");
    assert.equal(payload.store, false);
    assert.equal(payload.text.format.strict, true);
    assert.equal(payload.text.format.type, "json_schema");
    const { content } = payload.input[0];
    assert.deepEqual(content[0], {
      type: "input_audio",
      audio_url: `data:audio/${mime.split(";")[0]};base64,${audio.toString("base64")}`,
    });
    assert.equal(content.at(-1).type, "input_text");
    const task = JSON.parse(content.at(-1).text);
    if (verbatim) assert.equal(task.reference, q.answers[0]);
    if (q.kind === "short") {
      assert.equal(task.question, q.audio);
      assert.deepEqual(task.acceptableAnswers, ["Conditioner", "hair oil"]);
    }
    if (q.kind === "situation") assert.equal(task.prompt, q.prompt);
    if (q.kind === "describe") {
      const figure = await readFile("public/figures/di01.webp");
      assert.equal(content[1].type, "input_image");
      assert.equal(content[1].image_url, "data:image/webp;base64," + figure.toString("base64"));
    } else assert.equal(content.length, 2);
  }
});

test("open responses preserve the exact occurrence of each mistaken phrase in one check", async (t) => {
  const transcript = [
    { text: "There are two photos. The girl", mistake: false },
    { text: "are", mistake: true },
    { text: "holding", mistake: false },
    { text: "three pens.", mistake: true },
  ];
  const fetch = t.mock.method(globalThis, "fetch", async () => result({ ...report, transcript }));
  const checked = await assessSpeaking(index.get("describe-1")!, audio, "audio/webm", signal);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(checked.transcript, "There are two photos. The girl are holding three pens.");
  assert.deepEqual(checked.mistakes, [
    { start: 31, end: 34 },
    { start: 43, end: 54 },
  ]);
});

test("saved word feedback accepts legacy reports and rejects invalid ranges", () => {
  assert.deepEqual(speakingReportSchema.parse(report), report);
  for (const mistakes of [
    [{ start: 4, end: 4 }],
    [{ start: 0, end: report.transcript.length + 1 }],
    [
      { start: 2, end: 5 },
      { start: 4, end: 6 },
    ],
  ])
    assert.equal(speakingReportSchema.safeParse({ ...report, mistakes }).success, false);
});

test("timed phrases use measured pauses once and keep mistake offsets on the original words", async (t) => {
  const intervals = [
    { startMs: 700, durationMs: 970 },
    { startMs: 2500, durationMs: 2230 },
  ];
  const transcript = [
    { text: "The girl", mistake: false, pauseBefore: 1 },
    { text: "are", mistake: true, pauseBefore: 1 },
    { text: "holding", mistake: false, pauseBefore: 1 },
    { text: "a bag", mistake: false, pauseBefore: 5 },
    { text: "and pencils.", mistake: false, pauseBefore: 2 },
  ];
  const fetch = t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    const task = JSON.parse(body.input[0].content.at(-1).text);
    assert.deepEqual(
      task.gaps,
      intervals.map((gap, i) => ({ id: i + 1, ...gap })),
    );
    assert.match(body.instructions, /pauseBefore/);
    return result({ ...report, transcript });
  });
  const checked = await assessSpeaking(index.get("describe-1")!, audio, "audio/webm", signal, intervals);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(checked.transcript, "The girl are holding a bag and pencils.");
  assert.deepEqual(checked.mistakes, [{ start: 9, end: 12 }]);
  assert.deepEqual(checked.pauses, [
    { before: 9, ...intervals[0] },
    { before: checked.transcript.indexOf("and"), ...intervals[1] },
  ]);
});

test("saved pauses must fall between words and follow recording order", () => {
  const first = { startMs: 500, durationMs: 800, before: 3 };
  const second = { startMs: 2100, durationMs: 2000, before: 8 };
  for (const pauses of [
    [{ ...first, before: 0 }],
    [{ ...first, before: 1 }],
    [{ ...first, before: report.transcript.length }],
    [first, { ...second, before: first.before }],
    [first, { ...second, startMs: 1000 }],
    [second, first],
  ])
    assert.equal(speakingReportSchema.safeParse({ ...report, pauses }).success, false);
  assert.ok(speakingReportSchema.safeParse({ ...report, pauses: [first, second] }).success);
});

test("open responses still reject silence and enforce the combined transcript limit", async (t) => {
  const q = index.get("short-1")!;
  let transcript = [{ text: "[unclear]", mistake: false }];
  t.mock.method(globalThis, "fetch", async () => result({ ...report, transcript }));
  await assert.rejects(assessSpeaking(q, audio, "audio/webm", signal), failsWith(422));
  transcript = [
    { text: "a".repeat(5000), mistake: false },
    { text: "b", mistake: true },
  ];
  await assert.rejects(assessSpeaking(q, audio, "audio/webm", signal), failsWith(502));
});

test("rejects unusable inputs before sending anything to the model", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    throw Error("unexpected call");
  });
  await assert.rejects(
    assessSpeaking(index.get("pdf-email-001")!, audio, "audio/wav", signal),
    failsWith(400),
  );
  await assert.rejects(assessSpeaking(repeat, Buffer.alloc(0), "audio/wav", signal), failsWith(422));
  await assert.rejects(assessSpeaking(repeat, audio, "text/plain", signal), failsWith(415));
  const invalidImage = { ...index.get("describe-1")!, image: "/figures/../unknown.webp" };
  await assert.rejects(assessSpeaking(invalidImage, audio, "audio/wav", signal), failsWith(503));
  await assert.rejects(assessSpeaking(repeat, audio, "audio/mp4", AbortSignal.abort()), failsWith(504));
  delete process.env.OPEN_AI_API_KEY;
  await assert.rejects(assessSpeaking(repeat, audio, "audio/ogg", signal), failsWith(503));
  assert.equal(fetch.mock.callCount(), 0);
});

test("does not turn silence, unusable output or provider errors into scores", async (t) => {
  let response: Response;
  process.env.OPENAI_API_KEY = "primary";
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer primary");
    return response;
  });
  async function check(reply: Response, status: number) {
    response = reply;
    await assert.rejects(assessSpeaking(repeat, audio, "audio/webm", signal), failsWith(status));
  }
  await check(result(null), 422);
  await check(result({ ...report, transcript: "[unclear] [inaudible]" }), 422);
  await check(result({ ...report, content: { score: 6, feedback: "private" } }), 502);
  await check(result({ ...report, nextStep: " " }), 502);
  await check(result(report, "incomplete"), 502);
  await check(new Response("private"), 502);
  await check(new Response("private", { status: 403 }), 503);
  await check(new Response("private", { status: 429 }), 429);
  await check(new Response("private", { status: 500 }), 502);
});
