import { test, expect } from "@playwright/test";
import {
  fetchGmailSignature,
  sanitizeGmailSignature,
  googleMailSignatureScope,
} from "../lib/gmail-signature";
import { marketingRawMessage } from "../lib/marketing-mime";
import { renderMarketingMessage } from "../lib/marketing-message";
import { marketingSignature } from "../lib/marketing-signature";

const gmailHtml = `<table cellpadding="0" cellspacing="0"><tr><td style="border-left:2px solid #82b8e6;padding:5px 0 5px 9px"><div style="font-family:Georgia,serif;font-size:22px;font-weight:bold;color:#2c6fa8">Matthew Magner</div><div style="font-style:italic;font-weight:bold">Owner · Premium Remodel</div><div>Wake County, NC</div><div><a href="mailto:matt@example.com">matt@example.com</a></div><div><a href="https://calendly.com/matt-premiumremodel/15-minute-phone-call-with-matthew">Schedule a 15-minute call</a></div></td></tr></table>`;
const input = {
  sender: "matt@example.com",
  recipient: "client@example.com",
  businessName: "Premium Remodel",
  subject: "A quick introduction",
  body: "Hi Jordan,\n\nWould you like to talk?\n\nThanks,\nMatthew Magner",
  website: "https://premiumremodel.com",
  phone: "9195550100",
  emailFormat: "text" as const,
  logo: new Uint8Array([1, 2]),
  unsubscribeUrl: "https://example.com/unsubscribe",
};

test("only unsent plain emails fetch a live Gmail signature; historical previews use their snapshot", async () => {
  const saved = sanitizeGmailSignature(gmailHtml);
  let calls = 0;
  const load = async () => {
    calls++;
    return { html: "<b>New signature</b>", text: "New signature" };
  };
  for (const state of ["sending", "sent", "failed", "unknown"]) {
    expect(
      await marketingSignature({
        emailFormat: "text",
        state,
        savedHtml: saved.html,
        savedText: saved.text,
        load,
      }),
    ).toEqual(saved);
    expect(
      await marketingSignature({ emailFormat: "text", state, load }),
    ).toEqual({ html: "", text: "" });
  }
  expect(
    await marketingSignature({ emailFormat: "branded", state: "ready", load }),
  ).toBeNull();
  expect(calls).toBe(0);
  expect(
    await marketingSignature({ emailFormat: "text", state: "ready", load }),
  ).toMatchObject({ text: "New signature" });
  expect(calls).toBe(1);
});

test("individual plain emails keep only their approved sign-off while sent previews keep saved signatures", async () => {
  let calls = 0;
  const load = async () => {
    calls++;
    return { html: gmailHtml, text: "Matthew Magner" };
  };
  expect(
    await marketingSignature({
      emailFormat: "text",
      mode: "individual",
      state: "ready",
      load,
    }),
  ).toBeNull();
  expect(calls).toBe(0);
  expect(
    await marketingSignature({
      emailFormat: "text",
      mode: "individual",
      state: "sent",
      savedHtml: gmailHtml,
      savedText: "Matthew Magner",
      load,
    }),
  ).toEqual({ html: gmailHtml, text: "Matthew Magner" });
  expect(calls).toBe(0);
  expect(
    renderMarketingMessage({ ...input, signature: null }).text,
  ).toBe(input.body);
});

test("Gmail signature preserves the approved layout and produces readable text with booking URLs", () => {
  const signature = sanitizeGmailSignature(gmailHtml);
  expect(signature.html).toContain("border-left:2px solid #82b8e6");
  expect(signature.html).toContain("font-family:Georgia,serif");
  expect(signature.text).toContain(
    "Matthew Magner\nOwner · Premium Remodel\nWake County, NC",
  );
  expect(signature.text).toContain(
    "Schedule a 15-minute call (https://calendly.com/",
  );
});

