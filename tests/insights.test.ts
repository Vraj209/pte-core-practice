import assert from "node:assert/strict";
import { test } from "node:test";
import { assess, type AttemptItem } from "../src/lib/attempts";
import { buildInsights, type Insights, MIN_MEASURED } from "../src/lib/insights";
import {
  bank,
  bySkill,
  index,
  type Kind,
  type Question,
  type Session,
  type Skill,
} from "../src/lib/practice";
import type { Attempt } from "../src/lib/storage";

function attempt(items: AttemptItem[], day = 1): Attempt {
  return {
    id: "test-" + day,
    completedAt: new Date(Date.UTC(2026, 0, day)).toISOString(),
    items,
    seconds: 1,
    skill: "mixed",
    title: "Practice",
  };
}

const right = (q: Question) => assess(q.id, q.answers);
const dropdowns = bySkill("reading").filter((q) => q.kind === "dropdown");
const section = (report: Insights, skill: Skill, kind: Kind) =>
  report.sections.find((s) => s.skill === skill && s.kind === kind)!;

test("50 distinct completed dropdowns leave 54, even with a retake, a skip and a checked partial draft", () => {
  const first = attempt(dropdowns.map((q, i) => (i < 40 ? right(q) : assess(q.id, []))));
  const retake = attempt(
    [right(dropdowns[1]), assess(dropdowns[2].id, []), assess(dropdowns[51].id, ["word"])],
    2,
  );
  const draft: Session = {
    id: "draft",
    skill: "reading",
    title: "Practice",
    seconds: 16,
    position: 51,
    ids: dropdowns.map((q) => q.id),
    responses: Object.fromEntries(dropdowns.slice(38, 52).map((q) => [q.id, q.answers])),
    checked: [dropdowns[50].id],
    editing: dropdowns[51].id,
  };
  draft.responses[dropdowns[50].id] = [dropdowns[50].answers[0], ""];
  draft.responses[dropdowns[39].id] = dropdowns[39].answers.map(() => "incorrect");
  const report = buildInsights([first, retake], draft);
  const type = section(report, "reading", "dropdown");
  assert.equal(type.total, 104);
  assert.equal(type.completed, 50);
  assert.equal(type.remaining, 54);
  assert.equal(type.measured, 50);
  assert.equal(type.possible - type.earned, dropdowns[39].answers.length);
  assert.deepEqual(type.assessed, ["reading", "writing"]);
  assert.deepEqual(report.completedIds, new Set(dropdowns.slice(0, 50).map((q) => q.id)));
  assert.deepEqual(report.wrongIds, new Set([dropdowns[39].id]));
  assert.equal(report.correctIds.size, 49);
  assert.ok(!report.correctIds.has(dropdowns[39].id));
  assert.deepEqual(report.bySkill.reading, { total: 299, completed: 50, remaining: 249 });
  assert.equal(report.bySkill.writing.completed, 0);
  assert.equal(report.remaining, bank.length - 50);
  assert.equal(buildInsights([first, retake]).completed, 40);
});

test("the latest completed response determines practice points without changing past verdicts", () => {
  const original = attempt([right(dropdowns[0])]);
  const retry = attempt([assess(dropdowns[0].id, ["true", "minor", "kinds", "ignore"])], 2);
  const skipped = attempt([assess(dropdowns[0].id, []), assess("no-longer-in-bank", ["word"])], 3);
  const history = [original, skipped, retry];
  const report = buildInsights(history);
  const type = section(report, "reading", "dropdown");
  assert.equal(report.completed, 1);
  assert.deepEqual(report.wrongIds, new Set([dropdowns[0].id]));
  assert.equal(report.correctIds.size, 0);
  assert.equal(type.percent, 75);
  assert.equal(type.earned, 3);
  assert.equal(type.possible, 4);
  assert.deepEqual(
    history.map((a) => a.items[0].correct),
    [true, false, false],
  );
  assert.deepEqual(report.weakest, []);
});

test("only unresolved mistakes remain after correcting, skipping or repeating a question", () => {
  const [first, second, third] = bySkill("listening").filter((q) => q.kind === "dictation");
  const extraWord = assess(first.id, [first.answers[0] + " extra"]);
  const original = attempt([extraWord, assess(second.id, ["wrong"]), assess(third.id, ["wrong"])]);
  const retry = attempt([right(second), assess(third.id, ["wrong again"])], 2);
  const skip = attempt([assess(first.id, []), assess(second.id, ["  "])], 3);
  const report = buildInsights([skip, original, retry]);
  assert.deepEqual(report.correctIds, new Set([second.id]));
  assert.deepEqual(report.wrongIds, new Set([first.id, third.id]));
  assert.equal(report.completed, 3);
  const corrected = buildInsights([original, retry, skip, attempt([right(first), right(third)], 4)]);
  assert.equal(corrected.wrongIds.size, 0);
  assert.deepEqual(corrected.correctIds, new Set([first.id, second.id, third.id]));
  assert.ok(original.items.every((item) => item.correct === false));
});

