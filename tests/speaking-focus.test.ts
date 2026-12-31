import assert from "node:assert/strict";
import { test } from "node:test";
import { assess } from "../src/lib/attempts";
import type { Session } from "../src/lib/practice";
import { speakingFocus } from "../src/lib/speaking-focus";
import type { SpeakingResult } from "../src/lib/speaking-report";
import type { Attempt } from "../src/lib/storage";

function recording(content: number, pronunciation: number, fluency: number): SpeakingResult {
  return {
    recordingId: crypto.randomUUID(),
    report: {
      transcript: "Some speech.",
      content: { score: content, feedback: "Content." },
      pronunciation: { score: pronunciation, feedback: "Pronunciation." },
      fluency: { score: fluency, feedback: "Fluency." },
      nextStep: "Practise the last phrase.",
    },
  };
}

function attempt(day: number, scores: Record<string, SpeakingResult>): Attempt {
  return {
    id: "attempt-" + day,
    title: "Speaking",
    skill: "speaking",
    completedAt: new Date(Date.UTC(2026, 0, day)).toISOString(),
    seconds: 15,
    items: Object.entries(scores).map(([id, score]) => assess(id, ["Practised aloud"], undefined, score)),
  };
}

test("ranks questions by full score history and uses the newest coaching tip", () => {
  const latest = recording(5, 3, 4);
  latest.report.nextStep = "Practise the vowel sound.";
  const first = attempt(1, {
    "aloud-1": recording(3, 1, 2),
    "short-1": recording(4, 4, 0),
    "repeat-1": recording(1, 1, 2),
  });
  const second = attempt(2, { "aloud-1": latest });
  const scores = speakingFocus([first, second], null);
  assert.deepEqual(
    scores.map((s) => s.question.id),
    ["repeat-1", "aloud-1", "short-1"],
  );
  assert.equal(scores[1].average, 3);
  assert.equal(scores[1].latest, 4);
  assert.equal(scores[1].count, 2);
  assert.deepEqual(scores[1].weakest, ["Pronunciation"]);
  assert.equal(scores[1].weakestAverage, 2);
  assert.equal(scores[1].nextStep, latest.report.nextStep);
  assert.deepEqual(scores[0].weakest, ["Content", "Pronunciation"]);
  assert.equal(scores[2].average, 4);
  assert.deepEqual(scores[2].weakest, ["Content", "Pronunciation"]);
});

test("includes checked drafts, counts a recording once and ignores unscored practice", () => {
  const prior = attempt(1, { "aloud-1": recording(1, 1, 1) });
  const next = recording(3, 3, 3);
  const draft: Session = {
    id: "active",
    title: "Speaking",
    skill: "speaking",
    ids: ["aloud-1", "aloud-2"],
    position: 1,
    seconds: 10,
    responses: { "aloud-1": ["Practised aloud"] },
    checked: ["aloud-1"],
    speakingResults: { "aloud-1": next, "aloud-2": recording(0, 0, 0) },
  };
  assert.equal(speakingFocus([], draft).length, 1);
  const [score] = speakingFocus([prior], draft);
  assert.equal(score.average, 2);
  assert.equal(score.latest, 3);
  assert.equal(speakingFocus([prior, attempt(2, { "aloud-1": next })], draft)[0].count, 2);
  const skipped = attempt(3, {});
  skipped.items.push(assess("aloud-1", ["Reviewed sample"]), assess("repeat-1", []));
  assert.deepEqual(speakingFocus([skipped], null), []);
});
