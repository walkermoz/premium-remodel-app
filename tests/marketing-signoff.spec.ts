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

test("a copied business footer and second closing are removed from unsent drafts", () => {
  const message =
    "Dear Brown Brothers Plumbing & Heating,\n\nWould you be open to a quick call next week? Let me know what works for you.";
  const draft = `${message}\n\nThanks,\n\nMatthew Magner\nPremium Remodel\n(919) 454-4012\nhttps://premiumremodel.com\n\nThanks,\nMatthew Magner`;
  const expected = `${message}\n\nThanks,\nMatthew Magner`;
  expect(
    generatedMarketingClosing(draft, "Matthew Magner", "Premium Remodel"),
  ).toBe(expected);
  expect(
    addMarketingSenderName(draft, "Matthew Magner", "Premium Remodel"),
  ).toBe(expected);
  expect(
    addMarketingSenderName(expected, "Matthew Magner", "Premium Remodel"),
  ).toBe(expected);
  expect(
    generatedMarketingClosing(
      "Hi there.\n\nThanks,\nSam\nPlumbing Doctor\n919-555-1000\nhttps://plumbingdoctor.com",
      "Sam",
      "Plumbing Doctor",
    ),
  ).toBe("Hi there.\n\nThanks,\nSam");
  expect(
    addMarketingSenderName(
      `${message}\n\nThanks,\nMatt Magner\n\nPremium Remodel\n(919) 454-4012\nhttps://premiumremodel.com\n\nThanks,\nMatthew Magner`,
      "Matthew Magner",
      "Premium Remodel",
    ),
  ).toBe(expected);
  expect(
    generatedMarketingClosing(
      `${message}\n\nPremium Remodel\n(919) 454-4012\nhttps://premiumremodel.com`,
      "Matthew Magner",
      "Premium Remodel",
    ),
  ).toBe(expected);
  expect(
    generatedMarketingClosing(
      `${message}\n\nThanks,\nMatt Magner\n\nPremium Remodel\nPhone: (919) 454-4012\nWebsite: https://premiumremodel.com\n\nThanks,\nMatthew Magner`,
      "Matthew Magner",
      "Premium Remodel",
    ),
  ).toBe(expected);
});
