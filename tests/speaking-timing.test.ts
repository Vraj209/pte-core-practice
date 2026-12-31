import { test } from "node:test";
import assert from "node:assert/strict";
import { bySkill } from "../src/lib/practice";
import { speakingTiming } from "../src/lib/speaking-limits";

test("every speaking task has a preparation and answer limit separate from prompt playback", () => {
  const expected = {
    repeat: { prep: 0, answer: 40 },
    short: { prep: 0, answer: 10 },
    situation: { prep: 20, answer: 40 },
    describe: { prep: 25, answer: 40 },
  };
  for (const q of bySkill("speaking")) {
    const timing = speakingTiming(q);
    if (q.kind === "aloud") {
      assert.ok(q.passage && [30, 40].includes(timing.prep), q.id);
      assert.equal(timing.answer, timing.prep);
    } else {
      assert.deepEqual(timing, expected[q.kind as keyof typeof expected], q.id);
    }
    assert.equal(Boolean(q.audio), ["repeat", "short", "situation"].includes(q.kind), q.id);
    if (q.kind === "situation") assert.equal(q.audio, q.prompt, q.id);
  }
});

test("Read aloud uses the passage length for both clocks", () => {
  const timing = (words: number) => speakingTiming({ kind: "aloud", passage: "word ".repeat(words) });
  assert.deepEqual(timing(50), { prep: 30, answer: 30 });
  assert.deepEqual(timing(51), { prep: 40, answer: 40 });
});
