import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { neonConfig } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { NextRequest } from "next/server";
import { GET, POST } from "../src/app/api/progress/route";
import { sessionReader } from "../src/lib/auth-server";
import { bank, bySkill, index, type Session } from "../src/lib/practice";

const url = "https://practice.example/api/progress";

async function localDatabase(t: TestContext) {
  const pg = new PGlite();
  const oldURL = process.env.DATABASE_URL;
  const fetchFunction = neonConfig.fetchFunction;
  t.after(async () => {
    neonConfig.fetchFunction = fetchFunction;
    if (oldURL === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = oldURL;
    await pg.close();
  });
  await migrate(drizzle(pg), { migrationsFolder: "./drizzle" });

  // Run the actual route and its generated SQL. Replace only the HTTP transport,
  // returning the text results that Neon normally sends to its client driver.
  process.env.DATABASE_URL = "postgresql://practice:fixture@local.invalid/practice";
  async function execute({ query, params }: { query: string; params: unknown[] }) {
    const { fields, rows } = await pg.query<unknown[]>(query, params, { rowMode: "array" });
    const text = (v: unknown) =>
      v instanceof Date ? v.toISOString() : typeof v === "string" ? v : JSON.stringify(v);
    return { fields, rows: rows.map((r) => r.map(text)) };
  }
  neonConfig.fetchFunction = async (_: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    return Response.json(
      body.queries ? { results: await Promise.all(body.queries.map(execute)) } : await execute(body),
    );
  };
  return pg;
}

test("Drizzle migrations and signed-in attempts work with local Postgres", async (t) => {
  const pg = await localDatabase(t);
  const headers = { "x-practice-account": "learner" };
  t.mock.method(sessionReader, "currentUser", async () => ({ id: "learner" }));
  const fixture = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  assert.equal((await GET(new NextRequest(url, { headers }))).status, 503);
  process.env.DATABASE_URL = fixture;

  const get = () => GET(new NextRequest(url, { headers })).then((r) => r.json());
  const post = (data: object) =>
    POST(
      new NextRequest(url, {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify(data),
      }),
    );
  const attempt = {
    id: crypto.randomUUID(),
    title: "Practice",
    skill: "mixed",
    completedAt: new Date().toISOString(),
    seconds: 9,
    items: [
      { questionId: "wfd-1", response: ["a sample"], correct: true },
      { questionId: "pdf-r01-001", response: ["true", "minor", "kinds", "share"], correct: false },
      { questionId: "sst-1", response: ["My summary"], correct: true },
    ],
  };
  assert.equal((await post({ attempts: [{}] })).status, 400);
  for (let i = 0; i < 2; i++) {
    assert.equal((await post({ attempts: [attempt], save: ["wfd-1"] })).status, 200);
  }
  const expected = ["There was a lot of traffic this morning."];
  const stored = {
    ...attempt,
    items: [
      { ...attempt.items[0], correct: false, expected },
      { ...attempt.items[1], correct: true, expected: attempt.items[1].response },
      { ...attempt.items[2], correct: null },
    ],
  };
  assert.deepEqual(await get(), { attempts: [stored], bookmarks: ["wfd-1"], draft: null, mode: "cloud" });
  const totals = await pg.query(
    "select correct_count, incorrect_count, score_percent from practice_attempts",
  );
  assert.deepEqual(totals.rows, [{ correct_count: 1, incorrect_count: 1, score_percent: 50 }]);
  const mistakes = await pg.query(
    "select attempt_id, question_id, response, expected from practice_wrong_answers",
  );
  assert.deepEqual(mistakes.rows, [
    { attempt_id: attempt.id, question_id: "wfd-1", response: ["a sample"], expected },
  ]);
  const retry = { ...attempt, id: crypto.randomUUID(), items: [{ ...attempt.items[0], response: expected }] };
  const self = { ...attempt, id: crypto.randomUUID(), items: [attempt.items[2]] };
  assert.equal((await post({ attempts: [retry, self] })).status, 200);
  const persisted = await pg.query("select score_percent from practice_attempts order by score_percent");
  assert.deepEqual(persisted.rows, [{ score_percent: 50 }, { score_percent: 100 }, { score_percent: null }]);
  assert.deepEqual((await pg.query("select attempt_id from practice_wrong_answers")).rows, [
    { attempt_id: attempt.id },
  ]);
  assert.equal((await GET(new NextRequest(url))).status, 401);
  assert.equal((await post({ remove: ["wfd-1"] })).status, 200);
  assert.deepEqual((await get()).bookmarks, []);

  // Full mixed tests and even a set of every saved question fit into one attempt.
  const retired = Array.from({ length: 100 }, (_, i) => ({ id: "retired-" + i, answers: ["old"] }));
  for (const questions of [bySkill("mixed"), bank, [...index.values(), ...retired]]) {
    const id = crypto.randomUUID();
    const items = questions.map((q, i) => ({
      questionId: q.id,
      response: i === 0 ? ["mistake"] : q.answers,
      correct: null,
    }));
    assert.equal((await post({ attempts: [{ ...attempt, id, items }] })).status, 200);
    const totals = await pg.query(
      "select jsonb_array_length(items) as total, correct_count, incorrect_count from practice_attempts where id = $1",
      [id],
    );
    assert.deepEqual(totals.rows, [{ total: questions.length, correct_count: 507, incorrect_count: 1 }]);
    const wrong = await pg.query("select question_id from practice_wrong_answers where attempt_id = $1", [
      id,
    ]);
    assert.deepEqual(wrong.rows, [{ question_id: "wfd-1" }]);
  }
});

test("verified accounts share progress across browsers and stay isolated from each other and guests", async (t) => {
  await localDatabase(t);
  const alice = { id: crypto.randomUUID(), name: "Alice", email: "alice@example.test" };
  const bob = { id: crypto.randomUUID(), name: "Bob", email: "bob@example.test" };
  let user: typeof alice | null = null;
  t.mock.method(sessionReader, "currentUser", async () => user);

  const browser = "pte-practice=" + crypto.randomUUID();
  function request(account?: string, body?: object, cookie = browser) {
    const headers = new Headers({ cookie, "content-type": "application/json" });
    if (account) headers.set("x-practice-account", account);
    if (user) headers.set("cookie", cookie + "; __Secure-neon-auth.session_token=fixture");
    return new NextRequest(url, {
      method: body ? "POST" : "GET",
      headers,
      body: JSON.stringify(body),
    });
  }
  const read = async (account?: string, cookie?: string) => {
    const result = await GET(request(account, undefined, cookie));
    assert.equal(result.status, 200);
    return result.json();
  };
  const write = async (account: string | undefined, data: object, status = 200) => {
    assert.equal((await POST(request(account, data))).status, status);
  };
  const value: Session = {
    id: crypto.randomUUID(),
    title: "Reading",
    skill: "reading",
    seconds: 9,
    ids: ["pdf-r01-001", "pdf-r01-002"],
    position: 1,
    checked: ["pdf-r01-001"],
    responses: { "pdf-r01-001": ["true", "minor", "kinds", "share"], "pdf-r01-002": ["partial"] },
  };
  const draft = { value, updatedAt: "2025-01-01T00:00:00.000Z" };
  const attempt = {
    id: crypto.randomUUID(),
    title: "Listening",
    skill: "listening",
    completedAt: draft.updatedAt,
    seconds: 11,
    items: [{ questionId: "wfd-1", response: ["mistake"], correct: true }],
  };

  // Neither an old guest cookie nor a client-supplied ID grants access.
  const guest = await GET(request());
  assert.equal(guest.status, 401);
  assert.equal(guest.headers.get("set-cookie"), null);
  await write(undefined, { save: ["sst-1"] }, 401);
  await write(undefined, { draft }, 401);
  await write(alice.id, { draft }, 401);
  await write(alice.id, { attempts: [attempt] }, 401);
  assert.equal((await GET(request(alice.id))).status, 401);
  user = alice;
  assert.equal((await GET(request())).status, 401);
  assert.deepEqual(await read(alice.id), { mode: "cloud", draft: null, bookmarks: [], attempts: [] });
  await write(alice.id, { draft, attempts: [attempt], save: ["wfd-1"] });
  const saved = await read(alice.id, "pte-practice=" + crypto.randomUUID());
  assert.deepEqual(saved.draft, draft);
  assert.deepEqual(saved.bookmarks, ["wfd-1"]);
  assert.equal(saved.attempts.length, 1);
  assert.equal(saved.attempts[0].id, attempt.id);
  assert.equal(saved.attempts[0].items[0].correct, false);

  // Switching accounts in the same browser must invalidate writes from stale tabs.
  user = bob;
  assert.equal((await GET(request(alice.id))).status, 401);
  await write(alice.id, { remove: ["wfd-1"] }, 401);
  assert.deepEqual(await read(bob.id), { mode: "cloud", draft: null, bookmarks: [], attempts: [] });
  await write(bob.id, { save: ["wfd-2"], draft: { ...draft, value: { ...value, title: "Bob" } } });
  assert.equal((await read(bob.id)).draft.value.title, "Bob");
  user = null;
  assert.equal((await GET(request())).status, 401);
  assert.equal((await GET(request(bob.id))).status, 401);
  user = alice;
  assert.deepEqual(await read(alice.id), saved);

  // Old saves cannot overwrite newer answers or resurrect a finished test.
  const newer = { value: { ...value, seconds: 42 }, updatedAt: "2025-01-01T00:01:00.000Z" };
  await write(alice.id, { draft: newer });
  await write(alice.id, { draft });
  await write(alice.id, { draft: { ...draft, updatedAt: newer.updatedAt } });
  assert.deepEqual((await read(alice.id)).draft, newer);
  const cleared = { value: null, updatedAt: "2025-01-01T00:02:00.000Z" };
  await write(alice.id, { draft: cleared });
  await write(alice.id, { draft: newer });
  assert.deepEqual((await read(alice.id)).draft, cleared);
  await write(alice.id, { draft: { ...draft, value: { ...value, position: 2 } } }, 400);
  await write(
    alice.id,
    { draft: { ...draft, value: { ...value, responses: { "wfd-1": ["wrong set"] } } } },
    400,
  );
  const questionId = "pdf-email-001";
  const emailResult = { form: { score: 0, feedback: "Too short." }, assessment: null };
  const email = {
    ...value,
    skill: "writing",
    ids: [questionId],
    position: 0,
    checked: [questionId],
    responses: { [questionId]: ["Dear parents,"] },
    emailDeadlines: { [questionId]: 1800000000000 },
    emailResults: { [questionId]: emailResult },
  };
  const emailDraft = { value: email, updatedAt: "2025-01-01T00:03:00.000Z" };
  await write(alice.id, { draft: emailDraft });
  assert.deepEqual((await read(alice.id)).draft, emailDraft);
  await write(
    alice.id,
    { draft: { ...emailDraft, value: { ...email, emailDeadlines: { "wfd-1": 123 } } } },
    400,
  );
  const item = { questionId, response: ["Dear parents,"], correct: null, emailResult };
  await write(alice.id, { attempts: [{ ...attempt, id: email.id, skill: "writing", items: [item] }] });
  const history = (await read(alice.id)).attempts as Array<{ id: string; items: unknown[] }>;
  assert.deepEqual(history.find((a) => a.id === email.id)?.items, [item]);
  const summaryResult = {
    kind: "spokenSummary",
    form: { score: 0, feedback: "Too short." },
    assessment: null,
  };
  const summaries = {
    ...value,
    id: crypto.randomUUID(),
    skill: "mixed",
    title: "Summaries",
    ids: ["summary-3", "sst-1"],
    position: 1,
    checked: ["sst-1"],
    responses: { "sst-1": ["Keep calm."] },
    summaryDeadlines: { "summary-3": 1800000000000, "sst-1": 1800000040000 },
    summaryTimerVersion: 2,
    summaryResults: { "sst-1": summaryResult },
  };
  const summaryDraft = { value: summaries, updatedAt: "2025-01-01T00:04:00.000Z" };
  const summaryItem = { questionId: "sst-1", response: ["Keep calm."], correct: null, summaryResult };
  await write(alice.id, {
    draft: summaryDraft,
    attempts: [{ ...attempt, id: summaries.id, items: [summaryItem] }],
  });
  const synced = await read(alice.id);
  assert.deepEqual(synced.draft, summaryDraft);
  assert.deepEqual(synced.attempts.find((a: { id: string }) => a.id === summaries.id).items, [summaryItem]);
  for (const bad of [
    { summaryDeadlines: { "wfd-1": 123 } },
    { checked: [] },
    { summaryResults: { "sst-1": { ...summaryResult, kind: "summary" } } },
  ]) {
    await write(alice.id, { draft: { ...summaryDraft, value: { ...summaries, ...bad } } }, 400);
  }
  user = bob;
  assert.equal((await read(bob.id)).draft.value.title, "Bob");
});
