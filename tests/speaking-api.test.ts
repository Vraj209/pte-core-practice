import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { test, type TestContext } from "node:test";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { NextRequest } from "next/server";
import { DELETE, GET, POST } from "../src/app/api/speaking/route";
import { sessionReader } from "../src/lib/auth-server";
import { MAX_SPEAKING_BYTES } from "../src/lib/speaking-limits";

const audio = Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, ...Buffer.from("fixture recording")]);
const trait = { score: 4, feedback: "Clear speech." };
const report = {
  transcript: "We will change the classroom.",
  content: trait,
  pronunciation: trait,
  fluency: trait,
  nextStep: "Include the reason for the change.",
};

function fixture(t: TestContext) {
  const env = process.env;
  t.after(() => {
    process.env = env;
  });
  process.env = {
    NODE_ENV: "test",
    OPENAI_API_KEY: "fixture",
    SPEAKING_BUCKET: "recordings",
    SPEAKING_S3_ENDPOINT: "https://objects.invalid",
    SPEAKING_S3_REGION: "test-region",
    SPEAKING_S3_ACCESS_KEY_ID: "fixture",
    SPEAKING_S3_SECRET_ACCESS_KEY: "fixture",
  };
  const state = { user: "alice", silence: false, fail: false };
  t.mock.method(sessionReader, "currentUser", async () => (state.user ? { id: state.user } : null));
  const ai = t.mock.method(globalThis, "fetch", async () => {
    const text = JSON.stringify({ report: state.silence ? null : report });
    return Response.json({
      status: "completed",
      output: [{ type: "message", content: [{ type: "output_text", text }] }],
    });
  });

  const objects = new Map<string, Buffer>();
  const s3 = t.mock.method(
    S3Client.prototype,
    "send",
    async (command: PutObjectCommand | GetObjectCommand | DeleteObjectCommand) => {
      const key = command.input.Key!;
      if (state.fail) throw new Error("private storage details");
      if (command instanceof PutObjectCommand) {
        assert.equal(command.input.CacheControl, "private, no-store");
        assert.equal(command.input.ContentType, "audio/webm");
        objects.set(key, command.input.Body as Buffer);
      } else if (command instanceof GetObjectCommand) {
        const data = objects.get(key);
        if (!data) throw new NoSuchKey({ message: "Not found", $metadata: { httpStatusCode: 404 } });
        return { Body: Readable.from([data]), ContentType: "audio/webm", ContentLength: data.length };
      } else if (command instanceof DeleteObjectCommand) objects.delete(key);
      return {};
    },
  );
  return { state, objects, ai, s3 };
}

type Options = {
  site?: string;
  account?: string;
  question?: string;
  recordingId?: string;
  headers?: Record<string, string>;
  body?: Uint8Array<ArrayBuffer>;
};

function request(method: "POST" | "GET" | "DELETE", options: Options = {}) {
  const url = new URL("/api/speaking", options.site ?? "https://practice.example");
  url.searchParams.set("questionId", options.question ?? "repeat-1");
  if (options.recordingId) url.searchParams.set("recordingId", options.recordingId);
  return { POST, GET, DELETE }[method](
    new NextRequest(url, {
      method,
      headers: {
        host: url.host,
        ...(method !== "GET" && { origin: url.origin }),
        "x-practice-account": options.account ?? "alice",
        "content-type": "audio/webm;codecs=opus",
        ...options.headers,
      },
      body: method === "POST" ? (options.body ?? audio) : undefined,
    }),
  );
}

test("checked recordings are private to the verified account and the question", async (t) => {
  const { state, objects } = fixture(t);
  const checked = await request("POST");
  assert.equal(checked.status, 200);
  const { recordingId, report: result } = await checked.json();
  assert.deepEqual(result, report);
  const namespace = createHash("sha256").update("account:alice").digest("hex");
  assert.deepEqual([...objects.keys()], [`speaking/v1/${namespace}/repeat-1/${recordingId}`]);
  assert.equal((await request("GET", { recordingId, question: "repeat-2" })).status, 404);

  state.user = "bob";
  assert.equal((await request("GET", { recordingId })).status, 401);
  assert.equal((await request("GET", { recordingId, account: "bob" })).status, 404);
  await request("DELETE", { recordingId, account: "bob" });
  state.user = "alice";
  const replay = await request("GET", { recordingId });
  assert.equal(replay.headers.get("cache-control"), "private, no-store");
  assert.equal(replay.headers.get("content-type"), "audio/webm");
  assert.deepEqual(new Uint8Array(await replay.arrayBuffer()), audio);
  assert.equal((await request("DELETE", { recordingId })).status, 204);
  assert.equal((await request("GET", { recordingId })).status, 404);
});

