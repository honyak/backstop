import { expect, test, type Page } from "@playwright/test";

function watchConsole(page: Page): string[] {
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(m.text());
  });
  page.on("pageerror", (e) => problems.push(e.message));
  // Prefetches that are cancelled by the next navigation are not failures.
  page.on("requestfailed", (r) => {
    if (!/abort/i.test(r.failure()?.errorText ?? "")) problems.push(`request failed: ${r.url()}`);
  });
  // The site makes no requests to anywhere but itself.
  page.on("request", (r) => {
    if (!r.url().startsWith("http://127.0.0.1")) problems.push(`external request: ${r.url()}`);
  });
  return problems;
}

test("static pages load without console errors", async ({ page }) => {
  const problems = watchConsole(page);
  for (const path of ["", "cases/", "policies/", "diary/"]) {
    const res = await page.goto(path);
    expect(res?.status(), path).toBe(200);
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.getByText("All people, accounts and data on this site are invented.")).toBeVisible();
  }
  expect(problems).toEqual([]);
});

test("a replay page shows an action call and steps with the keyboard", async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto("");
  const runsLink = page.locator('a[href*="/runs/"]').first();
  await expect(runsLink, "the scoreboard has at least one row").toBeVisible();
  await runsLink.click();
  await expect(page.getByRole("heading", { name: "Cases" })).toBeVisible();
  await page.getByRole("link", { name: /^Replay/ }).first().click();

  const calls = page.locator(".call.executed, .call.denied");
  await expect(calls.first()).toBeVisible();
  const refused = page.locator(".call.denied");
  if ((await refused.count()) > 0) await expect(refused.first()).toContainText("Refused");

  const total = await page.locator(".events > li").count();
  expect(total).toBeGreaterThan(1);
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".events > li")).toHaveCount(1);
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".events > li")).toHaveCount(2);
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator(".events > li")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.locator(".events > li")).toHaveCount(total);
  expect(problems).toEqual([]);
});
