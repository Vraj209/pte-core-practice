import assert from "node:assert/strict";
import { test } from "node:test";
import { neonConfig } from "@neondatabase/serverless";
import { NextRequest } from "next/server";
import { POST } from "../src/app/api/progress/route";
import { assess } from "../src/lib/attempts";
import { sessionReader } from "../src/lib/auth-server";
import type { Session } from "../src/lib/practice";
import type { SpeakingResult } from "../src/lib/speaking-report";
import { createPracticeStore, type Attempt } from "../src/lib/storage";

const id = "repeat-1";
const response = ["Practised aloud"];
const result: SpeakingResult = {
  recordingId: crypto.randomUUID(),
  report: {
    transcript: "We will change the classroom.",
    pauses: [{ startMs: 1200, durationMs: 2100, before: 8 }],
    content: { score: 2, feedback: "You left out the reason for the change." },
    pronunciation: { score: 5, feedback: "Classroom sounded clear." },
    fluency: { score: 4, feedback: "You kept a steady rhythm." },
    nextStep: "Try adding the phrase “because this one is too small.”",
  },
};
const draft: Session = {
  id: crypto.randomUUID(),
  title: "Repeat sentence",
  skill: "speaking",
  ids: [id],
  position: 0,
  seconds: 10,
  checked: [id],
  responses: { [id]: response },
  speakingResults: { [id]: result },
};
const attempt: Attempt = {
  id: draft.id,
  title: draft.title,
  skill: draft.skill,
  completedAt: new Date().toISOString(),
  seconds: draft.seconds,
  items: [assess(id, response, undefined, result)],
};

test("AI feedback stays separate from right/wrong totals and legacy self-review", () => {
  assert.deepEqual(attempt.items[0], { questionId: id, response, correct: null, speakingResult: result });
  assert.deepEqual(assess(id, response), { questionId: id, response, correct: null });
  assert.equal(assess("wfd-1", response, undefined, result).speakingResult, undefined);
});

test("local drafts and history retain valid reports and discard damaged ones independently", async (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const data = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: data.get.bind(data), setItem: data.set.bind(data) },
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  t.mock.method(globalThis, "fetch", async () => Response.json({ mode: "local" }));
  const store = createPracticeStore();
  store.editDraft(draft);
  assert.deepEqual(createPracticeStore().currentDraft(), draft);
  await store.saveAttempt(attempt);
  assert.deepEqual(createPracticeStore().cachedProgress().attempts, [attempt]);

  const broken = { ...result, recordingId: "invalid" };
  const extra = {
    ...draft,
    ids: [id, "repeat-2", "wfd-1"],
    checked: [id, "repeat-2", "wfd-1"],
    speakingResults: { [id]: result, "repeat-2": broken, "wfd-1": result },
  };
  data.set("pte-core.draft", JSON.stringify(extra));
  assert.deepEqual(createPracticeStore().currentDraft()?.speakingResults, draft.speakingResults);
  const badItem = { ...attempt.items[0], speakingResult: broken };
  const history = { ...attempt, items: [...attempt.items, badItem] };
  data.set("pte-core.progress.v1", JSON.stringify({ attempts: [history], bookmarks: [] }));
  assert.deepEqual(createPracticeStore().cachedProgress().attempts[0].items, [
    ...attempt.items,
    assess(id, response),
  ]);
});

test("cloud progress validates checked speaking drafts and preserves reports while regrading", async (t) => {
  const env = process.env;
  const transport = neonConfig.fetchFunction;
  t.after(() => {
    process.env = env;
    neonConfig.fetchFunction = transport;
  });
  process.env = { NODE_ENV: "test", DATABASE_URL: "postgresql://practice:fixture@local.invalid/practice" };
  t.mock.method(sessionReader, "currentUser", async () => ({ id: "learner" }));
  const params: string[] = [];
  neonConfig.fetchFunction = async (_url: string, init: RequestInit) => {
    params.push(...JSON.parse(String(init.body)).params);
    return Response.json({ fields: [], rows: [] });
  };
  const post = (body: object) =>
    POST(
      new NextRequest("https://practice.example/api/progress", {
        method: "POST",
        headers: { "content-type": "application/json", "x-practice-account": "learner" },
        body: JSON.stringify(body),
      }),
    );
  const save = (value: Session) => post({ draft: { value, updatedAt: attempt.completedAt } });
  const savedJson = () => JSON.parse(params.find((p) => String(p).includes(result.recordingId))!);
  assert.equal((await save({ ...draft, checked: [] })).status, 400);
  assert.equal((await save({ ...draft, speakingResults: { "wfd-1": result } })).status, 400);
  assert.equal((await save(draft)).status, 200);
  assert.deepEqual(savedJson(), draft);
  params.length = 0;
  const item = { ...attempt.items[0], correct: true };
  assert.equal((await post({ attempts: [{ ...attempt, items: [item] }] })).status, 200);
  assert.deepEqual(savedJson(), attempt.items);
  const bad = { ...item, speakingResult: { ...result, recordingId: "invalid" } };
  assert.equal((await post({ attempts: [{ ...attempt, items: [bad] }] })).status, 400);
});
