import { expect, test, type Page } from "@playwright/test";

async function practiceType(page: Page, kind: string) {
  const type = page.getByRole("button", { name: kind, exact: true });
  await page.locator(".type-row").filter({ has: type }).getByRole("button", { name: "Practice" }).click();
  await expect(page.getByRole("button", { name: "Next", exact: true })).toBeVisible();
}

async function chooseOption(page: Page, name: string, option: string) {
  await page.getByRole("combobox", { name, exact: true }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

async function fillDropdowns(page: Page, words: string[]) {
  for (const [i, word] of words.entries()) await chooseOption(page, "Blank " + (i + 1), word);
}

async function openFirstSavedQuestion(page: Page, skill: string, kind: string) {
  await page.goto("/#" + skill);
  await practiceType(page, kind);

  // Start the full set, then practise its first question individually through Saved.
  if (kind === "Read aloud") await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Bookmark question" }).click();
  await page.getByRole("link", { name: "Save and exit" }).click();
  await page.locator("nav").getByText("Saved").click();
  await page.locator(".saved-row .row-title").filter({ hasText: kind }).click();
  await page.getByRole("button", { name: "Start new test" }).click();
  await expect(page.locator(".question-jump")).toHaveText(/1 of 1$/);
}

test.beforeEach(async ({ page }) => {
  const signIn = await page.request.post("/api/auth/sign-in/email", {
    data: { email: "learner@example.test", password: "practice-only" },
  });
  await expect(signIn).toBeOK();
  // Never save test data to a linked database.
  await page.route("**/api/progress", (route) => route.fulfill({ json: { mode: "local" } }));
  page.on("pageerror", (error) => {
    throw error;
  });
});

test("Listening starts audio two seconds after Next and respects manual playback", async ({ page }) => {
  await page.clock.install();
  await page.goto("/#listening");
  await practiceType(page, "Write from dictation");
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 3000)));
  const audio = page.locator("audio");
  const next = page.getByRole("button", { name: "Next", exact: true });
  await expect(audio).toHaveJSProperty("paused", true);

  await next.click();
  await page.clock.fastForward(1000);
  await next.click();
  await page.clock.fastForward(1999);
  await expect(audio).toHaveJSProperty("paused", true);
  await page.clock.fastForward(1);
  await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.currentTime)).toBeGreaterThan(0);

  await next.click();
  await page.getByRole("button", { name: "Play audio", exact: true }).click();
  await page.getByRole("button", { name: "Pause audio" }).click();
  await page.clock.fastForward(2000);
  await expect(audio).toHaveJSProperty("paused", true);

  await next.click();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.clock.fastForward(2000);
  await expect(audio).toHaveJSProperty("paused", true);
});

test("dictation playback, resume, corrections, retry and history", async ({ page }) => {
  await openFirstSavedQuestion(page, "listening", "Write from dictation");
  await page.getByRole("button", { name: "Play audio", exact: true }).click();
  await expect
    .poll(() => page.locator("audio").evaluate((a) => (a as HTMLAudioElement).currentTime))
    .toBeGreaterThan(0);
  await page.getByRole("button", { name: "Pause audio" }).click();
  await chooseOption(page, "Playback speed", "1.25×");
  await expect(page.locator("audio")).toHaveJSProperty("playbackRate", 1.25);
  const input = page.getByLabel("Your answer");
  await input.fill("There was no traffic this morning.");
  await page.getByRole("link", { name: "Save and exit" }).click();
  await page.getByText("Resume test").click();
  await page.reload();
  await expect(input).toHaveValue("There was no traffic this morning.");
  await page.getByText("Check answer").click();
  await expect(page.locator(".feedback del")).toHaveText("no");
  await expect(page.locator(".feedback ins")).toHaveText(["a", "lot", "of"]);
  await page.getByText("Finish test").click();
  await expect(page.locator("h1")).toContainText("0 of 1 correct");
  await expect(page.locator(".feedback .answer")).toHaveText("There was a lot of traffic this morning.");
  await page.getByRole("button", { name: "Retry mistakes (1)" }).click();
  await input.fill("there was a lot of traffic this morning");
  await page.getByText("Finish test").click();
  await expect(page.locator("h1")).toContainText("1 of 1 correct");
  await page.reload();
  await expect(page.locator("h1")).toContainText("1 of 1 correct");
  await page.locator("nav").getByText("History").click();
  await expect(page.locator(".history-row")).toHaveCount(2);
  await expect(page.getByText("Retry mistakes (1)")).toHaveCount(0);
  await page.locator(".history-row").last().click();
  await page.getByRole("button", { name: "Retake test" }).click();
  await expect(input).toHaveValue("");
  await page.getByRole("link", { name: "Save and exit" }).click();
  await page.locator("nav").getByText("Saved").click();
  await expect(page.locator(".saved-row")).toHaveCount(1);
  await page.getByRole("button", { name: "Remove bookmark" }).click();
  await expect(page.locator(".saved-row")).toHaveCount(0);
});

test("full test tracks answers across jumps, reloads and paginated review", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Start full test").click();
  const grid = page.locator(".question-grid");
  const counts = page.locator(".test-counts");
  const input = page.getByLabel("Your answer");
  await expect(page.locator(".question-jump")).toContainText("1 of 530");
  await expect(grid.locator("button")).toHaveCount(530);
  await expect(counts.locator(".tally-remaining b")).toHaveText("530");
  await input.fill("There was a lot of traffic this morning.");
  await page.getByText("Next", { exact: true }).click();
  await expect(counts.locator(".tally-correct b")).toHaveText("1");
  await input.fill("An incorrect sentence.");
  await expect(counts.locator(".tally-incorrect b")).toHaveText("0");
  await page.getByText("Check answer").click();
  await expect(counts.locator(".tally-incorrect b")).toHaveText("1");
  await page.getByText("Next", { exact: true }).click();
  await grid.getByText("232", { exact: true }).click();
  await expect(page.locator("article .overline")).toHaveText("Reading");
  await expect(counts.locator(".tally-remaining b")).toHaveText("528");
  await grid.getByText("231", { exact: true }).click();
  await input.fill("Review the timetable and find your classroom.");
  await page.getByText("Next", { exact: true }).click();
  await page.getByRole("link", { name: "Save and exit" }).click();
  await page.getByText("Resume test").click();
  await expect(page.locator(".question-jump")).toContainText("232 of 530");
  await page.reload();
  await expect(grid.getByText("232", { exact: true })).toHaveAttribute("aria-current", "step");
  await expect(grid.locator("[aria-current=step]")).toBeInViewport();
  await expect(grid.getByText("1", { exact: true })).toHaveAccessibleName(/Question 1, correct/i);
  await expect(grid.getByText("2", { exact: true })).toHaveAccessibleName(/Question 2, incorrect/i);
  await expect(counts.locator(".tally-self b")).toHaveText("1");
  await expect(counts.locator(".tally-remaining b")).toHaveText("527");
  await page.getByText("Finish early").click();
  await page.getByText("Submit test").click();
  await expect(page.locator("h1")).toContainText("1 of 508 correct");
  await expect(page.getByRole("button", { name: "Retry mistakes (1)" })).toBeVisible();
  await expect(page.locator(".review-item")).toHaveCount(10);
  const reviewPage = page.getByRole("combobox", { name: "Review page" });
  await reviewPage.scrollIntoViewIfNeeded();
  await reviewPage.press("Enter");
  await expect(page.getByRole("option", { name: "Page 1 of 53", exact: true })).toBeFocused();
  await page.keyboard.press("End");
  await expect(page.getByRole("option", { name: "Page 53 of 53" })).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.locator(".review-item .overline").last()).toContainText("530 · Reading");
  await page.getByRole("button", { name: "Incorrect (507)" }).click();
  await expect(page.locator(".review-item .overline").first()).toContainText("2 · Listening");
  await expect(reviewPage).toHaveText("Page 1 of 51");
  await chooseOption(page, "Review page", "Page 51 of 51");
  await expect(page.locator(".review-item")).toHaveCount(7);
  await page.getByRole("button", { name: "Retake test" }).click();
  await expect(counts.locator(".tally-remaining b")).toHaveText("530");
  await expect(input).toHaveValue("");
});

test("home keeps all four skills without practice sets and opens every dictation", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Start full test" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Practice by skill" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Custom test" })).toHaveCount(0);
  await expect(page.locator(".skill-card h3")).toHaveText(["Listening", "Reading", "Speaking", "Writing"]);
  await expect(page.getByRole("heading", { name: "Practice sets" })).toHaveCount(0);
  await page.getByRole("link", { name: /Listening/ }).click();
  await page.getByRole("button", { name: "Write from dictation", exact: true }).click();
  await expect(page.locator(".question-jump")).toContainText("1 of 48");
  await expect(page.locator(".question-grid button")).toHaveCount(48);
});

test("each skill offers Practice on every question type without test setup or browsing", async ({ page }) => {
  for (const skill of ["Listening", "Reading", "Speaking", "Writing"]) {
    await page.goto("/#" + skill.toLowerCase());
    await expect(page.getByRole("heading", { name: skill, exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Create test" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Browse" })).toHaveCount(0);
    await expect(page.getByLabel("Filter questions")).toHaveCount(0);
    await expect(page.getByLabel("Number of questions")).toHaveCount(0);
    const rows = page.locator(".type-row");
    await expect(rows.first()).toBeVisible();
    for (const row of await rows.all()) {
      await expect(row.locator("button.row-title")).toBeVisible();
      const practice = row.getByRole("button", { name: "Practice", exact: true });
      await expect(practice).toBeVisible();
      await expect(practice).toBeEnabled();
    }
  }
});

