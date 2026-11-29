import { signatureStrokesSchema } from "./quote-signature";
import type { SignatureMethod, SignatureStroke } from "./types";

export function signerNamesMatch(actual: string, expected: string) {
  const normalize = (name: string) =>
    name.normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase();
  return normalize(actual) === normalize(expected);
}

export function signatureValueComplete(
  value: {
    signedName: string;
    signatureMethod: SignatureMethod;
    signatureStrokes: SignatureStroke[];
  },
  limits: { minNameLength?: number; maxNameLength?: number } = {},
) {
  const length = value.signedName.trim().length;
  return (
    length >= (limits.minNameLength ?? 2) &&
    length <= (limits.maxNameLength ?? 200) &&
    signatureStrokesSchema.safeParse(value.signatureStrokes).success
  );
}
