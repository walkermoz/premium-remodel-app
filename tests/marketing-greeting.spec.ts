import { expect, test } from "@playwright/test";
import {
  marketingGreeting,
  withMarketingGreeting,
  marketingDeliveryGreeting,
  withoutMarketingGreeting,
} from "../lib/marketing-greeting";

test("unknown people use the company, never the example name or email username", () => {
  for (const contact_name of [
    "",
    "Unknown",
    "N/A",
    "Owner",
    "person@example.com",
  ]) {
    expect(
      marketingGreeting({
        contact_name,
        company_name: "Green Dot Landscapes, LLC",
        email: "krista@green.example",
      }),
    ).toBe("Dear Green Dot Landscapes, LLC,");
  }
  expect(
    marketingGreeting({
      company_name: "ACME",
      contact_name: "Donna",
      greeting_name: "",
    }),
  ).toBe("Dear ACME,");
  expect(marketingGreeting({ email: "krista@example.com" })).toBe("Dear team,");
});

test("explicit recipient fields support common CSV headings, accents and multiple people", () => {
  expect(
    marketingGreeting({
      contact_name: "Taylor Brady",
      company_name: "Highlands Roofing",
    }),
  ).toBe("Dear Taylor Brady,");
  expect(marketingGreeting({ "Contact Name": "José Núñez" })).toBe(
    "Dear José Núñez,",
  );
  expect(marketingGreeting({ first_name: "Alex", last_name: "Chen" })).toBe(
    "Dear Alex Chen,",
  );
  expect(marketingGreeting({ contact_name: "Tim Walker; P.D. Ross" })).toBe(
    "Dear Tim Walker and P.D. Ross,",
  );
  expect(
    marketingGreeting({ contact_name: "Donna", greeting_name: "Mike Kivitz" }),
  ).toBe("Dear Mike Kivitz,");
  expect(marketingGreeting({ company_name: "A\nB" })).toBe("Dear A B,");
});

test("generated and reviewed messages replace wrong greetings without changing the message or closing", () => {
  const fields = { company_name: "Green Dot Landscapes, LLC" };
  const body = "Could we connect next week?\n\nThanks,\nMatthew Magner";
  for (const opening of [
    "Hi Krista,\n\n",
    "Dear Jack:\n\n",
    "Hello!\n\n",
    "Hey Krista, ",
    "Hi Krista,\n\nHello Jack,\n\n",
    "",
  ]) {
    const fixed = withMarketingGreeting(opening + body, fields);
    expect(fixed).toBe("Dear Green Dot Landscapes, LLC,\n\n" + body);
    expect(withMarketingGreeting(fixed, fields)).toBe(fixed);
  }
  expect(withoutMarketingGreeting("Hey Krista,\n\nCampaign example.")).toBe(
    "Campaign example.",
  );
});

test("old unsent individual previews are protected and attempted emails and bulk mail stay accurate", () => {
  const original = "Hi Krista,\n\nA saved email.";
  const fields = { company_name: "ACME" };
  for (const state of ["ready", "pending", "needs_generation"]) {
    expect(
      marketingDeliveryGreeting(original, fields, "individual", state),
    ).toBe("Dear ACME,\n\nA saved email.");
  }
  for (const state of ["sent", "sending", "failed", "unknown"]) {
    expect(
      marketingDeliveryGreeting(original, fields, "individual", state),
    ).toBe(original);
  }
  expect(marketingDeliveryGreeting(original, fields, "bulk", "pending")).toBe(
    original,
  );
});

test("an inline greeting never removes the following sentence, including an exclamation", () => {
  const fields = { company_name: "ACME, Inc." };
  for (const sentence of [
    "I'd love to connect!",
    "Could we connect?",
    "I can help with kitchens, bathrooms and more.",
  ]) {
    expect(
      withMarketingGreeting(
        `Hi Krista, ${sentence}\n\nThanks,\nMatthew`,
        fields,
      ),
    ).toBe(`Dear ACME, Inc.,\n\n${sentence}\n\nThanks,\nMatthew`);
  }
  const greeting = "Dear ACME, Inc.,\n\nCould we connect?";
  expect(withMarketingGreeting(greeting, fields)).toBe(greeting);
  const complex = { company_name: "Smith, Jones and Associates" };
  const message = "Dear Smith, Jones and Associates,\n\nCould we connect?";
  expect(withMarketingGreeting(message, complex)).toBe(message);
});