test("Reading opens all 104 dropdown questions with keyboard navigation", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: /Reading/ }).click();
  await expect(page.locator(".skill-intro")).toContainText("299 questions · 5 question types");
  await practiceType(page, "Reading & writing · Fill in the blanks");
  await expect(page.locator(".question-jump")).toContainText("1 of 104");
  await page.locator(".question-grid button").first().press("End");
  await page.keyboard.press("Enter");
  await expect(page.locator(".question-jump")).toContainText("104 of 104");
});

test("retry only this type’s latest wrong answers and keep the original results", async ({ page }) => {
  await page.goto("/#listening");
  const row = page.locator(".type-row").filter({ hasText: "Write from dictation" });
  const retry = row.getByRole("button", { name: /Retry mistakes/ });
  await expect(row).toContainText("0 right");
  await expect(row).toContainText("0 wrong");
  await expect(retry).toHaveCount(0);
  await practiceType(page, "Write from dictation");
  const answer = page.getByLabel("Your answer");
  await answer.fill("An incorrect response");
  await page.getByText("Next", { exact: true }).click();
  await answer.fill("Before the refrigerator was invented, people used underground ice houses.");
  await page.getByText("Finish early").click();
  await page.getByText("Submit test").click();
  await expect(page.locator("h1")).toContainText("1 of 48 correct");
  await openFirstSavedQuestion(page, "reading", "Reading & writing · Fill in the blanks");
  await fillDropdowns(page, ["true", "minor", "kinds", "ignore"]);
  await page.getByText("Finish test").click();
  await page.locator("nav").getByText("History").click();
  await expect(page.getByRole("button", { name: "Retry mistakes (2)" })).toBeVisible();
  await page.locator(".study-skills a.listening").click();
  await page.reload();
  await expect(row).toContainText("2 completed · 46 remaining");
  await expect(row).toContainText("1 right");
  await expect(row).toContainText("1 wrong");
  await retry.press("Enter");
  await expect(page.locator(".question-jump")).toContainText("1 of 1");
  await expect(answer).toHaveValue("");
  await answer.fill("There was a lot of traffic this morning.");
  await page.getByText("Finish test").click();
  await expect(page.locator("h1")).toContainText("1 of 1 correct");
  await page.locator("nav").getByText("History").click();
  await expect(page.locator(".history-row").last()).toContainText("1/48 correct");
  await expect(page.getByRole("button", { name: "Retry mistakes (1)" })).toBeVisible();
  await page.locator(".study-skills a.listening").click();
  await expect(row).toContainText("2 right");
  await expect(row).toContainText("0 wrong");
  await expect(row).toContainText("2 completed · 46 remaining");
  await expect(retry).toHaveCount(0);
  await page.goto("/#reading");
  const dropdowns = page.locator(".type-row").first();
  await expect(dropdowns).toContainText("1 wrong");
  await expect(dropdowns).toContainText("75% of points");
});

test("a retry starts fresh even when the only mistake is the current checked draft", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await openFirstSavedQuestion(page, "listening", "Write from dictation");
  await page.getByLabel("Your answer").fill("Wrong answer");
  await page.getByRole("button", { name: "Check answer" }).click();
  await page.getByRole("link", { name: "Save and exit" }).click();
  await page.locator(".skill-card.listening").click();
  const first = page.locator(".type-row").first();
  await expect(first).toContainText("1 wrong");
  await expect(page.locator("body").evaluate((el) => el.scrollWidth)).resolves.toBe(320);
  await first.getByRole("button", { name: /Retry mistakes/ }).click();
  await page.getByRole("button", { name: "Start new test" }).click();
  await expect(page.locator(".question-jump")).toContainText("1 of 1");
  await expect(page.getByLabel("Your answer")).toBeEditable();
  await expect(page.getByLabel("Your answer")).toHaveValue("");
  await page.getByLabel("Your answer").fill("There was a lot of traffic this morning.");
  await page.getByRole("link", { name: "Save and exit" }).click();
  await page.locator(".skill-card.listening").click();
  await expect(first).toContainText("1 right");
  await expect(first.getByRole("button", { name: /Retry mistakes/ })).toHaveCount(0);
});

const dictationAnswers = ["First response", "Second response", "Third response"];

async function answerThreeDictations(page: Page) {
  await page.goto("/#listening");
  await practiceType(page, "Write from dictation");
  for (const [i, answer] of dictationAnswers.entries()) {
    if (i) await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.getByLabel("Your answer").fill(answer);
  }
}

test("reopening a question type offers to continue the draft or start a new set", async ({ page }) => {
  await answerThreeDictations(page);
  const exit = page.getByRole("link", { name: "Save and exit" });
  const listening = page.locator(".skill-card.listening");
  const row = page.locator(".type-row").filter({ hasText: "Write from dictation" });
  const practice = row.getByRole("button", { name: "Practice", exact: true });
  await exit.click();
  await page.reload();
  await listening.click();
  await expect(row).toContainText("3 completed · 45 remaining");
  await practice.click();
  await expect(page.getByRole("dialog")).toContainText("3 of 48 questions");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();

  await row.getByRole("button", { name: "Write from dictation", exact: true }).click();
  await page.getByRole("button", { name: "Continue at question 4" }).press("Enter");
  await expect(page.locator(".question-jump")).toContainText("Question 4 of 48");
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByLabel("Your answer")).toHaveValue(dictationAnswers[2]);
  await exit.click();
  await listening.click();
  await practice.click();
  await page.getByRole("button", { name: "Start new set" }).click();
  await expect(page.locator(".question-jump")).toContainText("Question 1 of 48");
  await expect(page.getByLabel("Your answer")).toHaveValue("");
  await expect(page.locator(".tally-remaining b")).toHaveText("48");
  await exit.click();
  await page.locator("nav").getByText("History").click();
  await expect(page.locator(".history-row")).toContainText("3 questions");
  await page.locator(".history-row").click();
  await expect(page.locator(".review-item")).toContainText(dictationAnswers);
});

test("a submitted question type also offers a new set or the first unanswered question", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await answerThreeDictations(page);
  await page.getByText("Finish early").click();
  await page.getByText("Submit test").click();
  await expect(page.locator("h1")).toContainText("0 of 48 correct");
  await page.goto("/#listening");
  await page.getByRole("button", { name: "Write from dictation", exact: true }).click();
  await expect(page.getByRole("button", { name: "Start new set" })).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "Continue at question 4" }).click();
  await expect(page.locator(".question-jump")).toContainText("Question 4 of 48");
});

test("study progress survives exit, skipped questions and switching sections", async ({ page }) => {
  await page.goto("/#listening");
  await practiceType(page, "Write from dictation");
  for (let i = 0; i < 5; i++) {
    await page.getByLabel("Your answer").fill("This practice response is incomplete.");
    await page.getByRole("button", { name: "Next", exact: true }).click();
  }
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("link", { name: "Save and exit" }).click();
  await page.locator("nav").getByText("History").click();
  await page.reload();
  await expect(page.locator(".study-focus")).toContainText("Write from dictation");
  await expect(page.locator(".study-skills a.listening")).toContainText("5 completed · 226 remaining");
  await page.locator(".study-skills a.reading").click();
  await page.getByRole("button", { name: "Reading & writing · Fill in the blanks", exact: true }).click();
  await page.getByRole("button", { name: "Start new test" }).click();
  await page.getByRole("link", { name: "Save and exit" }).click();
  await page.locator(".skill-card.listening").click();
  const first = page.locator(".type-row").first();
  await expect(first).toContainText("5 completed · 43 remaining");
  await expect(first).toContainText("Recommended for review");
  await first.getByRole("button", { name: "Practice", exact: true }).click();
  await page.getByRole("button", { name: "Continue at question 6" }).click();
  await expect(page.locator(".question-jump")).toContainText("6 of 48");
});

test("checked dropdown answers show the exact mistake in the passage and survive reload", async ({
  page,
}) => {
  await page.goto("/#reading");
  await practiceType(page, "Reading & writing · Fill in the blanks");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.locator(".question-jump")).toContainText("2 of 104");
  await fillDropdowns(page, ["surprisingly", "need to be", "have", "always"]);
  const results = page.locator(".blanks .blank-result");
  await expect(results).toHaveCount(0);
  await page.getByRole("button", { name: "Check answer" }).click();
  await expect(results).toHaveCount(4);
  await expect(page.locator('.blanks .blank-result[data-state="correct"]')).toHaveCount(3);
  const fourth = results.nth(3);
  await expect(fourth).toHaveAttribute("data-state", "incorrect");
  await expect(fourth.locator("del")).toHaveText("always");
  await expect(fourth.locator("ins")).toHaveText("initially");
  await page.reload();
  await expect(fourth.locator("ins")).toHaveText("initially");
  await page.locator(".question-grid").getByText("102", { exact: true }).click();
  await page.getByRole("button", { name: "Show suggestions" }).click();
  await expect(page.locator(".feedback")).toContainText("Suggested answers");
  await expect(results).toHaveCount(0);
});

