import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { Resolver } from "node:dns/promises";
import { HttpError } from "./auth";
import { supabaseAdmin } from "./supabase/server";
import {
  matchesWebsiteProof,
  normalizeWebsiteOrigin,
  verifiedSourceForOrigin,
  websiteProof,
  type PublicSource,
} from "./public-source-policy";

const columns =
  "id,organization_id,origin,verification_token,verified_at,enabled,legacy_default,legacy_delivery";

export async function listPublicSources(organizationId: string) {
  const result = await supabaseAdmin()
    .from("remodel_public_sources")
    .select(columns)
    .eq("organization_id", organizationId)
    .order("created_at");
  if (result.error) throw result.error;
  return result.data as PublicSource[];
}

export async function createPublicSource(
  organizationId: string,
  profileId: string,
  origin: string,
) {
  let normalized: string;
  try {
    normalized = normalizeWebsiteOrigin(origin);
  } catch (error) {
    throw new HttpError(
      400,
      error instanceof Error ? error.message : "Enter a valid website origin.",
    );
  }
  const result = await supabaseAdmin()
    .from("remodel_public_sources")
    .insert({
      id: randomUUID(),
      organization_id: organizationId,
      origin: normalized,
      verification_token: randomBytes(24).toString("hex"),
      created_by: profileId,
    })
    .select(columns)
    .single();
  if (result.error?.code === "23505")
    throw new HttpError(
      409,
      "This website is already listed for your business.",
    );
  if (result.error) throw result.error;
  return result.data as PublicSource;
}

export async function changePublicSource(
  organizationId: string,
  id: string,
  action: "verify" | "enable" | "disable",
  resolveTxt?: (name: string) => Promise<string[][]>,
) {
  const db = supabaseAdmin();
  const found = await db
    .from("remodel_public_sources")
    .select(columns)
    .eq("organization_id", organizationId)
    .eq("id", id)
    .maybeSingle();
  if (found.error) throw found.error;
  const source = found.data as PublicSource | null;
  if (!source) throw new HttpError(404, "Website connection not found.");
  if (action === "verify") {
    const resolver = new Resolver({ timeout: 3000, tries: 1 });
    let records: string[][] = [];
    try {
      records = await (resolveTxt || resolver.resolveTxt.bind(resolver))(
        websiteProof(source).name,
      );
    } catch {
      throw new HttpError(
        409,
        "DNS proof was not found yet. Check the TXT record and try again after DNS updates.",
      );
    }
    if (!matchesWebsiteProof(source, records))
      throw new HttpError(
        409,
        "DNS proof does not match this website connection.",
      );
  }
  if (action === "enable" && !source.verified_at)
    throw new HttpError(409, "Verify website ownership before enabling it.");
  const result = await db
    .from("remodel_public_sources")
    .update(
      action === "verify"
        ? { verified_at: new Date().toISOString(), enabled: true }
        : { enabled: action === "enable" },
    )
    .eq("organization_id", organizationId)
    .eq("id", id)
    .select(columns)
    .single();
  if (result.error) throw result.error;
  return result.data as PublicSource;
}

export async function resolveWebsiteSource(origin: string, sourceId?: string) {
  if (!origin) return null;
  const query = supabaseAdmin()
    .from("remodel_public_sources")
    .select(columns)
    .eq("origin", origin)
    .eq("enabled", true)
    .not("verified_at", "is", null);
  const result = await (sourceId
    ? query.eq("id", sourceId)
    : query.eq("legacy_default", true));
  if (result.error) throw result.error;
  return verifiedSourceForOrigin(
    result.data as PublicSource[],
    origin,
    sourceId,
  );
}

export async function publicSourceOrganization(sourceId: string) {
  const result = await supabaseAdmin()
    .from("remodel_public_sources")
    .select("organization_id")
    .eq("id", sourceId)
    .eq("enabled", true)
    .not("verified_at", "is", null)
    .maybeSingle();
  if (result.error) throw result.error;
  return result.data?.organization_id as string | undefined;
}
