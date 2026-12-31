import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import {
  cachedProgress,
  createPracticeStore,
  loadProgress,
  saveAttempt,
  setBookmark,
  type Attempt,
} from "../src/lib/storage";
import type { Session } from "../src/lib/practice";

function attempt(seconds: number): Attempt {
  return {
    id: crypto.randomUUID(),
    completedAt: new Date(seconds * 1000).toISOString(),
    title: "Dictation",
    skill: "listening",
    seconds,
    items: [{ questionId: "wfd-1", response: ["An incorrect answer"], correct: false }],
  };
}

test("signed-in caches isolate users and retry unsaved drafts without copying guests automatically", async (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const fetch = globalThis.fetch;
  const data = new Map<string, string>();
  t.after(() => {
    globalThis.fetch = fetch;
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    },
  });
  const guest = attempt(1);
  const session: Session = {
    id: crypto.randomUUID(),
    title: "Test",
    seconds: 9,
    skill: "listening",
    position: 1,
    ids: ["wfd-1", "wfd-2"],
    checked: ["wfd-1"],
    responses: { "wfd-1": ["A draft"] },
  };
  data.set("pte-core.progress.v1", JSON.stringify({ attempts: [guest], bookmarks: ["wfd-1"] }));
  data.set("pte-core.draft", JSON.stringify(session));
  let offline = false;
  const cloud = {
    attempts: [] as Attempt[],
    bookmarks: [] as string[],
    draft: null as null | { value: Session | null; updatedAt: string },
  };
  const headers: string[] = [];
  globalThis.fetch = async (_url, init) => {
    headers.push(new Headers(init?.headers).get("x-practice-account") || "missing");
    if (offline) return new Response(null, { status: 503 });
    if (!init?.body) return Response.json({ ...cloud, mode: "cloud" });
    const body = JSON.parse(String(init.body));
    if (body.draft) cloud.draft = body.draft;
    if (body.attempts) cloud.attempts.push(...body.attempts);
    if (body.save) cloud.bookmarks.push(...body.save);
    return Response.json({ mode: "cloud" });
  };
  const a = createPracticeStore("alice");
  await a.loadProgress();
  assert.equal(a.currentDraft(), null);
  assert.deepEqual(a.cachedProgress().attempts, []);
  await a.importGuest();
  await a.importGuest();
  assert.deepEqual(cloud.attempts, [guest]);
  assert.deepEqual(cloud.bookmarks, ["wfd-1"]);
  assert.deepEqual(cloud.draft?.value, session);
  const b = createPracticeStore("bob");
  assert.equal(b.currentDraft(), null);
  assert.deepEqual(b.cachedProgress(), { attempts: [], bookmarks: [] });
  offline = true;
  a.editDraft({ ...session, position: 0 });
  assert.equal(await a.flushDraft(), "offline");
  const reload = createPracticeStore("alice");
  offline = false;
  await reload.loadProgress();
  assert.equal(cloud.draft?.value?.position, 0);
  await reload.saveAttempt({ ...attempt(2), id: session.id });
  assert.equal(cloud.draft?.value, null);
  assert.ok(headers.length > 0 && headers.every((x) => x === "alice"));
  reload.clearAccountCache();
  assert.deepEqual(createPracticeStore("alice").cachedProgress().attempts, []);
  assert.deepEqual(createPracticeStore().cachedProgress().attempts, [guest]);
});

function fixture(t: TestContext) {
  const storage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const fetch = globalThis.fetch;
  t.after(() => {
    if (storage) Object.defineProperty(globalThis, "localStorage", storage);
    else Reflect.deleteProperty(globalThis, "localStorage");
    globalThis.fetch = fetch;
  });
  const state = {
    local: false,
    rejectAttempts: false,
    cache: "",
    remote: new Map<string, Attempt>(),
    bookmarks: new Set<string>(),
    batches: [] as { count: number; bytes: number }[],
  };
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: () => state.cache || null,
      setItem: (_key: string, value: string) => {
        state.cache = value;
      },
    },
  });
  globalThis.fetch = async (_input, init) => {
    if (state.local) return Response.json({ mode: "local" });
    if (!init?.body) {
      return Response.json({
        mode: "cloud",
        attempts: [...state.remote.values()],
        bookmarks: [...state.bookmarks],
      });
    }
    const body = String(init.body);
    const { attempts = [], save = [], remove = [] } = JSON.parse(body);
    if (attempts.length) {
      state.batches.push({ count: attempts.length, bytes: Buffer.byteLength(body) });
      if (state.rejectAttempts) return new Response(null, { status: 503 });
      for (const item of attempts) state.remote.set(item.id, item);
    }
    for (const id of save) state.bookmarks.add(id);
    for (const id of remove) state.bookmarks.delete(id);
    return Response.json({ mode: "cloud" });
  };
  return state;
}

test("older SST drafts keep time already spent and switch from ten to eight minutes only once", (t) => {
  const state = fixture(t);
  const start = Date.now() - 60_000;
  const draft: Session = {
    id: crypto.randomUUID(),
    title: "Summaries",
    skill: "mixed",
    ids: ["sst-1", "summary-3"],
    position: 0,
    seconds: 60,
    checked: [],
    responses: { "sst-1": ["A saved answer"] },
    summaryDeadlines: { "sst-1": start + 600_000, "summary-3": start + 600_000 },
  };
  state.cache = JSON.stringify(draft);
  const store = createPracticeStore();
  const restored = store.currentDraft()!;
  assert.deepEqual(restored.summaryDeadlines, { "sst-1": start + 480_000, "summary-3": start + 600_000 });
  assert.deepEqual(restored.responses, draft.responses);
  store.editDraft(restored);
  assert.deepEqual(createPracticeStore().currentDraft()?.summaryDeadlines, restored.summaryDeadlines);
});

