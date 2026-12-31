import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import aloudAudio from "../src/data/aloud-audio.json";
import {
  bank,
  bySkill,
  completed,
  dictationDiff,
  grade,
  graded,
  index,
  sessionProgress,
  scoreOnLeave,
  score,
  types,
} from "../src/lib/practice";

test("all practice items have answers, working media references and grading rules", () => {
  for (const q of bank) {
    assert.ok(types[q.kind] && q.title && q.source && q.answers.length, q.id);
    assert.ok(completed(q, q.answers), q.id);
    assert.equal(grade(q, []), graded(q) ? false : null, q.id);
    assert.equal(grade(q, q.answers), graded(q) ? true : null, q.id);
    if (q.audio) assert.ok(statSync("public/audio/" + q.id + ".mp3").size > 1024, q.id);
    if (q.image) assert.ok(statSync("public" + q.image).size > 1024, q.id);
    if (q.kind === "blanks") assert.equal(q.passage!.split("___").length, q.answers.length + 1, q.id);
    if (q.skill === "reading" && q.kind === "blanks" && !q.suggested) {
      assert.ok(q.options?.length, q.id);
      assert.equal(new Set(q.options).size, q.options.length, q.id);
      assert.equal(new Set(q.answers).size, q.answers.length, q.id);
    }
    if (q.kind === "highlight" || q.kind === "multiple") {
      assert.equal(grade(q, [...q.answers].reverse()), true, q.id);
      assert.equal(grade(q, [...q.answers, "wrong"]), false, q.id);
      assert.equal(grade(q, q.answers.slice(1)), false, q.id);
    }
    if (q.kind === "highlight")
      assert.ok(
        q.answers.every((i) => q.passage!.split(/\s+/)[Number(i)]),
        q.id,
      );
    if (q.options && !q.suggested)
      assert.ok(
        q.answers.every((a) => q.options!.includes(a)),
        q.id,
      );
  }
});

test("Read Aloud recordings match the installed samples and stay separate from timed prompts", () => {
  const files = readdirSync("public/audio").filter((name) => name.startsWith("aloud-"));
  const samples = Object.keys(aloudAudio).map((id) => id + ".mp3");
  assert.deepEqual(files.sort(), samples.sort());
  const passages = new Map<string, string>();
  for (const [id, hash] of Object.entries(aloudAudio)) {
    const q = index.get(id)!;
    assert.equal(q.kind, "aloud", id);
    assert.equal(q.audio, undefined, id);
    assert.deepEqual(q.answers, [q.passage], id);
    assert.ok(statSync("public/audio/" + id + ".mp3").size > 1024, id);
    if (passages.has(hash)) assert.equal(q.passage, passages.get(hash), id);
    passages.set(hash, q.passage!);
  }
});

test("dictation ignores punctuation and case, and aligns omissions with the answer", () => {
  const q = index.get("wfd-1")!;
  assert.equal(grade(q, ["there WAS a lot of traffic this morning"]), true);
  assert.equal(grade(q, ["there was a lot of traffic this mornings"]), false);
  const diff = dictationDiff(q.answers[0], "There was no traffic this morning");
  assert.deepEqual(
    diff.filter((t) => t.state === "extra").map((t) => t.word),
    ["no"],
  );
  assert.deepEqual(
    diff.filter((t) => t.state === "missing").map((t) => t.word),
    ["a", "lot", "of"],
  );
});

test("full tests include both complete banks and self-review never reduces a score", () => {
  const qs = bySkill("mixed");
  assert.equal(qs.filter((q) => q.skill === "listening").length, 231);
  assert.equal(qs.filter((q) => q.skill === "reading").length, 299);
  assert.equal(qs.filter(graded).length, 508);
  assert.equal(new Set(qs.map((q) => q.id)).size, 530);
  const items = [true, false, null].map((correct, i) => ({ questionId: qs[i].id, correct, response: [] }));
  assert.deepEqual(
    score({
      id: "sample",
      title: "Test",
      skill: "mixed",
      seconds: 10,
      completedAt: new Date().toISOString(),
      items,
    }),
    { total: 2, right: 1, wrong: 1, percent: 50 },
  );
});

test("live counts exclude unfinished answers, track edits and separate self-review", () => {
  const dictation = index.get("wfd-1")!;
  const dropdown = bySkill("reading")[0];
  const multi = bank.find((q) => q.kind === "multiple")!;
  const spoken = bank.find((q) => q.kind === "spokenSummary")!;
  const ids = [dictation.id, dropdown.id, multi.id, spoken.id];
  const responses = { [dictation.id]: ["Still typing"], [dropdown.id]: ["true"], [spoken.id]: ["Summary"] };
  const draft = { ids, responses, checked: [], editing: dictation.id };
  assert.ok(scoreOnLeave(dictation) && scoreOnLeave(multi) && !scoreOnLeave(dropdown));
  assert.deepEqual(sessionProgress(draft), {
    states: ["partial", "partial", "unanswered", "self"],
    counts: { correct: 0, incorrect: 0, self: 1, remaining: 3 },
    gradable: 3,
    incomplete: [1, 2],
  });
  const moved = { ids, responses, checked: [dropdown.id] };
  assert.deepEqual(sessionProgress(moved).states, ["incorrect", "incorrect", "unanswered", "self"]);
  responses[dictation.id] = dictation.answers;
  responses[multi.id] = multi.answers;
  assert.deepEqual(sessionProgress({ ...moved, editing: multi.id }).states, [
    "correct",
    "incorrect",
    "partial",
    "self",
  ]);
  assert.deepEqual(sessionProgress(moved).counts, { correct: 2, incorrect: 1, self: 1, remaining: 0 });
});