test("practice points reward correct adjacent pairs and aligned words, and apply per-item penalties", () => {
  const order = index.get("pdf-r03-001")!;
  const [a, b, c, d] = order.answers;
  const items = [
    assess(order.id, [c, d, a, b]),
    assess("wfd-1", ["There was a lot of trafic this morning."]),
    assess("fib-1", ["estate", "sculpture", "wrong", "wrong"]),
    assess("pdf-r02-001", ["activities", "intriguing", "audiences", "wrong"]),
    assess("hiw-1", ["16", "40", "65", "0"]),
    assess("pdf-r04-001", [...index.get("pdf-r04-001")!.answers, "wrong"]),
    assess("pdf-r04-002", ["wrong", "another wrong answer"]),
    right(index.get("smw-1")!),
  ];
  const report = buildInsights([attempt(items)]);
  assert.equal(section(report, "reading", "order").earned, 2);
  assert.equal(section(report, "reading", "order").possible, 3);
  assert.equal(section(report, "listening", "dictation").earned, 7);
  assert.equal(section(report, "listening", "dictation").possible, 8);
  assert.equal(section(report, "listening", "blanks").percent, 50);
  assert.equal(section(report, "reading", "blanks").percent, 75);
  assert.equal(section(report, "listening", "highlight").earned, 2);
  assert.deepEqual(section(report, "listening", "highlight").assessed, ["listening", "reading"]);
  assert.equal(section(report, "reading", "multiple").earned, 1);
  assert.equal(section(report, "listening", "missing").percent, 100);
  assert.deepEqual(report.weakest, []);
});

test("recommendations need five distinct graded answers per type, allow ties and exclude perfect scores", () => {
  const samples = (skill: Skill) =>
    bySkill(skill)
      .filter((q) => q.kind === "single")
      .slice(0, 5);
  const reading = samples("reading");
  const listening = samples("listening");
  const mistakes = (q: Question) => assess(q.id, ["wrong"]);
  const few = reading.slice(0, 4).map(mistakes);
  assert.equal(MIN_MEASURED, 5);
  assert.deepEqual(buildInsights([attempt(few), attempt(few, 2)]).weakest, []);
  const both = attempt([...reading, ...listening].map(mistakes));
  const tied = buildInsights([both]);
  assert.deepEqual(
    tied.weakest.map((t) => t.skill),
    ["listening", "reading"],
  );
  const improved = buildInsights([both, attempt([right(reading[0])], 2)]);
  assert.equal(section(improved, "reading", "single").percent, 20);
  assert.deepEqual(
    improved.weakest.map((t) => t.skill),
    ["listening"],
  );
  const corrected = buildInsights([both, attempt([...reading, ...listening].map(right), 3)]);
  assert.deepEqual(corrected.weakest, []);
});

test("completed self-review work counts as progress without affecting recommendations", () => {
  const suggested = dropdowns.find((q) => q.suggested)!;
  const review = buildInsights([
    attempt([
      right(suggested),
      assess("sst-1", ["A summary"]),
      assess("repeat-1", ["Practised aloud"]),
      assess("pdf-email-001", ["  "]),
      assess("wfd-1", [" "]),
    ]),
  ]);
  assert.equal(review.completed, 3);
  assert.equal(review.correctIds.size, 0);
  assert.equal(review.wrongIds.size, 0);
  assert.equal(section(review, "reading", "dropdown").measured, 0);
  assert.ok(review.sections.every((s) => s.percent === null));
  assert.deepEqual(review.weakest, []);
});

test("old summaries stay reviewable while repeated Academy questions count separately", () => {
  const archived = index.get("summary-3")!;
  assert.equal(archived.title, "School achievement");
  const report = buildInsights([
    attempt([right(archived), right(index.get("swt-5")!), right(index.get("swt-7")!)]),
  ]);
  assert.deepEqual(report.completedIds, new Set(["swt-5", "swt-7"]));
  assert.equal(report.completed, 2);
  assert.equal(report.remaining, bank.length - 2);
  assert.deepEqual(report.bySkill.writing, { total: 51, completed: 2, remaining: 49 });
  assert.equal(section(report, "writing", "summary").remaining, 35);
});

test("all 19 sections have guidance and every completed bank item counts once", () => {
  const report = buildInsights([attempt(bank.map(right))]);
  assert.equal(report.sections.length, 19);
  assert.equal(report.total, bank.length);
  assert.equal(report.remaining, 0);
  assert.equal(report.correctIds.size, 508);
  assert.equal(report.wrongIds.size, 0);
  assert.ok(report.sections.every((s) => s.tip && s.rule && s.assessed.includes(s.skill)));
  assert.equal(
    report.sections.reduce((n, s) => n + s.measured, 0),
    508,
  );
  assert.ok(report.sections.every((s) => s.percent === (s.measured ? 100 : null)));
  assert.deepEqual(report.weakest, []);
});
