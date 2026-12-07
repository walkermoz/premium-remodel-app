import { expect, test } from "@playwright/test";
import {
  addMarketingSenderName,
  generatedMarketingClosing,
} from "@/lib/marketing-signoff";

test("marketing sender name follows the draft's closing line", () => {
  expect(addMarketingSenderName("Talk soon.\n\nThanks,", "Matt Magner")).toBe(
    "Talk soon.\n\nThanks,\nMatt Magner",
  );
  expect(addMarketingSenderName("Talk soon.", "Matt Magner")).toBe(
    "Talk soon.\n\nThanks,\nMatt Magner",
  );
  expect(addMarketingSenderName("Talk soon.\n\nFrom,", "Matt Magner")).toBe(
    "Talk soon.\n\nFrom,\nMatt Magner",
  );
  expect(
    addMarketingSenderName(
      "Talk soon.\n\nBest regards,\nMatt Magner",
      "Matt Magner",
    ),
  ).toBe("Talk soon.\n\nBest regards,\nMatt Magner");
  expect(
    addMarketingSenderName("Talk soon.\n\nThanks, Matt Magner", "Matt Magner"),
  ).toBe("Talk soon.\n\nThanks,\nMatt Magner");
  expect(addMarketingSenderName("Talk soon.", null)).toBe("Talk soon.");
});

test("blank lines and duplicate closings never add a second sign-off", () => {
  const name = "Matthew Magner";
  for (const ending of [
    "Thanks,\n\nBest Regards,",
    "Thanks,\n\nBest Regards,\nMatthew Magner",
    "Thanks,\r\n\r\nMatthew Magner",
    "Thanks,\n\n",
  ]) {
    const message = addMarketingSenderName(
      `Hi Krista,\n\nCould we connect next week?\n\n${ending}`,
      name,
    );
    expect(message).toBe(
      "Hi Krista,\n\nCould we connect next week?\n\nThanks,\nMatthew Magner",
    );
    expect(addMarketingSenderName(message, name)).toBe(message);
  }
});

test("generated drafts include the sender name and delivery does not duplicate it", () => {
  const body = "Hi Krista,\n\nWould you be open to a quick call next week?";
  for (const ending of [
    "",
    "\n\nBest regards,",
    "\n\nThanks,\n\nBest Regards,\nMatthew Magner",
    "\n\nThanks,\nJordan",
  ]) {
    const generated = generatedMarketingClosing(
      body + ending,
      "Matthew Magner",
    );
    expect(generated).toBe(`${body}\n\nThanks,\nMatthew Magner`);
    expect(addMarketingSenderName(generated, "Matthew Magner")).toBe(
      `${body}\n\nThanks,\nMatthew Magner`,
    );
  }
  expect(generatedMarketingClosing(body, null)).toBe(body);
  expect(
    addMarketingSenderName(`${body}\n\nThanks,\nJordan`, "Matthew Magner"),
  ).toBe(`${body}\n\nThanks,\nJordan`);
});
