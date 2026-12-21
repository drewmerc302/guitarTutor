import { expect, test } from "@playwright/test";

test.describe("app shell", () => {
  test("loads with no console errors and shows the harness heading", async ({ page }) => {
    const problems: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error") problems.push(`console: ${m.text()}`);
    });
    page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));

    await page.goto("/#/harness");
    await expect(page.getByRole("heading", { level: 1, name: /harness/i })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Import harness" })).toBeVisible();
    expect(problems).toEqual([]);
  });

  test("nav links to the harness and the reference gallery", async ({ page }) => {
    await page.goto("/#/harness");
    const nav = page.getByRole("navigation");
    await expect(nav.getByRole("link", { name: /harness/i })).toHaveAttribute("href", "#/harness");
    await expect(nav.getByRole("link", { name: /reference/i })).toHaveAttribute(
      "href",
      "#/reference",
    );
  });

  test("navigates to the reference gallery and back", async ({ page }) => {
    await page.goto("/#/harness");
    await page.getByRole("navigation").getByRole("link", { name: /reference/i }).click();
    await expect(page).toHaveURL(/#\/reference$/);
    await expect(
      page.getByRole("heading", { level: 2, name: "Reference renderers" }),
    ).toBeVisible();

    await page.goBack();
    await expect(page.getByRole("heading", { level: 2, name: "Import harness" })).toBeVisible();
  });

  test("shows a not-found message for an unknown hash", async ({ page }) => {
    await page.goto("/#/does-not-exist");
    await expect(page.getByText(/not found/i).first()).toBeVisible();
  });
});