test("typed blanks distinguish case-insensitive matches, errors and unanswered words", async ({ page }) => {
  await page.goto("/#listening");
  await practiceType(page, "Fill in the blanks");
  await page.getByLabel("Blank 1").fill("ESTATE");
  await page.getByLabel("Blank 2").fill("sculptur");
  await page.getByLabel("Blank 4").fill("application");
  await page.getByRole("button", { name: "Check answer" }).click();
  const results = page.locator(".blanks .blank-result");
  await expect(results.first()).toHaveAttribute("data-state", "correct");
  await expect(results.nth(1).locator("del")).toHaveText("sculptur");
  await expect(results.nth(1).locator("ins")).toHaveText("sculpture");
  await expect(results.nth(2)).toHaveAttribute("data-state", "empty");
  await expect(results.nth(2).locator("ins")).toHaveText("incorporating");
  await expect(results.nth(3)).toHaveAttribute("data-state", "correct");
});

test("reading dropdowns grade individual blanks on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await openFirstSavedQuestion(page, "reading", "Reading & writing · Fill in the blanks");
  const first = page.getByRole("combobox", { name: "Blank 1" });
  await first.press("Enter");
  await expect(page.getByRole("listbox")).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Escape");
  await expect(first).toBeFocused();
  await expect(first).toHaveText("(1)");
  await fillDropdowns(page, ["true", "minor", "kinds", "ignore"]);
  await expect(page.locator("body").evaluate((b) => b.scrollWidth)).resolves.toBe(360);
  await page.getByRole("button", { name: "Check answer" }).click();
  await expect(first).toHaveCount(0);
  await expect(page.locator(".blanks .blank-result ins").last()).toHaveText("share");
  await expect(page.locator("body").evaluate((b) => b.scrollWidth)).resolves.toBe(360);
  await page.getByText("Finish test").click();
  await expect(page.locator(".feedback del")).toHaveText("ignore");
  await expect(page.locator(".feedback ins").last()).toHaveText("share");
  await page.locator(".review-context summary").click();
  const mistake = page.locator('.review-context .blank-result[data-state="incorrect"]');
  await expect(mistake.locator("del")).toHaveText("ignore");
  await expect(mistake.locator("ins")).toHaveText("share");
  await page.getByRole("button", { name: "Retake test" }).click();
  await fillDropdowns(page, ["true", "minor", "kinds", "share"]);
  await page.getByText("Finish test").click();
  await expect(page.locator("h1")).toContainText("1 of 1 correct");
});

test("old Reading links and retakes open only available PDF questions", async ({ page }) => {
  await page.addInitScript(() => {
    const attempt = {
      id: "old-reading",
      skill: "reading",
      title: "Reading",
      completedAt: "2026-01-01T00:00:00Z",
      seconds: 12,
      items: [
        { questionId: "r-single-2", response: ["old"], correct: false },
        { questionId: "pdf-r05-001", response: ["answer"], correct: true },
      ],
    };
    localStorage.setItem(
      "pte-core.progress.v1.browser-test",
      JSON.stringify({ attempts: [attempt], bookmarks: [] }),
    );
  });
  await page.goto("/#reading/extra");
  await expect(page.locator(".skill-intro")).toContainText("299 questions · 5 question types");
  await page.goto("/#review/old-reading");
  await expect(page.locator("h1")).toContainText("1 of 2 correct");
  await expect(page.getByText(/1 question from this attempt is no longer available/)).toBeVisible();
  await expect(page.locator(".review-item")).toHaveCount(1);
  await page.getByRole("button", { name: "Retake test" }).click();
  await expect(page.locator(".question-jump")).toContainText("1 of 1");
  await expect(page.locator(".pdf-reference")).toContainText("Section 05 · Question 1");
});

test("Reading opens only the 20 PDF multiple-answer questions", async ({ page }) => {
  await page.goto("/#reading");
  await practiceType(page, "Multiple choice, multiple answers");
  await expect(page.locator(".question-grid button")).toHaveCount(20);
  await expect(page.locator(".options")).toContainText("Enforcing stricter labor laws.");
});

test("Reading uses the 21 PDF single-answer questions and tracks changes on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#reading");
  await practiceType(page, "Multiple choice, single answer");
  await expect(page.locator(".question-jump")).toContainText("1 of 21");
  const counts = page.locator(".test-counts");
  await page.locator(".options button").first().click();
  await expect(counts.locator(".tally-incorrect b")).toHaveText("1");
  await page.getByText("describe how people of different classes behaved when unhappy").click();
  await expect(counts.locator(".tally-incorrect b")).toHaveText("0");
  await expect(counts.locator(".tally-correct b")).toHaveText("1");
  await page.getByRole("button", { name: "Question list" }).click();
  await page.locator(".question-grid").getByText("21", { exact: true }).click();
  await expect(page.locator(".question-jump")).toContainText("21 of 21");
  await expect(counts.locator(".tally-remaining b")).toHaveText("20");
  await page.getByText("Finish test").click();
  await page.getByText("Submit test").click();
  await expect(page.locator("h1")).toContainText("1 of 21 correct");
  await expect(page.locator(".review-item .answer")).toHaveCount(10);
});

test("PDF emails have independent timers and keep AI feedback through resume and review", async ({
  page,
}) => {
  const trait = { score: 2, feedback: "Clear and accurate." };
  const result = {
    form: trait,
    assessment: {
      content: { score: 2, feedback: "Include details about the games." },
      conventions: trait,
      organization: trait,
      vocabulary: trait,
      grammar: trait,
      spelling: trait,
      coverage: ["met", "met", "missing"],
      nextStep: "Name an activity for the children.",
    },
  };
  let calls = 0;
  const answer = "Dear parents, please join us this weekend. ".repeat(9).trim();
  await page.route("**/api/email-check", async (route) => {
    expect(route.request().postDataJSON()).toEqual({ questionId: "pdf-email-001", answer });
    calls++;
    await route.fulfill(
      calls === 1 ? { status: 503, json: { error: "Try again shortly." } } : { json: result },
    );
  });
  await page.clock.install();
  await page.goto("/#writing");
  await practiceType(page, "Write an email");
  const timer = page.getByRole("timer");
  const input = page.getByLabel("Your answer");
  const check = page.getByRole("button", { name: "Check with AI" });
  await expect(page.locator(".question-grid button")).toHaveCount(14);
  await expect(check).toBeDisabled();
  await expect(timer).toContainText(/09:00|08:5\d/);
  await input.fill(answer);
  await page.clock.fastForward(70_000);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(timer).toContainText(/09:00|08:5\d/);
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(timer).toContainText("07:");
  await page.reload();
  await expect(timer).toContainText("07:");
  await page.clock.fastForward(471_000);
  await expect(timer).toContainText("00:00");
  await expect(input).toBeDisabled();
  await check.click();
  await expect(page.locator("article").getByRole("alert")).toContainText("Try again shortly.");
  await expect(input).toHaveValue(answer);
  await check.click();
  const report = page.locator("[data-email-report]");
  await expect(report).toContainText("14/15");
  await expect(report.locator("dt")).toHaveCount(7);
  await expect(report).toContainText("Name an activity");
  await expect(report).toContainText("Missing");
  await page.reload();
  await expect(report).toContainText("14/15");
  await page.getByText("Finish early").click();
  await page.getByText("Submit test").click();
  await expect(page.locator(".review-item").first()).toContainText("14/15");
  await page.reload();
  await expect(report).toContainText("14/15");
  expect(calls).toBe(2);
  await page.getByRole("button", { name: "Retake test" }).click();
  await expect(timer).toContainText(/09:00|08:5\d/);
  await expect(input).toBeEditable();
  await expect(input).toHaveValue("");
});

for (const task of [
  { skill: "writing", title: "Summarize written text", id: "swt-1", kind: "summary", count: 37, max: 8 },
  {
    skill: "listening",
    title: "Summarize spoken text",
    id: "sst-1",
    kind: "spokenSummary",
    count: 10,
    max: 10,
  },
]) {
  test(task.title + " times each response and saves the correct AI report", async ({ page }) => {
    const spoken = task.kind === "spokenSummary";
    const initialTime = spoken ? /08:00|07:5\d/ : /10:00|09:5\d/;
    const resumedTime = spoken ? "06:" : "08:";
    const answer = "This is a practice summary. ".repeat(5).trim();
    const trait = { score: 2, feedback: "Clear expression." };
    let calls = 0;
    await page.route("**/api/summary-check", async (route) => {
      calls++;
      expect(route.request().postDataJSON()).toEqual({ questionId: task.id, answer });
      await route.fulfill({
        json: {
          kind: task.kind,
          form: trait,
          assessment: {
            content: { score: 1, feedback: "Include the main contrast." },
            grammar: trait,
            vocabulary: trait,
            ...(spoken && { spelling: trait }),
            nextStep: "Use a more specific example.",
          },
        },
      });
    });
    await page.clock.install();
    await page.goto("/#" + task.skill);
    await expect(page.locator(".type-row").filter({ hasText: task.title })).toContainText(
      spoken ? "8 min each" : "10 min each",
    );
    await practiceType(page, task.title);
    await expect(page.locator(".question-grid button")).toHaveCount(task.count);
    if (!spoken) {
      await expect(page.locator(".passage.written")).toContainText("Barr Green University");
      await page.getByRole("button", { name: "Question 37, unanswered" }).click();
      await expect(page.locator(".pdf-reference")).toContainText("Australian Academy · SWT 37");
      await expect(page.locator(".passage.written")).toContainText("In its periodic quest for culinary identity");
      await page.getByRole("button", { name: "Question 1, unanswered" }).click();
    }
    const timer = page.getByRole("timer");
    const input = page.getByLabel("Your answer");
    const check = page.getByRole("button", { name: "Check with AI" });
    await expect(timer).toContainText(initialTime);
    await expect(check).toBeDisabled();
    if (spoken) await page.getByRole("button", { name: "Play audio", exact: true }).click();
    await input.fill(answer);
    await page.clock.fastForward(70_000);
    await page.getByRole("link", { name: "Save and exit" }).click();
    await page.goto("/#" + task.skill);
    await practiceType(page, task.title);
    await expect(input).toHaveValue(answer);
    await expect(timer).toContainText(resumedTime);
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(timer).toContainText(initialTime);
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page.reload();
    await expect(timer).toContainText(resumedTime);
    await page.clock.fastForward(spoken ? 411_000 : 531_000);
    await expect(timer).toContainText("00:00");
    await expect(input).toBeDisabled();
    expect(calls).toBe(0);
    await check.click();
    const report = page.locator("[data-summary-report]");
    await expect(report).toContainText(task.max - 1 + "/" + task.max);
    await expect(report.locator("dt")).toHaveCount(task.max / 2);
    await expect(report.getByText("Spelling", { exact: false })).toHaveCount(spoken ? 1 : 0);
    await expect(page.getByText("Compare with the sample summary")).toBeVisible();
    if (spoken) await expect(page.getByText("Audio transcript")).toBeVisible();
    await page.reload();
    await expect(report).toContainText("Use a more specific example.");
    await page.getByText("Finish early").click();
    await page.getByText("Submit test").click();
    await expect(page.locator("h1")).toContainText(task.max - 1 + "/" + task.max);
    await page.reload();
    await expect(report).toContainText("Use a more specific example.");
    expect(calls).toBe(1);
    await page.getByRole("button", { name: "Retake test" }).click();
    await expect(timer).toContainText(initialTime);
    await expect(input).toBeEditable();
    await expect(input).toHaveValue("");
  });
}

