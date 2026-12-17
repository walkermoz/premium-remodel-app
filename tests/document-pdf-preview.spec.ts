import { test, expect } from "@playwright/test";
import { buildSync } from "esbuild";
import { PDFDocument } from "pdf-lib";
import config from "../next.config";

test.use({ channel: "chromium" });

test("paperwork preview loads, retries server and invalid-file failures, and releases old PDFs", async ({
  page,
}) => {
  const script = buildSync({
    stdin: {
      contents: `
        import {createElement} from 'react';
        import {createRoot} from 'react-dom/client';
        import Preview from './components/document-pdf-preview';
        const root = createRoot(document.getElementById('root'));
        window.renderPreview = revision => root.render(createElement(Preview, {
          src: '/preview-fixture.pdf', title: 'MSA preview', revision
        }));
        window.hidePreview = () => root.render(null);
        window.renderPreview(1);
      `,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    bundle: true,
    write: false,
    platform: "browser",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
  }).outputFiles[0].text;
  const pdf = await PDFDocument.create();
  pdf.addPage();
  const bytes = Buffer.from(await pdf.save());
  const headers = Object.fromEntries(
    (
      (await config.headers!()) as {
        source: string;
        headers: { key: string; value: string }[];
      }[]
    )
      .find((entry) => entry.source === "/(.*)")!
      .headers.map((header) => [header.key, header.value]),
  );
  await page.route("**/preview-component", (route) =>
    route.fulfill({
      headers: { ...headers, "Content-Type": "text/html" },
      body: '<div id="root"></div><script src="/preview-component.js"></script>',
    }),
  );
  await page.route("**/preview-component.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: script,
    }),
  );
  let mode: "failed" | "pdf" | "html" = "failed";
  let release: (() => void) | undefined;
  let hold = true;
  await page.route("**/preview-fixture.pdf", async (route) => {
    if (hold)
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    if (mode === "failed")
      return route.fulfill({
        status: 500,
        json: { error: "The PDF could not be generated." },
      });
    if (mode === "html")
      return route.fulfill({
        contentType: "text/html",
        body: "Session expired",
      });
    return route.fulfill({ contentType: "application/pdf", body: bytes });
  });
  const violations: string[] = [];
  page.on("pageerror", (error) => violations.push(error.message));
  page.on("console", (message) => {
    if (
      /Refused to (frame|display|load)|frame-ancestors|X-Frame-Options/.test(
        message.text(),
      )
    )
      violations.push(message.text());
  });
  await page.goto("/preview-component");
  await expect(page.getByRole("status")).toHaveText("Loading document…");
  await expect.poll(() => Boolean(release)).toBe(true);
  hold = false;
  release!();
  await expect(page.getByRole("alert")).toContainText(
    "The PDF could not be generated.",
  );
  await expect(page.locator("iframe")).toHaveCount(0);
  mode = "pdf";
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page.locator('iframe[title="MSA preview"]')).toHaveAttribute(
    "src",
    /^blob:/,
  );
  const originalUrl = await page.locator("iframe").getAttribute("src");
  expect(
    await page.evaluate(
      (url) =>
        fetch(url!)
          .then((r) => r.text())
          .then((text) => text.startsWith("%PDF-")),
      originalUrl,
    ),
  ).toBe(true);

  mode = "html";
  await page.evaluate(() =>
    (
      window as unknown as { renderPreview: (revision: number) => void }
    ).renderPreview(2),
  );
  await expect(page.getByRole("alert")).toContainText(
    "The document could not be previewed.",
  );
  await expect(page.locator("iframe")).toHaveCount(0);
  expect(
    await page.evaluate(
      (url) =>
        fetch(url!).then(
          () => false,
          () => true,
        ),
      originalUrl,
    ),
  ).toBe(true);
  mode = "pdf";
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page.locator("iframe")).toHaveAttribute("src", /^blob:/);
  const replacementUrl = await page.locator("iframe").getAttribute("src");
  expect(replacementUrl).not.toBe(originalUrl);
  await page.evaluate(() =>
    (window as unknown as { hidePreview: () => void }).hidePreview(),
  );
  await expect(page.locator("iframe")).toHaveCount(0);
  expect(
    await page.evaluate(
      (url) =>
        fetch(url!).then(
          () => false,
          () => true,
        ),
      replacementUrl,
    ),
  ).toBe(true);
  expect(violations).toEqual([]);
});
