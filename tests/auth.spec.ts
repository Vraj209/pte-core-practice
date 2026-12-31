import { expect, test } from "@playwright/test";

const prompt = "Sign in or create an account to continue.";

test("signed-out visitors see only the prompt, even with saved work and a direct link", async ({ page }) => {
  const calls: string[] = [];
  page.on("request", (request) => {
    if (/\/(api\/progress|audio|figures)\b/.test(request.url())) calls.push(request.url());
  });
  await page.addInitScript(() => {
    localStorage.setItem(
      "pte-core.draft",
      JSON.stringify({ ids: ["wfd-1"], position: 0, title: "My draft" }),
    );
    localStorage.setItem("pte-core.name", "Past visitor");
  });
  const response = await page.goto("/#session");
  const sample = "There was a lot of traffic this morning.";
  expect(await response!.text()).not.toContain(sample);
  const scripts = await page
    .locator("script[src]")
    .evaluateAll((nodes) => nodes.map((node) => (node as HTMLScriptElement).src));
  for (const src of scripts) {
    const script = await page.request.get(src);
    expect((await script.text()).includes(sample), src).toBe(false);
  }
  for (const path of ["session", "reading", "history", "saved", "review/example", "practice"]) {
    await page.goto("/#" + path);
    await expect(page.getByText(prompt)).toBeVisible();
    await expect(page.locator("nav, header, footer, audio, .question-grid, .skill-card")).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText(/Past visitor|My draft/);
  }
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("button", { name: "Forgot password?" }).click();
  await expect(page.getByRole("dialog", { name: "Reset password" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText(prompt)).toBeVisible();
  expect(calls).toEqual([]);
});

test("an expired session returns to the prompt on the next practice request", async ({ page, context }) => {
  await page.route("**/api/progress", (route) =>
    route.request().method() === "POST"
      ? route.continue()
      : route.fulfill({ json: { mode: "cloud", attempts: [], bookmarks: [], draft: null } }),
  );
  const signIn = await page.request.post("/api/auth/sign-in/email", {
    data: { email: "learner@example.test", password: "practice-only" },
  });
  await expect(signIn).toBeOK();
  await page.goto("/#reading");
  await expect(page.getByRole("heading", { name: "Reading", exact: true })).toBeVisible();
  await context.clearCookies();
  await page.getByRole("button", { name: "Practice", exact: true }).first().click();
  await expect(page.getByText(prompt)).toBeVisible();
  await expect(page.getByRole("navigation")).toHaveCount(0);
});

test("signed-out requests cannot read progress or practice media", async ({ request }) => {
  for (const url of [
    "/api/progress",
    "/audio/wfd-1.mp3",
    "/audio/aloud-1.mp3",
    "/figures/di01.webp",
    "/_next/image?url=%2Ffigures%2Fdi01.webp&w=640&q=75",
  ]) {
    const response = await request.get(url);
    expect(response.status(), url).toBe(401);
    expect(response.headers()["cache-control"]).toContain("no-store");
  }
});

test("both account choices fit small screens and support keyboard navigation", async ({ page }) => {
  await page.goto("/");
  for (const width of [1440, 1024, 768, 320]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 800 });
    await expect(page.getByText(prompt)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Create account" })).toBeVisible();
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Sign in" })).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Create account" })).toBeFocused();
});

for (const action of ["Sign in", "Create account"]) {
  test(
    action + " opens the requested skill and signing out locks practice again",
    async ({ page, context }) => {
      await context.route("**/api/progress", (route) =>
        route.fulfill({ json: { mode: "cloud", attempts: [], bookmarks: [], draft: null } }),
      );
      await page.goto("/#reading");
      await page.getByRole("button", { name: action }).click();
      const dialog = page.getByRole("dialog", { name: action });
      if (action === "Create account") await dialog.getByLabel("Name").fill("Test Learner");
      await dialog.getByLabel("Email").fill("learner@example.test");
      const submit = dialog.getByRole("button", { name: action, exact: true });
      const password = dialog.getByLabel("Password", { exact: true });
      if (action === "Sign in") {
        await password.fill("wrong-password");
        await submit.click();
        await expect(dialog.getByRole("alert")).toContainText("Incorrect email or password");
        await expect(page.getByRole("navigation")).toHaveCount(0);
      }
      await password.fill("practice-only");
      await submit.click();
      await expect(page.getByRole("heading", { name: "Reading", exact: true })).toBeVisible();
      await expect(await page.request.get("/figures/di01.webp")).toBeOK();
      const audio = await page.request.get("/audio/wfd-1.mp3", { headers: { Range: "bytes=0-99" } });
      expect(audio.status()).toBe(206);
      expect(audio.headers()["cache-control"]).toContain("no-store");
      const otherTab = await context.newPage();
      await otherTab.goto("/#history");
      await expect(otherTab.getByRole("navigation")).toBeVisible();
      await page.getByRole("button", { name: "Profile settings" }).click();
      await page.getByRole("button", { name: "Sign out" }).click();
      await expect(page.getByText(prompt)).toBeVisible();
      await expect(otherTab.getByText(prompt)).toBeVisible();
      await page.goto("/#saved");
      await expect(page.getByRole("navigation")).toHaveCount(0);
      expect((await page.request.get("/audio/wfd-1.mp3")).status()).toBe(401);
    },
  );
}