test("a phone shows the full spoken summary and keeps it editable after an AI error", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await page.route("**/api/summary-check", (route) =>
    route.fulfill({ status: 503, json: { error: "AI feedback is unavailable. Please retry." } }),
  );
  await page.goto("/#listening");
  await practiceType(page, "Summarize spoken text");
  const input = page.getByLabel("Your answer");
  const answer =
    "During phone interviews, candidates should sound confident and enthusiastic, listen carefully to each question and pause before answering clearly and calmly.";
  await input.fill(answer);
  expect(await input.evaluate((field) => field.scrollHeight <= field.clientHeight)).toBe(true);
  await page.getByRole("button", { name: "Check with AI" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Please retry.");
  await expect(input).toHaveValue(answer);
  await expect(input).toBeEditable();
  await expect(page.getByRole("timer")).toBeVisible();
  await expect(page.getByRole("button", { name: "Check with AI" })).toBeEnabled();
});

test("writing and speaking keep open-ended answers out of graded accuracy", async ({ page }) => {
  await useTestMicrophone(page);
  await openFirstSavedQuestion(page, "writing", "Write an email");
  await page.getByLabel("Your answer").fill("Dear parents, please join us on Saturday.");
  await page.getByText("Finish test").click();
  await expect(page.locator("h1")).toHaveText("Self-review");
  await expect(page.locator(".feedback")).toContainText("Dear parents, please join us");
  await openFirstSavedQuestion(page, "speaking", "Read aloud");
  await page.getByRole("checkbox").check();
  await page.getByText("Show sample").click();
  await page.getByText("Finish test").click();
  await expect(page.locator("h1")).toHaveText("Self-review");
  await expect(page.locator(".feedback")).toContainText("Sample response");
  await page.locator("nav").getByText("Saved").click();
  await page.getByRole("button", { name: "Test saved (2)" }).click();
  await expect(page.locator(".tally-self b")).toHaveText("0");
  await expect(page.locator(".tally-remaining b")).toHaveText("2");
  await expect(page.locator(".tally-incorrect")).toHaveCount(0);
});

test("Read aloud plays the passage only in the sample response and answer review", async ({ page }) => {
  await useTestMicrophone(page);
  await openFirstSavedQuestion(page, "speaking", "Read aloud");
  await expect(page.locator("audio")).toHaveCount(0);
  const passage = await page.locator(".passage").innerText();
  const buffer = Promise.withResolvers<void>();
  await page.route("**/audio/aloud-1.mp3", async (route) => {
    await buffer.promise;
    await route.continue();
  });
  await page.getByRole("button", { name: "Show sample" }).click();
  const audio = page.locator(".feedback audio");
  await expect(page.locator(".feedback .answer")).toHaveText(passage);
  await expect(audio).toHaveAttribute("src", "/audio/aloud-1.mp3");
  await expect(audio).toHaveJSProperty("paused", true);
  const play = page.getByRole("button", { name: "Play audio", exact: true });
  await play.press("Space");
  await page.getByRole("button", { name: "Pause audio" }).press("Space");
  buffer.resolve();
  await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.duration)).toBeGreaterThan(0);
  await expect(page.locator(".feedback").getByRole("alert")).toHaveCount(0);
  await play.click();
  await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.currentTime)).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Pause audio" }).click();
  await chooseOption(page, "Playback speed", "0.75×");
  await expect(audio).toHaveJSProperty("playbackRate", 0.75);

  await page.getByRole("button", { name: "Finish test" }).click();
  await expect(page.locator(".review-item .feedback audio")).toHaveAttribute("src", "/audio/aloud-1.mp3");
  await page.getByRole("button", { name: "Replay audio" }).click();
  await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.currentTime)).toBeGreaterThan(0);
});

test("Speaking shows prep and answer limits before starting each task", async ({ page }) => {
  await page.goto("/#speaking");
  for (const [title, timing] of [
    ["Read aloud", "30–40s prep · 30–40s answer"],
    ["Describe image", "25s prep · 40s answer"],
    ["Respond to a situation", "20s prep after audio · 40s answer"],
    ["Repeat sentence", "No prep after audio · 40s answer"],
    ["Answer a short question", "No prep after audio · 10s answer"],
  ]) {
    await expect(page.locator(".type-row").filter({ hasText: title })).toContainText(timing);
  }
});

declare global {
  interface Window {
    testMic?: MediaStreamTrack;
    micRequests: number;
    speakTestAnswer: () => Promise<void>;
    toneEnded?: boolean;
  }
}

async function useTestMicrophone(page: Page) {
  // Exercise the browser recorder with an isolated tone, never the machine's microphone.
  await page.addInitScript(() => {
    window.micRequests = 0;
    navigator.mediaDevices.getUserMedia = async () => {
      window.micRequests++;
      const audio = new AudioContext();
      const output = audio.createMediaStreamDestination();
      const track = output.stream.getAudioTracks()[0];
      window.testMic = track;
      // Start the synthetic voice only in the answer window, after any playback and prep.
      window.speakTestAnswer = async () => {
        if (!track.enabled || !output.stream.active) throw new Error("Microphone is not recording");
        const tone = audio.createOscillator();
        tone.connect(output);
        const ended = new Promise<void>((resolve) => (tone.onended = () => resolve()));
        tone.start();
        tone.stop(audio.currentTime + 0.5);
        await ended;
      };
      return output.stream;
    };
  });
}

const readingReport = {
  transcript: "Schools hold conferences four times a year.",
  content: { score: 4, feedback: "Include who attends the conferences." },
  pronunciation: { score: 4, feedback: "Keep the final sound in schools." },
  fluency: { score: 3, feedback: "Pause after the first sentence." },
  nextStep: "Practise saying four times a year as one phrase.",
};

test("Read aloud can cancel automatic prep and continue in timer-only mode", async ({ page }) => {
  await useTestMicrophone(page);
  let checks = 0;
  await page.route("**/api/speaking*", (route) => {
    checks++;
    return route.abort();
  });
  await page.clock.install();
  await page.goto("/#speaking");
  await page.getByRole("button", { name: "Read aloud", exact: true }).click();
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 3000)));
  const prep = page.getByRole("timer", { name: "Prep time" });
  const answer = page.getByRole("timer", { name: "Answer time" });
  const next = page.getByRole("button", { name: "Next", exact: true });

  await expect(prep).toHaveAttribute("data-active", "true");
  await page.getByRole("button", { name: "Cancel" }).click();
  expect(await page.evaluate(() => window.testMic?.readyState)).toBe("ended");
  await page.getByRole("button", { name: "Timer only" }).click();
  await page.clock.fastForward(5000);
  await expect(prep).toContainText("00:25");
  await expect(answer).toContainText("00:30");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.clock.fastForward(30_000);
  await expect(prep).toContainText("00:30");
  await expect(next).toBeEnabled();

  await page.getByRole("button", { name: "Timer only" }).click();
  await page.getByRole("button", { name: "Skip prep" }).click();
  await expect(answer).toHaveAttribute("data-active", "true");
  await expect(answer).not.toHaveAttribute("data-recording", "true");
  await page.getByRole("button", { name: "Stop timer" }).click();
  await next.click();
  await expect(prep).toHaveAttribute("data-active", "true");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  expect(await page.evaluate(() => window.micRequests)).toBe(1);
  expect(checks).toBe(0);
});

