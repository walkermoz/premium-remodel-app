import { test, expect } from "@playwright/test";
import {
  signatureValueComplete,
  signerNamesMatch,
} from "@/lib/signature-validation";
import type { SignatureStroke } from "@/lib/types";

const strokes: SignatureStroke[] = [
  [
    [0.1, 0.5],
    [0.9, 0.5],
  ],
];
test("signer matching permits whitespace and Unicode representation differences but keeps identity checks", () => {
  expect(signerNamesMatch("  Taylor Customer ", "Taylor\u00a0  Customer")).toBe(
    true,
  );
  expect(signerNamesMatch("Jos\u00e9 Customer", "Jose\u0301 Customer")).toBe(
    true,
  );
  expect(signerNamesMatch("Another Customer", "Taylor Customer")).toBe(false);
});
test("signature controls use the server's stroke constraints", () => {
  const signature = {
    signedName: "Taylor Customer",
    signatureMethod: "drawn" as const,
    signatureStrokes: strokes,
  };
  expect(signatureValueComplete(signature)).toBe(true);
  expect(
    signatureValueComplete({
      ...signature,
      signatureStrokes: [
        [
          [0, 0],
          [0.001, 0.001],
        ],
      ],
    }),
  ).toBe(false);
  expect(
    signatureValueComplete({
      ...signature,
      signatureStrokes: Array.from({ length: 41 }, () => strokes[0]),
    }),
  ).toBe(false);
  expect(signatureValueComplete({ ...signature, signatureStrokes: [] })).toBe(
    false,
  );
});
test("document name limits align with the corresponding signing endpoint", () => {
  const signature = {
    signedName: "A",
    signatureMethod: "typed" as const,
    signatureStrokes: strokes,
  };
  expect(signatureValueComplete(signature, { minNameLength: 1 })).toBe(true);
  expect(
    signatureValueComplete(
      { ...signature, signedName: " " },
      { minNameLength: 1 },
    ),
  ).toBe(false);
  expect(
    signatureValueComplete(
      { ...signature, signedName: "A".repeat(201) },
      { minNameLength: 1 },
    ),
  ).toBe(false);
  expect(
    signatureValueComplete(
      { ...signature, signedName: "A".repeat(101) },
      { maxNameLength: 100 },
    ),
  ).toBe(false);
});
