import { selectSettingsSection } from "./settings-section-helper";
import { expect, test } from "@playwright/test";
import { expectCheckboxRows } from "./checkbox-layout-assertions";

test("checkboxes keep compact inline labels across settings, themes and mobile", async ({
  page,
}) => {
  await page.goto("/demo?view=Settings");
  await selectSettingsSection(page, "Enabled features");
  const boxes = page.locator('.business-module-option input[type="checkbox"]');
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const theme of ["light", "dark"]) {
      await page.evaluate((theme) => {
        document.documentElement.dataset.theme = theme;
      }, theme);
      await expectCheckboxRows(boxes);
    }
  }
  const payments = page.getByLabel(/Payments/);
  await payments.focus();
  await expect(payments).toBeFocused();
  await payments.press("Space");
  await expect(payments).not.toBeChecked();
  await expectCheckboxRows(boxes);
  await payments.press("Space");
  await expect(payments).toBeChecked();
});