test("Read aloud auto-starts on Practice and Next and checks once at the answer limit", async ({ page }) => {
  await useTestMicrophone(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  let checks = 0;
  await page.route("**/api/speaking*", (route) => {
    expect(route.request().method()).toBe("POST");
    expect(new URL(route.request().url()).searchParams.get("questionId")).toBe("aloud-1");
    checks++;
    return route.fulfill({ json: { recordingId: crypto.randomUUID(), report: readingReport } });
  });
  await page.clock.install();
  await page.goto("/#speaking");
  await expect(page.getByRole("button", { name: "Read aloud", exact: true })).toBeVisible();
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 3000)));
  expect(await page.evaluate(() => window.micRequests)).toBe(0);
  await practiceType(page, "Read aloud");
  const prep = page.getByRole("timer", { name: "Prep time" });
  const answer = page.getByRole("timer", { name: "Answer time" });
  const stop = page.getByRole("button", { name: "Stop recording" });
  const next = page.getByRole("button", { name: "Next", exact: true });
  await expect(prep).toHaveAttribute("data-active", "true");
  await expect(prep).toContainText("00:30");
  const prepDot = prep.locator("[data-ready-dot]");
  await expect(prepDot).toBeVisible();
  await expect(prepDot).toHaveCSS("background-color", "rgb(229, 172, 0)");
  await expect(prepDot).not.toHaveCSS("animation-name", "none");
  expect(await page.evaluate(() => window.micRequests)).toBe(1);
  await expect(page.getByRole("button", { name: "Skip prep" })).toBeVisible();
  await page.clock.fastForward(29_000);
  await expect(prep).toContainText("00:01");
  expect(await page.evaluate(() => window.testMic?.enabled)).toBe(false);
  await expect(stop).toHaveCount(0);
  await page.clock.fastForward(1000);
  await expect(stop).toBeEnabled();
  await expect(answer).toHaveAttribute("data-recording", "true");
  await expect(prepDot).toHaveCount(0);
  const dot = answer.locator("[data-recording-dot]");
  await expect(dot).toBeVisible();
  await expect(dot).toHaveCSS("background-color", "rgb(206, 37, 46)");
  await expect(dot).not.toHaveCSS("animation-name", "none");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(dot).toHaveCSS("animation-name", "none");
  await expect(dot).toBeVisible();
  expect(await page.evaluate(() => window.testMic?.enabled)).toBe(true);
  await expect(next).toBeDisabled();
  await page.clock.fastForward(29_000);
  await expect(answer).toContainText("00:01");
  // The synthetic audio runs in real time, independently of the browser clock.
  await page.evaluate(() => window.speakTestAnswer());
  await page.clock.fastForward(1000);
  await expect(page.locator("[data-speaking-report]")).toContainText(readingReport.transcript);
  await expect(page.locator("[data-speaking-report]")).toContainText("Average 3.7/5");
  expect(checks).toBe(1);
  expect(await page.evaluate(() => window.testMic?.readyState)).toBe("ended");
  await expect(next).toBeEnabled();
  await next.click();
  await expect(prep).toHaveAttribute("data-active", "true");
  await expect(prepDot).toBeVisible();
  await expect(prepDot).toHaveCSS("animation-name", "none");
  await expect(prep).toContainText("00:40");
  await expect(answer).toContainText("00:40");
  expect(await page.evaluate(() => window.testMic?.enabled)).toBe(false);
  await page.clock.fastForward(1000);
  await expect(prep).toContainText("00:39");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.clock.fastForward(40_000);
  await expect(next).toBeEnabled();
  expect(await page.evaluate(() => window.testMic?.readyState)).toBe("ended");
  expect(checks).toBe(1);
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.setViewportSize({ width: 320, height: 640 });
  await page.getByRole("link", { name: "View speaking scores in History" }).click();
  const scores = page.getByRole("region", { name: "Speaking scores" });
  await expect(scores.getByRole("heading", { name: "Speaking scores" })).toBeInViewport();
  await expect(scores).toContainText("3.7/5");
  await expect(scores).toContainText("Fluency 3.0/5");
  await page.getByRole("link", { name: "Resume test" }).click();
  await expect(page.locator("[data-speaking-report]")).toContainText("Average 3.7/5");
});

test("Read aloud scores start a new practice set with the lowest average first", async ({ page }) => {
  await useTestMicrophone(page);
  const contentScores = [4, 3, 1];
  let checks = 0;
  await page.route("**/api/speaking*", (route) => {
    const report = {
      ...readingReport,
      content: { ...readingReport.content, score: contentScores[checks++] },
    };
    return route.fulfill({ json: { recordingId: crypto.randomUUID(), report } });
  });
  await page.goto("/#speaking");
  await practiceType(page, "Read aloud");
  const passages = [];
  for (const score of contentScores) {
    if (passages.length) await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.getByRole("button", { name: "Skip prep" }).click();
    passages.push(await page.locator(".passage").innerText());
    await page.evaluate(() => window.speakTestAnswer());
    await page.getByRole("button", { name: "Stop recording" }).click();
    await expect(page.locator("[data-speaking-report]")).toContainText("Content " + score + "/5");
  }
  expect(checks).toBe(3);
  await page.getByText("Finish early").click();
  await page.getByText("Submit test").click();
  await page.locator("nav").getByText("History").click();
  await page.setViewportSize({ width: 320, height: 820 });
  const scores = page.getByRole("region", { name: "Speaking scores" });
  await expect(scores).toContainText(/2\.7\/5.*3\.3\/5.*3\.7\/5/);
  expect(await scores.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await scores.getByRole("button", { name: "Practise lowest 3" }).click();
  await expect(page.locator(".question-jump")).toContainText("1 of 3");
  await expect(page.locator(".passage")).toHaveText(passages[2]);
});

test("Read aloud discard, Back, question jumps and reload never submit an answer", async ({ page }) => {
  await useTestMicrophone(page);
  let uploads = 0;
  await page.route("**/api/speaking*", (route) => {
    uploads++;
    return route.abort();
  });
  await page.goto("/#speaking");
  await practiceType(page, "Read aloud");
  const next = page.getByRole("button", { name: "Next", exact: true });
  const back = page.getByRole("button", { name: "Back", exact: true });
  const record = page.getByRole("button", { name: "Record response" });
  await expect(page.getByRole("timer", { name: "Prep time" })).toHaveAttribute("data-active", "true");
  await page.reload();
  await expect(record).toBeEnabled();
  await page.getByRole("link", { name: "Save and exit" }).click();
  await page.getByRole("link", { name: "Resume test" }).click();
  await expect(record).toBeEnabled();
  expect(await page.evaluate(() => window.micRequests)).toBe(0);
  await next.click();
  await page.getByRole("button", { name: "Skip prep" }).click();
  await page.evaluate(() => window.speakTestAnswer());
  await page.getByRole("button", { name: "Discard recording" }).click();
  await expect(record).toBeEnabled();
  expect(await page.evaluate(() => window.testMic?.readyState)).toBe("ended");
  await page.getByRole("button", { name: "Show sample" }).click();
  await back.click();
  await expect(record).toBeEnabled();
  await next.click();
  await expect(page.locator(".feedback")).toContainText("Sample response");
  await page.getByRole("button", { name: "Question 3, unanswered", exact: true }).click();
  await expect(record).toBeEnabled();
  expect(await page.evaluate(() => window.testMic?.readyState)).toBe("ended");
  await page.reload();
  await expect(page.locator(".question-jump")).toContainText("Question 3 of");
  await expect(record).toBeEnabled();
  expect(await page.evaluate(() => !!window.testMic)).toBe(false);
  expect(uploads).toBe(0);
});

async function finishSpeakingPrompt(page: Page) {
  const audio = page.locator(".player audio");
  await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.currentTime)).toBeGreaterThan(0);
  await audio.evaluate(async (a: HTMLAudioElement) => {
    if (a.ended) return;
    const ended = new Promise<Event>((resolve) => a.addEventListener("ended", resolve, { once: true }));
    a.currentTime = a.duration;
    await ended;
  });
}