test("a gap measured during recording is located in the returned repeat sentence", async (t) => {
  const { ai } = fixture(t);
  const gap = { startMs: 850, durationMs: 1040 };
  ai.mock.mockImplementationOnce(async () => {
    const transcript = [
      { text: "We will", mistake: false, pauseBefore: 0 },
      { text: "change the classroom.", mistake: false, pauseBefore: 1 },
    ];
    const text = JSON.stringify({ report: { ...report, transcript } });
    return Response.json({
      status: "completed",
      output: [{ type: "message", content: [{ type: "output_text", text }] }],
    });
  });
  const response = await request("POST", { headers: { "x-speaking-pauses": JSON.stringify([gap]) } });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).report, { ...report, pauses: [{ before: 8, ...gap }] });
});

test("an old guest cookie cannot access recordings, even on loopback", async (t) => {
  const { state, ai, s3 } = fixture(t);
  state.user = "";
  const cookie = "pte-practice=" + randomUUID();
  const guest = { site: "http://localhost:3000", account: "guest", headers: { cookie } };
  assert.equal((await request("POST", guest)).status, 401);
  process.env.SPEAKING_LOCAL_GUESTS = "true";
  assert.equal((await request("POST", { ...guest, site: "https://practice.example" })).status, 401);
  assert.equal((await request("POST", { ...guest, headers: {} })).status, 401);
  const recordingId = randomUUID();
  assert.equal((await request("POST", guest)).status, 401);
  assert.equal((await request("GET", { ...guest, recordingId })).status, 401);
  assert.equal((await request("DELETE", { ...guest, recordingId })).status, 401);
  state.user = "alice";
  assert.equal((await request("GET", { ...guest, recordingId })).status, 401);
  assert.equal(ai.mock.callCount(), 0);
  assert.equal(s3.mock.callCount(), 0);
});

test("invalid requests are rejected before calling AI or storage", async (t) => {
  const { ai, s3, state } = fixture(t);
  for (const header of [
    "invalid",
    '[{"startMs":150,"durationMs":100}]',
    '[{"startMs":20000,"durationMs":35000}]',
  ]) {
    assert.equal((await request("POST", { headers: { "x-speaking-pauses": header } })).status, 400);
  }
  assert.equal((await request("POST", { account: "bob" })).status, 401);
  assert.equal((await request("POST", { headers: { origin: "https://other.example" } })).status, 403);
  assert.equal((await request("POST", { question: "wfd-1" })).status, 400);
  assert.equal((await request("GET", { recordingId: "../recording" })).status, 400);
  assert.equal((await request("POST", { headers: { "content-type": "text/plain" } })).status, 415);
  assert.equal((await request("POST", { body: new Uint8Array(20) })).status, 415);
  const body = new Uint8Array(MAX_SPEAKING_BYTES + 1);
  assert.equal((await request("POST", { body })).status, 413);
  assert.equal((await request("POST", { headers: { "content-length": String(body.length) } })).status, 413);
  delete process.env.SPEAKING_BUCKET;
  assert.equal((await request("POST")).status, 503);
  state.user = "";
  assert.equal((await request("POST")).status, 401);
  assert.equal(ai.mock.callCount(), 0);
  assert.equal(s3.mock.callCount(), 0);
});

test("silence is never saved and a failed upload does not return a recording ID", async (t) => {
  const { state, s3 } = fixture(t);
  state.silence = true;
  assert.equal((await request("POST")).status, 422);
  assert.equal(s3.mock.callCount(), 0);
  state.silence = false;
  state.fail = true;
  const failed = await request("POST");
  assert.equal(failed.status, 502);
  assert.doesNotMatch(await failed.text(), /private storage details|recordingId/);
});
