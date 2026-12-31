import assert from "node:assert/strict";
import { test } from "node:test";
import {
  startWritingTimer,
  writingDeadline,
  writingLimit,
  writingSecondsLeft,
} from "../src/lib/writing-timer";
import { bank, type Session } from "../src/lib/practice";

const start = Date.UTC(2026, 1, 1);
const draft: Session = {
  id: "writing-test",
  title: "Saved questions",
  skill: "mixed",
  ids: ["pdf-email-001", "summary-3", "sst-1", "sst-2"],
  position: 0,
  seconds: 0,
  checked: [],
  responses: {},
};

test("only emails and written or spoken summaries start a clock on first view", () => {
  const ids = bank.map((q) => q.id);
  const limits = new Map([
    ["email", 540],
    ["summary", 600],
    ["spokenSummary", 480],
  ]);
  for (const [position, q] of bank.entries()) {
    const current = { ...draft, ids, position };
    const opened = startWritingTimer(current, start);
    const seconds = limits.get(q.kind) ?? 0;
    assert.equal(writingLimit(q), seconds, q.id);
    if (!seconds) {
      assert.equal(opened, current);
      assert.equal(writingDeadline(opened), undefined);
      continue;
    }
    const key = q.kind === "email" ? "emailDeadlines" : "summaryDeadlines";
    assert.deepEqual(opened[key], { [q.id]: start + seconds * 1000 });
    assert.equal(writingDeadline(opened), start + seconds * 1000);
    const checked = { ...current, checked: [q.id] };
    assert.equal(startWritingTimer(checked, start), checked);
    assert.equal(writingDeadline({ ...opened, checked: [q.id] }), undefined);
  }
});

test("SST expires eight minutes after opening, including listening and time away, even after reload", () => {
  const previous = { ...draft, emailDeadlines: { "pdf-email-001": start + 540_000 } };
  assert.equal(startWritingTimer(previous, start + 60_000), previous);
  const written = startWritingTimer({ ...previous, position: 1 }, start + 70_000);
  const openedAt = start + 100_000;
  const spoken = startWritingTimer({ ...written, position: 2 }, openedAt);
  assert.equal(writingSecondsLeft(writingDeadline(spoken)!, openedAt + 30_000), 450);
  const next = startWritingTimer({ ...spoken, position: 3 }, start + 140_000);
  const saved: Session = JSON.parse(JSON.stringify(next));
  const expiresAt = openedAt + 480_000;
  const back = startWritingTimer({ ...saved, position: 2 }, expiresAt - 1);
  assert.equal(writingDeadline(back), expiresAt);
  assert.equal(writingSecondsLeft(writingDeadline(back)!, expiresAt - 1), 1);
  for (const [position, remaining] of [0, 90, 0, 40].entries()) {
    const current = { ...saved, position };
    assert.equal(startWritingTimer(current, expiresAt), current);
    assert.equal(writingSecondsLeft(writingDeadline(current)!, expiresAt), remaining);
  }
});

test("the countdown shows the final second until the exact deadline, then stays at zero", () => {
  assert.equal(writingSecondsLeft(start, start - 1), 1);
  assert.equal(writingSecondsLeft(start, start), 0);
  assert.equal(writingSecondsLeft(start, start + 30_000), 0);
  assert.equal(writingSecondsLeft(start, start - 650_000, 480), 480);
  assert.equal(writingSecondsLeft(start, start - 650_000, 540), 540);
  assert.equal(writingSecondsLeft(start, start - 650_000), 600);
});
