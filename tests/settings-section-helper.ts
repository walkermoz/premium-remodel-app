import { expect, test, type Page } from "@playwright/test";

export function settingsTestOrigin() {
  return new URL(
    String(test.info().project.use.baseURL || "http://localhost:3100"),
  ).origin;
}

/** Uses the same section choice exposed to desktop and mobile customers. */
export async function selectSettingsSection(page: Page, label: string) {
  const picker = page.locator("#settings-section-select");
  if (await picker.isVisible()) {
    await picker.selectOption({ label });
  } else {
    const navigation = page.getByRole("navigation", {
      name: "Settings sections",
    });
    const button = navigation.getByRole("button", { name: label, exact: true });
    if (!(await button.isVisible())) {
      await navigation.getByText("Advanced", { exact: true }).first().click();
    }
    await button.click();
  }
  await expect(page.locator("#settings-section-heading")).toHaveText(label);
}