test("untrusted signatures cannot add scripts, forms, handlers, CSS URLs or unsafe links", () => {
  const signature = sanitizeGmailSignature(
    `<div onclick="alert(1)" style="color:#123;position:fixed;background-image:url(https://evil.example);font-family:url(https://evil.example)">Matt &amp; Team</div><script>alert(1)</script><style>body{display:none}</style><iframe src="https://evil.example"></iframe><form><input name="password"></form><a href="javascript:alert(1)">Bad</a><a href="//evil.example">Relative</a><img src="data:image/svg+xml,bad" onerror="alert(1)">`,
  );
  expect(signature.html).not.toMatch(
    /<script|<style|<iframe|<form|<input|onclick|onerror|javascript:|background-image|position:|font-family:|href="\/\/|src="data:/i,
  );
  expect(signature.text).toContain("Matt & Team");
  expect(sanitizeGmailSignature("<div><br></div>")).toEqual({
    html: "",
    text: "",
  });
  expect(() => sanitizeGmailSignature("x".repeat(32001))).toThrow("too large");
});

test("plain preview and MIME preserve the approved closing name before the Gmail signature", () => {
  const signature = sanitizeGmailSignature(gmailHtml);
  const rendered = renderMarketingMessage({ ...input, signature });
  expect(rendered.html.match(/Matthew Magner/g)).toHaveLength(2);
  expect(rendered.text.match(/Matthew Magner/g)).toHaveLength(2);
  expect(rendered.html).toContain("Thanks,\nMatthew Magner</div>");
  expect(rendered.text).toBe(input.body + "\n\n" + signature.text);
  expect(renderMarketingMessage({ ...input, signature }, true)).toEqual(
    rendered,
  );
  expect(renderMarketingMessage(input).text).toBe(input.body);
  expect(
    renderMarketingMessage({ ...input, signature: { html: "", text: "" } })
      .text,
  ).toBe(input.body);
  const raw = Buffer.from(
    marketingRawMessage({ ...input, signature }),
    "base64url",
  ).toString("utf8");
  expect(raw).toContain("multipart/alternative");
  expect(raw).toContain("text/plain");
  expect(raw).toContain("text/html");
  expect(raw).toContain("List-Unsubscribe:");
  expect(raw).not.toContain("image/png");
  const parts = [
    ...raw.matchAll(
      /Content-Transfer-Encoding: base64\r\n\r\n([\s\S]*?)\r\n--/g,
    ),
  ].map((match) =>
    Buffer.from(match[1].replace(/\s/g, ""), "base64").toString("utf8"),
  );
  expect(parts).toEqual([rendered.text, rendered.html]);
  const branded = renderMarketingMessage({
    ...input,
    emailFormat: "branded",
    signature,
  });
  expect(branded.html).not.toContain("Owner · Premium Remodel");
});

test("Gmail signature fetch uses only the selected sender and reports reconnect before sending", async () => {
  expect(googleMailSignatureScope).toContain("gmail.settings.basic");
  const signature = await fetchGmailSignature(
    "access-token",
    "matt@example.com",
    async (url, init) => {
      expect(String(url)).toBe(
        "https://gmail.googleapis.com/gmail/v1/users/me/settings/sendAs/matt%40example.com",
      );
      expect(init?.headers).toEqual({ Authorization: "Bearer access-token" });
      return Response.json({
        sendAsEmail: "matt@example.com",
        signature: gmailHtml,
      });
    },
  );
  expect(signature.text).toContain("Matthew Magner");
  await expect(
    fetchGmailSignature(
      "token",
      "matt@example.com",
      async () => new Response("", { status: 403 }),
    ),
  ).rejects.toMatchObject({
    status: 409,
    message: expect.stringContaining("Reconnect matt@example.com"),
  });
  await expect(
    fetchGmailSignature("token", "matt@example.com", async () =>
      Response.json({
        sendAsEmail: "walker@example.com",
        signature: gmailHtml,
      }),
    ),
  ).rejects.toThrow("selected sender");
  expect(
    await fetchGmailSignature("token", "matt@example.com", async () =>
      Response.json({ sendAsEmail: "matt@example.com", signature: "" }),
    ),
  ).toEqual({ html: "", text: "" });
});