for (const { kind, task, titles, seconds, transcripts, averages } of [
  {
    kind: "repeat",
    task: "Repeat sentence",
    titles: ["Repeat sentence 1", "Repeat sentence 2"],
    seconds: 40,
    transcripts: ["We will change the classroom.", "The professor will talk."],
    averages: ["3.7/5", "2.7/5"],
  },
  {
    kind: "short",
    task: "Answer a short question",
    titles: ["Short question 1", "Short question 2"],
    seconds: 10,
    transcripts: ["Export", "Football"],
    averages: ["4.0/5", "2.5/5"],
  },
  {
    kind: "situation",
    task: "Respond to a situation",
    titles: ["Feeding the cat", "Coffee that never arrived"],
    seconds: 40,
    transcripts: ["Monica, could you feed my cat?", "My coffee never arrived."],
    averages: ["3.7/5", "2.7/5"],
  },
]) {
  const hasPrep = kind === "situation";
  test(task + " plays on Practice and Next and saves stopped and timed-out answers", async ({ page }) => {
    await useTestMicrophone(page);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const checks: string[] = [];
    await page.route("**/api/speaking*", (route) => {
      const request = route.request();
      expect(request.method()).toBe("POST");
      expect(request.postDataBuffer()?.length).toBeGreaterThan(0);
      const id = new URL(request.url()).searchParams.get("questionId")!;
      const first = id === kind + "-1";
      checks.push(id);
      const report = {
        transcript: transcripts[first ? 0 : 1],
        content: { score: first ? 4 : 1, feedback: "Check the reference answer." },
        pronunciation: { score: 4, feedback: "Keep the last sound clear." },
        fluency: { score: 3, feedback: "Start promptly." },
        nextStep: "Practise the last word.",
      };
      return route.fulfill({ json: { recordingId: crypto.randomUUID(), report } });
    });
    await page.clock.install();
    await page.goto("/#speaking");
    await expect(page.getByRole("button", { name: task, exact: true })).toBeVisible();
    await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 3000)));
    const audio = page.locator(".player audio");
    const next = page.getByRole("button", { name: "Next", exact: true });
    const stop = page.getByRole("button", { name: "Stop recording" });
    const prep = page.getByRole("timer", { name: "Prep time" });
    const answer = page.getByRole("timer", { name: "Answer time" });
    const listen = page.locator("[data-active]").filter({ hasText: "Listen" });
    const listenDot = listen.locator("[data-ready-dot]");
    for (const number of [1, 2]) {
      if (number === 1) await practiceType(page, task);
      else await next.click();
      await expect(audio).toHaveAttribute("src", `/audio/${kind}-${number}.mp3`);
      await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.currentTime)).toBeGreaterThan(0);
      await expect(next).toBeDisabled();
      await expect(stop).toHaveCount(0);
      await expect(answer).toHaveAttribute("data-active", "false");
      if (kind === "repeat") {
        await expect(listenDot).toBeVisible();
        await expect(listenDot).toHaveCSS("background-color", "rgb(229, 172, 0)");
        await expect(listenDot).not.toHaveCSS("animation-name", "none");
      } else {
        await expect(listen).toHaveCount(0);
        await expect(page.locator("[data-ready-dot]")).toHaveCount(0);
      }
      if (!hasPrep) await expect(prep).toHaveCount(0);
      expect(await page.evaluate(() => window.testMic?.enabled)).toBe(false);
      expect(await page.evaluate(() => window.micRequests)).toBe(number);
      if (hasPrep) {
        await page.clock.fastForward(5000);
        await expect(prep).toHaveAttribute("data-active", "false");
        await expect(prep).toContainText("00:20");
      }

      await finishSpeakingPrompt(page);
      await expect(listenDot).toHaveCount(0);
      if (hasPrep) {
        await expect(prep).toHaveAttribute("data-active", "true");
        const prepDot = prep.locator("[data-ready-dot]");
        await expect(prepDot).toBeVisible();
        await expect(prepDot).toHaveCSS("background-color", "rgb(229, 172, 0)");
        await expect(prepDot).not.toHaveCSS("animation-name", "none");
        await expect(prep).toContainText("00:20");
        await page.clock.fastForward(19_000);
        await expect(prep).toContainText("00:01");
        await expect(answer).toContainText("00:40");
        await expect(stop).toHaveCount(0);
        expect(await page.evaluate(() => window.testMic?.enabled)).toBe(false);
        await page.clock.fastForward(1000);
      }
      await expect(stop).toBeEnabled();
      await expect(answer).toContainText("00:" + seconds);
      await expect(page.locator("[data-ready-dot]")).toHaveCount(0);
      await expect(answer.locator("[data-recording-dot]")).toBeVisible();
      expect(await page.evaluate(() => window.testMic?.enabled)).toBe(true);
      await page.evaluate(() => window.speakTestAnswer());
      await page.clock.fastForward(2000);
      await expect(audio).toHaveJSProperty("paused", true);
      expect(checks).toHaveLength(number - 1);
      if (number === 1) await stop.click();
      else {
        await page.clock.fastForward((seconds - 3) * 1000);
        await expect(answer).toContainText("00:01");
        expect(checks).toHaveLength(1);
        await page.clock.fastForward(1000);
      }
      const feedback = page.locator("[data-speaking-report]");
      await expect(feedback).toContainText("Average " + averages[number - 1]);
      await expect(feedback).toContainText(transcripts[number - 1]);
      if (kind === "short") {
        await expect(feedback.locator("dt")).toHaveText([
          "Content " + (number === 1 ? 4 : 1) + "/5",
          "Pronunciation 4/5",
        ]);
      }
      expect(await page.evaluate(() => window.testMic?.readyState)).toBe("ended");
    }
    await page.getByRole("link", { name: "View speaking scores in History" }).click();
    await expect(page.getByRole("heading", { name: "Speaking scores" })).toBeVisible();
    await page.reload();
    const scores = page.getByRole("region", { name: "Speaking scores" });
    const rows = scores.locator(".rows > div");
    await expect(rows).toContainText([titles[1], titles[0]]);
    await expect(rows).toContainText([averages[1], averages[0]]);
    if (kind === "short") await expect(scores).not.toContainText("Fluency");
    expect(checks).toEqual([kind + "-1", kind + "-2"]);
  });

  test(task + " waits for a successful playback before recording on retry", async ({ page }) => {
    await useTestMicrophone(page);
    let uploads = 0;
    await page.route("**/api/speaking*", (route) => {
      uploads++;
      return route.abort();
    });
    const clip = `**/audio/${kind}-1.mp3`;
    await page.route(clip, (route) => route.abort());
    await page.goto("/#speaking");
    await practiceType(page, task);
    const alerts = page.locator("article").getByRole("alert");
    await expect(alerts).toContainText("prompt couldn’t play");
    await expect(page.getByRole("button", { name: "Record response" })).toBeEnabled();
    await expect(alerts).toHaveCount(1);
    await expect(page.locator("[data-recording-dot]")).toHaveCount(0);
    expect(await page.evaluate(() => window.testMic?.readyState)).toBe("ended");

    await page.unroute(clip);
    await page.getByRole("button", { name: "Record response" }).click();
    const audio = page.locator(".player audio");
    await expect(audio).toHaveJSProperty("paused", false);
    // Let the prompt end naturally before starting or skipping prep.
    if (hasPrep) {
      await expect(page.getByRole("timer", { name: "Prep time" })).toHaveAttribute("data-active", "true", {
        timeout: 15_000,
      });
      await expect(alerts).toHaveCount(0);
      await page.getByRole("button", { name: "Skip prep" }).click();
    }
    await expect(page.locator("[data-recording-dot]")).toBeVisible({ timeout: 10_000 });
    await expect(audio).toHaveJSProperty("ended", true);
    await expect(alerts).toHaveCount(0);
    await page.getByRole("button", { name: "Discard recording" }).click();
    expect(uploads).toBe(0);
  });

  test(task + " cancels playback, discards recordings and keeps Timer only on Next", async ({ page }) => {
    await useTestMicrophone(page);
    await page.setViewportSize({ width: 320, height: 700 });
    let uploads = 0;
    await page.route("**/api/speaking*", (route) => {
      uploads++;
      return route.abort();
    });
    await page.goto("/#speaking");
    await practiceType(page, task);
    const audio = page.locator(".player audio");
    const record = page.getByRole("button", { name: "Record response" });
    const next = page.getByRole("button", { name: "Next", exact: true });
    const stopTimer = page.getByRole("button", { name: "Stop timer" });
    await expect(audio).toHaveJSProperty("paused", false);
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(audio).toHaveJSProperty("paused", true);
    expect(await page.evaluate(() => window.testMic?.readyState)).toBe("ended");
    await record.click();
    await expect(audio).toHaveJSProperty("paused", false);
    if (kind === "repeat") {
      const listen = page.locator("[data-active]").filter({ hasText: "Listen" });
      await expect(listen.locator("[data-ready-dot]")).toBeInViewport();
      expect(await listen.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    await finishSpeakingPrompt(page);
    if (hasPrep) {
      const prep = page.getByRole("timer", { name: "Prep time" });
      await expect(prep.locator("[data-ready-dot]")).toBeInViewport();
      expect(await prep.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await page.getByRole("button", { name: "Skip prep" }).click();
      const answer = page.getByRole("timer", { name: "Answer time" });
      await expect(answer.locator("[data-recording-dot]")).toBeInViewport();
      expect(await answer.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    await page.evaluate(() => window.speakTestAnswer());
    await page.getByRole("button", { name: "Discard recording" }).click();
    await expect(record).toBeEnabled();
    expect(await page.evaluate(() => window.testMic?.readyState)).toBe("ended");

    await page.getByRole("button", { name: "Timer only" }).click();
    await finishSpeakingPrompt(page);
    if (hasPrep) await page.getByRole("button", { name: "Skip prep" }).click();
    await stopTimer.click();
    await next.click();
    await finishSpeakingPrompt(page);
    if (hasPrep) await page.getByRole("button", { name: "Skip prep" }).click();
    await expect(page.locator("[data-recording-dot]")).toHaveCount(0);
    await stopTimer.click();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(record).toBeEnabled();
    await expect(audio).toHaveJSProperty("paused", true);
    expect(await page.evaluate(() => window.micRequests)).toBe(2);
    await page.reload();
    await expect(record).toBeEnabled();
    await expect(audio).toHaveJSProperty("paused", true);
    expect(await page.evaluate(() => window.micRequests)).toBe(0);
    expect(uploads).toBe(0);
  });
}

test("Respond to a situation can cancel prep and use both timers without recording", async ({ page }) => {
  await useTestMicrophone(page);
  let uploads = 0;
  await page.route("**/api/speaking*", (route) => {
    uploads++;
    return route.abort();
  });
  await page.clock.install();
  await page.goto("/#speaking");
  await practiceType(page, "Respond to a situation");
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 3000)));
  const prep = page.getByRole("timer", { name: "Prep time" });
  const answer = page.getByRole("timer", { name: "Answer time" });
  await finishSpeakingPrompt(page);
  await expect(prep).toHaveAttribute("data-active", "true");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.clock.fastForward(20_000);
  await expect(answer).toHaveAttribute("data-active", "false");
  expect(await page.evaluate(() => window.testMic?.readyState)).toBe("ended");

  await page.getByRole("button", { name: "Timer only" }).click();
  await finishSpeakingPrompt(page);
  await expect(prep).toHaveAttribute("data-active", "true");
  await page.clock.fastForward(20_000);
  await expect(answer).toHaveAttribute("data-active", "true");
  await expect(answer.locator("[data-recording-dot]")).toHaveCount(0);
  await page.clock.fastForward(39_000);
  await expect(answer).toContainText("00:01");
  await page.clock.fastForward(1000);
  await expect(page.getByRole("button", { name: "Show sample" })).toBeEnabled();
  expect(await page.evaluate(() => window.micRequests)).toBe(1);
  expect(uploads).toBe(0);
});

test("speaking feedback and the saved recording survive review reload", async ({ page }) => {
  await useTestMicrophone(page);
  const recordingId = crypto.randomUUID();
  const report = readingReport;
  let recording: Buffer | null = null;
  let checks = 0;
  await page.route("**/api/speaking*", async (route) => {
    const request = route.request();
    const params = new URL(request.url()).searchParams;
    expect(params.get("questionId")).toBe("aloud-1");
    if (request.method() === "POST") {
      expect(request.headers()["content-type"]).toMatch(/^audio\/webm/);
      if (recording) expect(request.postDataBuffer()).toEqual(recording);
      recording = request.postDataBuffer();
      expect(recording?.length).toBeGreaterThan(0);
      if (++checks === 1) return route.fulfill({ status: 502, json: { error: "Please retry the check." } });
      return route.fulfill({ json: { recordingId, report } });
    }
    expect(params.get("recordingId")).toBe(recordingId);
    if (!recording) throw new Error("No recording was uploaded");
    if (request.method() === "DELETE") {
      recording = null;
      return route.fulfill({ status: 204 });
    }
    expect(request.method()).toBe("GET");
    await route.fulfill({ body: recording, contentType: "audio/webm" });
  });

  await openFirstSavedQuestion(page, "speaking", "Read aloud");
  await page.getByRole("button", { name: "Record response" }).click();
  await expect(page.getByRole("button", { name: "Show sample" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Finish test" })).toBeDisabled();
  await page.getByRole("button", { name: "Skip prep" }).click();
  await page.evaluate(() => window.speakTestAnswer());
  expect(checks).toBe(0);
  await page.getByRole("button", { name: "Stop recording" }).click();
  await expect(page.locator(".speech").getByRole("alert")).toContainText("Please retry the check.");
  await expect(page.getByLabel("Your recording")).toHaveAttribute("src", /^blob:/);
  await expect(page.getByRole("button", { name: "Check with AI" })).toHaveCount(0);
  expect(checks).toBe(1);
  await page.getByRole("button", { name: "Retry AI check" }).click();
  await expect(page.locator("article")).toContainText(report.transcript);
  expect(checks).toBe(2);
  const feedback = page.locator("[data-speaking-report]");
  const correct = feedback.locator("p .good-text");
  await expect(correct).toHaveText(["Schools", "conferences", "four", "times", "a", "year"]);
  await expect(correct.first()).toHaveCSS("color", "rgb(17, 99, 68)");
  await expect(feedback.locator("mark")).toHaveText("hold");
  await expect(feedback.locator("mark")).toHaveCSS("color", "rgb(171, 52, 55)");
  await expect(feedback.locator("mark")).toHaveCSS("text-decoration-line", "underline");
  await feedback.getByText("Missing from your transcript").click();
  await expect(feedback.locator("details p")).toContainText("host parent teacher");
  await page.getByRole("button", { name: "Finish test" }).click();
  const review = page.locator(".review-item");
  await expect(review).toContainText(report.transcript);
  await page.reload();
  await expect(review).toContainText(report.transcript);
  await expect(review).toContainText(report.pronunciation.feedback);
  await expect(feedback.locator("mark")).toHaveText("hold");
  await expect(correct.last()).toHaveText("year");
  await expect(review).toContainText(report.nextStep);
  await review.getByRole("button", { name: "Load recording" }).click();
  await expect(review.getByLabel("Saved recording")).toHaveAttribute("src", /^blob:/);
  page.once("dialog", (dialog) => dialog.accept());
  await review.getByRole("button", { name: "Delete recording" }).click();
  await expect(review.getByLabel("Saved recording")).toHaveCount(0);
  await expect(review).toContainText("Recording deleted.");
  expect(recording).toBeNull();
  await expect(review).toContainText(report.nextStep);
  await page.locator("nav").getByText("History").click();
  const scores = page.getByRole("region", { name: "Speaking scores" });
  await expect(scores).toContainText("Parent Teacher Conferences");
  await scores.getByRole("button", { name: "Practise Parent Teacher Conferences" }).click();
  await expect(page.locator(".passage")).toContainText("Schools host parent teacher conferences");
  await expect(page.getByRole("button", { name: "Record response" })).toBeEnabled();
  expect(checks).toBe(2);
});

test("speaking transcript keeps measured pauses between words through review", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const audio = new AudioContext();
      const output = audio.createMediaStreamDestination();
      // Schedule on the audio clock only after prep ends, with gaps of 1.1s and 2.3s.
      window.addEventListener("play-test-answer", () => {
        if (!output.stream.active) return;
        const tone = audio.createOscillator();
        const gain = audio.createGain();
        tone.connect(gain).connect(output);
        const start = audio.currentTime + 0.1;
        for (const offset of [0, 1.5, 4.2]) {
          gain.gain.setValueAtTime(0.3, start + offset);
          gain.gain.setValueAtTime(0, start + offset + 0.4);
        }
        tone.onended = () => (window.toneEnded = true);
        tone.start(start);
        tone.stop(start + 4.7);
      });
      return output.stream;
    };
  });
  const transcript = "Schools hold conferences, four times a year.";
  const durations: string[] = [];
  await page.route("**/api/speaking*", (route) => {
    const request = route.request();
    expect(request.method()).toBe("POST");
    const gaps: { startMs: number; durationMs: number }[] = JSON.parse(
      request.headers()["x-speaking-pauses"] ?? "[]",
    );
    expect(gaps).toHaveLength(2);
    const pauses = gaps.map((gap, i) => {
      expect(Math.abs(gap.durationMs - [1100, 2300][i])).toBeLessThan(200);
      durations.push((gap.durationMs / 1000).toFixed(1));
      return { ...gap, before: transcript.indexOf(i === 0 ? "hold" : "four") };
    });
    const report = {
      transcript,
      pauses,
      content: { score: 3, feedback: "Mention the parents and teachers." },
      pronunciation: { score: 4, feedback: "The word schools was clear." },
      fluency: { score: 3, feedback: "Keep related words together." },
      nextStep: "Read the first clause in one breath.",
    };
    return route.fulfill({ json: { recordingId: crypto.randomUUID(), report } });
  });

  await openFirstSavedQuestion(page, "speaking", "Read aloud");
  await page.getByRole("button", { name: "Record response" }).click();
  await page.getByRole("button", { name: "Skip prep" }).click();
  await page.evaluate(() => window.dispatchEvent(new Event("play-test-answer")));
  await page.waitForFunction(() => window.toneEnded);
  await page.getByRole("button", { name: "Stop recording" }).click();
  await page.setViewportSize({ width: 320, height: 820 });
  const feedback = page.locator("[data-speaking-report]");
  const markers = feedback.locator("[data-pause]");
  await expect(feedback.locator("p .good-text, p mark, p [data-pause]")).toHaveText([
    "Schools",
    /Extra pause/,
    "hold",
    "conferences",
    /Long pause/,
    "four",
    "times",
    "a",
    "year",
  ]);
  await expect(markers).toContainText(durations);
  await expect(feedback.locator("mark")).toHaveText("hold");
  await expect(feedback.locator("mark")).toHaveCSS("color", "rgb(171, 52, 55)");
  await expect(feedback.locator("p .good-text").first()).toHaveCSS("color", "rgb(17, 99, 68)");
  expect(await feedback.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.getByRole("button", { name: "Finish test" }).click();
  await expect(page.locator(".review-item [data-pause]")).toHaveCount(2);
  await page.reload();
  await expect(markers).toContainText([/Extra pause/, /Long pause/]);
  await expect(markers).toContainText(durations);
});

test("speaking transcript highlights the flagged occurrence in an open answer on mobile", async ({
  page,
}) => {
  await useTestMicrophone(page);
  const transcript = "The two pictures are similar. The girl are holding a [unclear] bag.";
  const start = transcript.lastIndexOf("are");
  const report = {
    transcript,
    mistakes: [{ start, end: start + 3 }],
    content: { score: 4, feedback: "You described the bag." },
    pronunciation: { score: 4, feedback: "Keep the ending of pictures clear." },
    fluency: { score: 4, feedback: "You kept a steady pace." },
    nextStep: "Try saying “The girl is holding a bag.”",
  };
  await page.route("**/api/speaking*", (route) =>
    route.fulfill({ json: { recordingId: crypto.randomUUID(), report } }),
  );
  await page.goto("/#speaking");
  await practiceType(page, "Describe image");
  await page.getByRole("button", { name: "Record response" }).click();
  const prepDot = page.getByRole("timer", { name: "Prep time" }).locator("[data-ready-dot]");
  await expect(prepDot).toHaveCSS("background-color", "rgb(229, 172, 0)");
  await expect(page.getByText("Listen", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Skip prep" }).click();
  await page.evaluate(() => window.speakTestAnswer());
  await page.getByRole("button", { name: "Stop recording" }).click();
  await page.setViewportSize({ width: 320, height: 820 });
  await page.getByRole("button", { name: "Check with AI" }).click();
  const feedback = page.locator("[data-speaking-report]");
  await expect(feedback).toContainText(transcript);
  await expect(feedback.locator("mark")).toHaveText("are");
  await expect(feedback.locator("p .good-text").filter({ hasText: /^are$/ })).toHaveCount(1);
  await expect(feedback.locator("p .muted")).toHaveText("[unclear]");
  await expect(feedback.locator("details")).toHaveCount(0);
  expect(await feedback.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.reload();
  await expect(feedback.locator("mark")).toHaveText("are");
});

test("microphone denial leaves speaking self-review available without uploading audio", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("Permission denied", "NotAllowedError");
    };
  });
  let requests = 0;
  await page.route("**/api/speaking*", (route) => {
    requests++;
    return route.abort();
  });
  await page.goto("/#speaking");
  await practiceType(page, "Read aloud");
  await expect(page.locator(".speech").getByRole("alert")).toContainText("Microphone access was denied");
  await expect(page.getByRole("button", { name: "Check with AI" })).toHaveCount(0);
  await page.getByRole("button", { name: "Show sample" }).click();
  await page.getByRole("button", { name: "Finish early" }).click();
  await page.getByRole("button", { name: "Submit test" }).click();
  await expect(page.locator("h1")).toHaveText("Self-review");
  expect(requests).toBe(0);
});

