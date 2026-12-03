import { expect, test } from "@playwright/test";
import { addMarketingSenderName } from "@/lib/marketing-signoff";

test("marketing sender name follows the draft's closing line", () => {
  expect(addMarketingSenderName("Talk soon.\n\nThanks,", "Matt Magner")).toBe(
    "Talk soon.\n\nThanks,\nMatt Magner",
  );
  expect(addMarketingSenderName("Talk soon.", "Matt Magner")).toBe(
    "Talk soon.\n\nBest regards,\nMatt Magner",
  );
  expect(addMarketingSenderName("Talk soon.\n\nFrom,", "Matt Magner")).toBe(
    "Talk soon.\n\nFrom,\nMatt Magner",
  );
  expect(
    addMarketingSenderName("Talk soon.\n\nBest regards,\nMatt Magner", "Matt Magner"),
  ).toBe("Talk soon.\n\nBest regards,\nMatt Magner");
  expect(
    addMarketingSenderName("Talk soon.\n\nThanks, Matt Magner", "Matt Magner"),
  ).toBe("Talk soon.\n\nThanks, Matt Magner");
  expect(addMarketingSenderName("Talk soon.", null)).toBe("Talk soon.");
});
