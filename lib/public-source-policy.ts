import { isIP } from "node:net";

export type PublicSource = {
  id: string;
  organization_id: string;
  origin: string;
  verification_token: string;
  verified_at: string | null;
  enabled: boolean;
  legacy_default: boolean;
  legacy_delivery: boolean;
};

export function normalizeWebsiteOrigin(value: string) {
  const url = new URL(value.trim());
  const host = url.hostname.toLowerCase();
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    url.search ||
    url.hash ||
    (url.pathname !== "/" && url.pathname !== "") ||
    isIP(host) ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/i.test(
      host,
    ) ||
    host.endsWith(".localhost") ||
    host.endsWith(".local")
  )
    throw new Error(
      "Enter an HTTPS website origin, such as https://example.com, without a path or port.",
    );
  return url.origin;
}

export function websiteProof(
  source: Pick<PublicSource, "id" | "origin" | "verification_token">,
) {
  return {
    name: `_servicebuddy.${new URL(source.origin).hostname}`,
    value: `servicebuddy-source=${source.id}.${source.verification_token}`,
  };
}

export function verifiedSourceForOrigin(
  rows: PublicSource[],
  origin: string,
  sourceId?: string,
) {
  const matches = rows.filter(
    (row) =>
      row.enabled &&
      row.verified_at &&
      row.origin === origin &&
      (sourceId ? row.id === sourceId : row.legacy_default),
  );
  // An ambiguous legacy host must never select an arbitrary company.
  return matches.length === 1 ? matches[0] : null;
}

export function matchesWebsiteProof(
  source: Pick<PublicSource, "id" | "origin" | "verification_token">,
  records: string[][],
) {
  const expected = websiteProof(source).value;
  return records.some((parts) => parts.join("") === expected);
}
