import { expect, test } from "@playwright/test";

test("every available settings editor opens on mobile without a page error", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo?view=Settings");
  const picker = page.getByLabel("Settings section", { exact: true });
  const options = await picker.locator("option").evaluateAll((elements) =>
    elements.map((element) => ({
      id: (element as HTMLOptionElement).value,
      label: element.textContent || "",
    })),
  );
  expect(options.length).toBeGreaterThan(10);
  for (const option of options) {
    await picker.selectOption(option.id);
    await expect(page.locator("#settings-section-heading")).toHaveText(
      option.label,
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      `${option.label} overflows mobile viewport`,
    ).toBe(true);
  }
  expect(errors).toEqual([]);
});

test("settings redesign works inside the workspace on desktop and mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto("/demo?view=Settings#communications");
  await expect(page.locator("#settings-section-heading")).toHaveText(
    "Email & text",
  );
  await expect(page.getByLabel("Default email format")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Save changes", exact: true }),
  ).toBeDisabled();
  await page.screenshot({
    path: "output/settings/desktop.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Switch to dark mode", exact: true })
    .click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.screenshot({
    path: "output/settings/desktop-dark.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .getByLabel("Settings section", { exact: true })
    .selectOption("company");
  await expect(page.getByLabel("Company name", { exact: true })).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page
    .getByLabel("Settings section", { exact: true })
    .selectOption("communications");
  await expect(page.getByLabel("Company signature fallback")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({ path: "output/settings/mobile.png", fullPage: true });
});