test("listening blanks, multiple selections, highlighting and spoken summary", async ({ page }) => {
  await openFirstSavedQuestion(page, "listening", "Fill in the blanks");
  for (const [i, word] of ["estate", "sculpture", "incorporating", "application"].entries()) {
    await page.getByLabel("Blank " + (i + 1)).fill(word);
  }
  await page.getByText("Finish test").click();
  await expect(page.locator("h1")).toContainText("1 of 1 correct");

  await openFirstSavedQuestion(page, "listening", "Multiple choice, multiple answers");
  await page.locator(".options").getByText("Encouraged").click();
  await page.locator(".options").getByText("Indifferent to the letters").click();
  await page.getByText("Finish test").click();
  await expect(page.locator(".feedback ins")).toHaveText("Happy to receive a handwritten note");
  await expect(page.locator(".feedback del")).toHaveText("Indifferent to the letters");

  await openFirstSavedQuestion(page, "listening", "Highlight incorrect words");
  for (const i of [73, 65, 16, 40]) await page.locator(".highlight button").nth(i).click();
  await page.getByText("Finish test").click();
  await expect(page.locator("h1")).toContainText("1 of 1 correct");

  await openFirstSavedQuestion(page, "listening", "Summarize spoken text");
  await page.getByLabel("Your answer").fill("Remain calm.");
  await page.getByText("Finish test").click();
  await expect(page.locator("h1")).toHaveText("Self-review");
  await expect(page.locator(".feedback")).toContainText("Remain calm.");
});

