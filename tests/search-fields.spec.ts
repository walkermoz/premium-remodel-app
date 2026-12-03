import { test, expect } from "@playwright/test";

test("decorated search fields have one frame before and during focus in both themes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  for (const target of [
    { url: "/demo?view=Automation", shell: ".workflow-search" },
    { url: "/demo?view=Price%20book", shell: ".pricebook-search" },
    { url: "/demo?view=Upcoming", shell: ".upcoming-search" },
    {
      url: "/demo?view=Projects&project=p1&tab=Activity",
      shell: ".activity-search",
    },
  ]) {
    await page.goto(target.url);
    const shell = page.locator(target.shell).first();
    const input = shell.locator("input");
    await expect(input).toBeVisible();
    for (const dark of [false, true]) {
      const toggle = page.getByRole("button", {
        name: dark ? "Switch to dark mode" : "Switch to light mode",
        exact: true,
      });
      if (await toggle.count()) await toggle.click();
      await input.fill("sample search");
      await expect(input).toHaveValue("sample search");
      const styles = await input.evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          border: style.borderTopWidth,
          shadow: style.boxShadow,
          background: style.backgroundColor,
          padding: style.paddingLeft,
          height: element.getBoundingClientRect().height,
        };
      });
      expect(styles.border).toBe("0px");
      expect(styles.shadow).toBe("none");
      expect(styles.background).toBe("rgba(0, 0, 0, 0)");
      expect(styles.padding).toBe("0px");
      expect(styles.height).toBe(target.shell === ".workflow-search" ? 34 : 40);
      expect(
        await shell.evaluate(
          (element) => getComputedStyle(element).borderTopWidth,
        ),
      ).toBe("1px");
      await input.fill("");
      await input.press("Tab");
      expect(
        await input.evaluate(
          (element) => getComputedStyle(element).borderTopWidth,
        ),
      ).toBe("0px");
      if (target.shell === ".workflow-search" && dark)
        await shell.screenshot({ path: ".local/workflow-search-fixed.png" });
    }
  }
});