test("older Reading drafts resume on the PDF questions and retain their answers", (t) => {
  const state = fixture(t);
  const draft: Session = {
    id: crypto.randomUUID(),
    title: "Reading",
    skill: "reading",
    seconds: 80,
    ids: ["pdf-r03-001", "r-order-4", "r-single-2", "pdf-r05-001", "r-multiple-1"],
    position: 2,
    responses: { "pdf-r03-001": ["Why people love to travel overseas..."], "r-single-2": ["old"] },
    checked: ["pdf-r03-001", "r-single-2"],
    editing: "r-single-2",
  };
  state.cache = JSON.stringify(draft);
  const resumed = createPracticeStore().currentDraft();
  assert.ok(resumed);
  assert.deepEqual(resumed.ids, ["pdf-r03-001", "pdf-r05-001"]);
  assert.equal(resumed.position, 1);
  assert.deepEqual(resumed.responses, { "pdf-r03-001": draft.responses["pdf-r03-001"] });
  assert.deepEqual(resumed.checked, ["pdf-r03-001"]);
  assert.equal(resumed.editing, undefined);
});

test("older email drafts keep PDF answers when the extra emails are removed", (t) => {
  const state = fixture(t);
  const draft: Session = {
    id: crypto.randomUUID(),
    title: "Write an email",
    skill: "writing",
    seconds: 45,
    ids: ["pdf-email-001", "pdf-email-002", "email-1"],
    position: 2,
    responses: { "pdf-email-001": ["Dear parents,"], "email-1": ["Hi Monica,"] },
    checked: ["pdf-email-001", "email-1"],
    editing: "email-1",
  };
  state.cache = JSON.stringify(draft);
  const resumed = createPracticeStore().currentDraft();
  assert.ok(resumed);
  assert.deepEqual(resumed.ids, ["pdf-email-001", "pdf-email-002"]);
  assert.equal(resumed.position, 1);
  assert.deepEqual(resumed.responses, { "pdf-email-001": ["Dear parents,"] });
  assert.deepEqual(resumed.checked, ["pdf-email-001"]);
  assert.equal(resumed.editing, undefined);

  state.cache = JSON.stringify({ ...draft, ids: ["email-1"], position: 0 });
  assert.equal(createPracticeStore().currentDraft(), null);
});

test("bad email feedback cannot hide a draft or its history", (t) => {
  const state = fixture(t);
  const id = "pdf-email-001";
  const answer = ["Dear parents,"];
  const damaged = { assessment: { content: null } };
  state.cache = JSON.stringify({
    id: crypto.randomUUID(),
    skill: "writing",
    title: "Write an email",
    seconds: 2,
    position: 0,
    ids: [id],
    responses: { [id]: answer },
    checked: [id],
    emailResults: { [id]: damaged },
  });
  const draft = createPracticeStore().currentDraft();
  assert.deepEqual(draft?.responses[id], answer);
  assert.equal(draft?.emailResults?.[id], undefined);
  const item = { questionId: id, response: answer, correct: null };
  const saved = { ...attempt(2), skill: "writing", items: [{ ...item, emailResult: damaged }] };
  state.cache = JSON.stringify({ attempts: [saved], bookmarks: [] });
  assert.deepEqual(createPracticeStore().cachedProgress().attempts[0].items, [item]);
});

test("a local tab can move to Neon and merge old and new attempts once each", async (t) => {
  const state = fixture(t);
  const earlier = attempt(1),
    local = attempt(2),
    newer = attempt(3);
  state.local = true;
  assert.equal((await loadProgress()).mode, "local");
  assert.equal(await saveAttempt(local), "local");
  assert.deepEqual(cachedProgress().attempts, [local]);
  state.remote.set(earlier.id, earlier);
  state.local = false;
  assert.equal(await saveAttempt(newer), "cloud");
  assert.equal(state.remote.size, 3);
  assert.deepEqual((await loadProgress()).attempts, [newer, local, earlier]);
  assert.equal(state.batches.length, 1);
  state.cache = "";
  assert.deepEqual((await loadProgress()).attempts, [newer, local, earlier]);
});

test("failed attempt uploads stay offline through unrelated writes and retry on reconnect", async (t) => {
  const state = fixture(t);
  const original = attempt(15);
  await loadProgress();
  state.rejectAttempts = true;
  assert.equal(await saveAttempt(original), "offline");
  assert.equal(await setBookmark("wfd-1", true), "offline");
  assert.deepEqual(cachedProgress(), { attempts: [original], bookmarks: ["wfd-1"] });
  assert.equal(state.remote.size, 0);
  state.rejectAttempts = false;
  assert.equal((await loadProgress()).mode, "cloud");
  assert.deepEqual([...state.remote.values()], [original]);
  assert.deepEqual([...state.bookmarks], ["wfd-1"]);
  await loadProgress();
  assert.equal(state.batches.length, 3);
});

test("migration respects the count and encoded byte limits even for Unicode responses", async (t) => {
  const state = fixture(t);
  const attempts = Array.from({ length: 27 }, (_, i) => attempt(i));
  for (const row of attempts.slice(-2)) {
    row.items = Array.from({ length: 100 }, () => ({
      questionId: "wfd-1",
      response: ["精".repeat(4000)],
      correct: false,
    }));
  }
  state.cache = JSON.stringify({ attempts, bookmarks: [] });
  assert.equal((await loadProgress()).mode, "cloud");
  assert.deepEqual(
    state.batches.map((row) => row.count),
    [25, 1, 1],
  );
  assert.ok(state.batches.every((row) => row.bytes <= 2_000_000));
  assert.equal(state.remote.size, attempts.length);
});