test("dragged paragraph order survives reload and supports keyboard changes", async ({ page }) => {
  await openFirstSavedQuestion(page, "reading", "Reorder paragraphs");
  const list = page.getByRole("list", { name: "Paragraph order" });
  const handles = list.getByRole("button", { name: /^Move paragraph [A-D]$/ });
  const order = () => handles.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label")));
  const check = page.getByRole("button", { name: "Check answer" });
  const reset = page.getByRole("button", { name: "Reset order" });
  await expect(check).toBeDisabled();
  await expect(handles).toHaveCount(4);

  // Each attempt starts shuffled. Move the first paragraph over its neighbour.
  const [first, second, ...rest] = await order();
  const swapped = [second, first, ...rest];
  await handles.first().hover();
  const target = await handles.nth(1).boundingBox();
  if (!target) throw new Error("Second paragraph handle is missing");
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect.poll(order).toEqual(swapped);
  await expect(page.locator(".tally-remaining b")).toHaveText("0");
  await page.reload();
  await expect.poll(order).toEqual(swapped);

  await reset.click();
  await expect(check).toBeDisabled();
  const [a, b, ...others] = await order();
  const dragStatus = page.getByRole("article").getByRole("status");
  async function moveDown(key: "Escape" | "Space") {
    // The keyboard sensor registers its arrow listeners after the pickup keydown.
    await handles.first().press("Space", { delay: 40 });
    await expect(dragStatus).toHaveText("Position 1.");
    await page.keyboard.press("ArrowDown");
    await expect(dragStatus).toHaveText("Position 2.");
    await page.keyboard.press(key);
  }
  await moveDown("Escape");
  await expect(dragStatus).toContainText("Move cancelled");
  await expect(check).toBeDisabled();
  await expect.poll(order).toEqual([a, b, ...others]);
  await moveDown("Space");
  await expect.poll(order).toEqual([b, a, ...others]);
  await check.click();
  await expect(list.locator("button:enabled")).toHaveCount(0);
  await expect(reset).toHaveCount(0);
});

test("reading words can be dropped, moved, swapped, replaced and returned before grading", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1200 });
  await openFirstSavedQuestion(page, "reading/pdf", "Fill in the blanks");
  const bank = page.getByRole("group", { name: "Word bank" });
  const word = (name: string) => bank.getByRole("button", { name, exact: true });
  const blanks = page.getByRole("button", { name: /^Blank \d/ });
  await expect(blanks).toHaveCount(4);
  await expect(page.locator(".blanks [role=combobox]")).toHaveCount(0);

  await word("activities").dragTo(blanks.nth(2), { steps: 12 });
  await expect(blanks.nth(2)).toHaveText("activities");
  await expect(word("activities")).toBeDisabled();
  await blanks.nth(2).dragTo(blanks.nth(1), { steps: 12 });
  await expect(blanks.nth(2)).toHaveText("(3)");
  await word("intriguing").dragTo(blanks.first(), { steps: 12 });
  await blanks.first().dragTo(blanks.nth(1), { steps: 12 });
  await expect(blanks).toHaveText(["activities", "intriguing", "(3)", "(4)"]);
  await word("players").dragTo(blanks.nth(2), { steps: 12 });
  await expect(blanks.nth(2)).toHaveText("players");
  await word("audiences").dragTo(blanks.nth(2), { steps: 12 });
  await expect(word("players")).toBeEnabled();
  await expect(blanks.nth(2)).toHaveText("audiences");
  await blanks.nth(2).dragTo(bank, { steps: 12 });
  await expect(word("audiences")).toBeEnabled();
  await word("encourage").dragTo(blanks.last(), { steps: 12 });
  await expect(blanks.last()).toHaveText("encourage");

  await page.reload();
  await expect(blanks).toHaveText(["activities", "intriguing", "(3)", "encourage"]);
  await word("audiences").press("Enter");
  await expect(word("audiences")).toHaveAttribute("aria-pressed", "true");
  await blanks.nth(2).press("Space");
  await expect(blanks.nth(2)).toHaveText("audiences");
  await expect(page.locator(".tally-correct b")).toHaveText("1");
  await page.getByRole("button", { name: "Check answer" }).click();
  await expect(bank).toHaveCount(0);
  await expect(page.locator('.blanks .blank-result[data-state="correct"]')).toHaveCount(4);
  await page.getByText("Finish test").click();
  await expect(page.locator("h1")).toContainText("1 of 1 correct");
});

test.describe("reading on a phone", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 780 } });

  test("Reading opens 101 PDF blanks and allows tapping in either order and clearing", async ({ page }) => {
    await page.goto("/#reading");
    await practiceType(page, "Fill in the blanks");
    await expect(page.locator(".question-jump")).toContainText("1 of 101");
    const bank = page.getByRole("group", { name: "Word bank" });
    const blank = page.getByRole("button", { name: /^Blank 2/ });
    const word = bank.getByRole("button", { name: "intriguing" });
    await blank.tap();
    await word.tap();
    await expect(blank).toHaveText("intriguing");
    await blank.tap();
    await expect(word).toBeEnabled();
    await word.tap();
    await blank.tap();
    await expect(page.locator("body").evaluate((body) => body.scrollWidth)).resolves.toBe(320);
    await page.getByRole("button", { name: "Check answer" }).tap();
    await expect(page.locator('.blank-result[data-state="correct"]')).toHaveText("intriguing");
    await expect(page.locator('.blank-result[data-state="empty"]')).toHaveCount(3);
  });
});

test("Reading opens 53 PDF reorder questions and allows selecting sentences in order", async ({ page }) => {
  await page.goto("/#reading");
  await practiceType(page, "Reorder paragraphs");
  await expect(page.locator(".question-grid button")).toHaveCount(53);
  for (const letter of ["C", "A", "B", "D"]) {
    await page
      .getByRole("list", { name: "Paragraph order" })
      .getByRole("button")
      .filter({ hasText: letter + ". " })
      .click();
  }
  await page.getByRole("button", { name: "Check answer" }).click();
  await expect(page.locator(".feedback strong")).toHaveText("Correct");
  await expect(page.locator(".feedback")).toContainText("C → A → B → D");
});
