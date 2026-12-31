import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bank,
  bySkill,
  completed,
  emailLength,
  fromMaterial,
  grade,
  index,
  shuffle,
  graded,
  wordCount,
} from "../src/lib/practice";

const reading = fromMaterial(bySkill("reading"), "pdf");
const emails = fromMaterial(bySkill("writing"), "pdf");

test("every active question resolves to its own entry, without an ID collision", () => {
  for (const q of bank) assert.equal(index.get(q.id), q, q.id);
});

test("Reading contains only PDF questions and each numbered PDF entry appears once", () => {
  assert.deepEqual(bySkill("reading"), reading);
  assert.equal(reading.length, 299);
  assert.equal(emails.length, 14);
  for (const [section, count] of Object.entries({
    "01": 104,
    "02": 101,
    "03": 53,
    "04": 20,
    "05": 21,
    email: 14,
  })) {
    const items = [...reading, ...emails].filter((q) => q.section === section);
    assert.deepEqual(
      items.map((q) => q.number),
      Array.from({ length: count }, (_, i) => i + 1),
    );
    assert.ok(items.every((q) => q.title && q.source && q.answers.every((a) => a.trim())));
  }
});

test("Writing keeps the PDF emails and all 37 numbered Academy SWT entries in source order", () => {
  const writing = bySkill("writing");
  const emailIds = writing.filter((q) => q.kind === "email").map((q) => q.id);
  assert.deepEqual(
    emailIds,
    emails.map((q) => q.id),
  );
  const summaries = fromMaterial(writing, "extra");
  assert.equal(summaries.length, 37);
  for (const [i, q] of summaries.entries()) {
    assert.equal(q.kind, "summary");
    assert.equal(q.number, i + 1);
    assert.equal(q.id, `swt-${i + 1}`);
    assert.equal(q.source, `Australian Academy · SWT ${i + 1}`);
    assert.ok(q.passage && q.explanation && q.answers.length === 1, q.id);
  }
  assert.match(summaries[0].passage!, /^Barr Green University/);
  assert.match(summaries[36].passage!, /^In its periodic quest for culinary identity/);
  assert.equal(new Set(summaries.map((q) => q.passage)).size, 33);
  for (const [first, repeat] of [[5, 7], [5, 26], [6, 8], [10, 35]]) {
    assert.equal(summaries[first - 1].passage, summaries[repeat - 1].passage);
  }
});

test("reading controls match the supplied choices and support the full answer keys", () => {
  for (const q of reading) {
    assert.ok(completed(q, q.answers), q.id);
    assert.ok(!completed(q, []), q.id);
    assert.equal(grade(q, q.answers), q.suggested ? null : true, q.id);
    assert.equal(grade(q, []), q.suggested ? null : false, q.id);
    if (q.kind === "dropdown" || q.kind === "blanks") {
      assert.equal(q.passage?.split("___").length, q.answers.length + 1, q.id);
      assert.ok(!completed(q, q.answers.slice(1)), q.id);
      if (q.suggested) continue;
      if (q.kind === "dropdown") assert.equal(q.choices?.length, q.answers.length, q.id);
      q.answers.forEach((answer, i) => {
        const words = q.kind === "dropdown" ? q.choices?.[i] : q.options;
        assert.ok(words && words.includes(answer), q.id);
        assert.equal(new Set(words).size, words.length, q.id);
      });
    } else {
      assert.ok(
        q.answers.every((answer) => q.options?.includes(answer)),
        q.id,
      );
      if (q.kind === "order") assert.deepEqual(new Set(q.options), new Set(q.answers), q.id);
      if (q.kind === "single") assert.equal(q.answers.length, 1, q.id);
      if (q.kind === "multiple") assert.equal(grade(q, [...q.answers].reverse()), true, q.id);
      else if (q.kind === "order") assert.equal(grade(q, [...q.answers].reverse()), false, q.id);
    }
  }
  assert.deepEqual(reading[0].answers, ["true", "minor", "kinds", "share"]);
  assert.equal(grade(reading[0], ["true", "minor", "kinds", "ignore"]), false);
  assert.equal(grade(index.get("pdf-r04-010")!, [""]), false);
  assert.equal(index.get("pdf-r04-010")!.answers.length, 1);
});

test("shuffling preserves every numbered question, including repeated passages", () => {
  const dropdowns = reading.filter((q) => q.kind === "dropdown");
  const sample = shuffle(dropdowns);
  assert.equal(new Set(sample.map((q) => q.id)).size, 104);
  assert.equal(new Set(sample.map((q) => q.passage)).size, 103);
  assert.equal(reading.filter((q) => q.suggested).length, 12);
  assert.ok(
    bySkill("mixed")
      .filter(graded)
      .every((q) => !q.suggested && q.skill !== "writing"),
  );
});

test("email tasks preserve the source word limits, prompts and model responses", () => {
  assert.equal(new Set(emails.map((q) => q.category)).size, 5);
  for (const q of emails) {
    assert.equal(q.kind, "email");
    assert.ok(q.prompt && q.category);
    assert.equal(q.points?.length, 3);
    assert.equal(q.answers.length, 1);
    assert.equal(grade(q, q.answers), null);
    const words = wordCount(q.answers[0]);
    assert.ok(words >= (q.minWords ?? 1) && words <= (q.maxWords ?? Infinity), q.id);
    assert.equal(
      emailLength(q),
      q.number === 4 ? "Write at least 100 words." : q.number! > 10 ? "" : "Write 80–120 words.",
    );
  }
});
