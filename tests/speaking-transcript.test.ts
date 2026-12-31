import assert from "node:assert/strict";
import { test } from "node:test";
import { bank, index } from "../src/lib/practice";
import { transcriptFeedback } from "../src/lib/speaking-transcript";

test("read aloud preserves spelling and aligns later words after omissions and repetitions", () => {
  const q = { kind: "aloud" as const, answers: ["We can't miss the last train to Québec tonight."] };
  const transcript = "WE can’t miss, miss the bus to Québec.";
  const feedback = transcriptFeedback(q, { transcript })!;
  assert.deepEqual(feedback.missing, ["last train", "tonight"]);
  assert.deepEqual(
    feedback.words.map(({ start, end, state }) => [transcript.slice(start, end), state]),
    [
      ["WE", "correct"],
      ["can’t", "correct"],
      ["miss", "correct"],
      ["miss", "mistake"],
      ["the", "correct"],
      ["bus", "mistake"],
      ["to", "correct"],
      ["Québec", "correct"],
    ],
  );
});

test("every verbatim speaking reference produces a fully correct transcript", () => {
  for (const q of bank.filter((item) => item.kind === "aloud" || item.kind === "repeat")) {
    const { words, missing } = transcriptFeedback(q, { transcript: q.answers[0] })!;
    assert.ok(words.length > 0 && words.every((w) => w.state === "correct"), q.id);
    assert.deepEqual(missing, [], q.id);
  }
});

test("repeat sentence keeps uncertain speech neutral and does not truncate long transcripts", () => {
  const q = index.get("repeat-1")!;
  const transcript = "We [unclear] change " + "um ".repeat(501) + "the classroom.";
  const { words, missing } = transcriptFeedback(q, { transcript })!;
  assert.equal(words[1].state, "unclear");
  assert.equal(words.filter((w) => w.state === "mistake").length, 501);
  assert.equal(words.at(-1)?.state, "correct");
  assert.deepEqual(missing, ["will", "because this one is too small"]);
});

test("open answers use flagged occurrences without judging them against the sample", () => {
  const q = index.get("describe-1")!;
  const transcript = "They are shopping. She are [unclear] smiling.";
  const mistakes = [{ start: transcript.lastIndexOf("are"), end: transcript.indexOf(" smiling") }];
  const feedback = transcriptFeedback(q, { transcript, mistakes })!;
  assert.deepEqual(
    feedback.words.map((word) => word.state),
    ["correct", "correct", "correct", "correct", "mistake", "unclear", "correct"],
  );
  assert.deepEqual(feedback.missing, []);
  assert.equal(transcriptFeedback(q, { transcript }), null);
  assert.ok(transcriptFeedback(q, { transcript, mistakes: [] })!.words.every((w) => w.state !== "mistake"));
});

test("legacy short answers accept listed alternatives without guessing about synonyms", () => {
  const q = index.get("short-47")!;
  const feedback = transcriptFeedback(q, { transcript: "Hair oil." })!;
  assert.deepEqual(
    feedback.words.map((w) => w.state),
    ["correct", "correct"],
  );
  assert.equal(transcriptFeedback(q, { transcript: "Hair treatment." }), null);
});
