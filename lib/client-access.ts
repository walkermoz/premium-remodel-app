import "server-only";

import { createClientEmailToken } from "./client-portal";
import { isValidClientQuoteSnapshot } from "./client-quote";
import { supabaseAdmin } from "./supabase/server";
import type { Quote, ScopeItem } from "./types";

export type ClientEmailQuote = {
  id: string;
  quote: Quote;
  items: ScopeItem[];
  url: string;
};

/** Finds a project-first entry point for email sign-in, with quotes as fallback. */
export async function clientPortalEntriesForEmail(
  organizationId: string,
  email: string,
  origin: string,
  issuedAt = Date.now(),
) {
  const normalized = email.trim().toLowerCase();
  const admin = supabaseAdmin();
  const linksResult = await admin
    .from("remodel_client_links")
    .select("id,project_id,created_at")
    .eq("organization_id", organizationId)
    .eq("kind", "project")
    .is("revoked_at", null)
    .order("created_at", { ascending: false })
    .limit(200);
  if (linksResult.error) throw linksResult.error;
  if (linksResult.data.length) {
    const recordsResult = await admin
      .from("remodel_records")
      .select("id,kind,data")
      .eq("organization_id", organizationId)
      .in(
        "id",
        linksResult.data.map((link) => link.project_id),
      );
    if (recordsResult.error) throw recordsResult.error;
    const records = new Map(
      recordsResult.data.map((record) => [record.id, record]),
    );
    const projectEntries = linksResult.data.flatMap((link) => {
      const record = records.get(link.project_id);
      if (record?.kind !== "project") return [];
      const project = record.data as Quote;
      if (project.clientEmail?.trim().toLowerCase() !== normalized) return [];
      return [
        {
          id: link.id,
          quote: project,
          items: [] as ScopeItem[],
          url: `${origin}/client/${createClientEmailToken(link.id, normalized, issuedAt)}/quote`,
        },
      ];
    });
    if (projectEntries.length) return projectEntries;
  }
  return clientQuotesForEmail(organizationId, email, origin, issuedAt);
}

/** Only active quotes currently addressed to this email can be reissued. */
export async function clientQuotesForEmail(
  organizationId: string,
  email: string,
  origin: string,
  issuedAt = Date.now(),
) {
  const normalized = email.trim().toLowerCase();
  const admin = supabaseAdmin();
  const matches: Array<{
    id: string;
    projectId: string;
    quote: Quote;
    items: ScopeItem[];
  }> = [];
  for (let start = 0; ; start += 200) {
    const { data, error } = await admin
      .from("remodel_client_links")
      .select("id,project_id,quote_snapshot")
      .eq("organization_id", organizationId)
      .eq("kind", "quote")
      .is("revoked_at", null)
      .order("created_at", { ascending: false })
      .range(start, start + 199);
    if (error) throw error;
    for (const link of data) {
      if (!isValidClientQuoteSnapshot(link.quote_snapshot)) continue;
      const snapshot = link.quote_snapshot as {
        quote: Quote;
        items: ScopeItem[];
      };
      if (
        snapshot.quote.id !== link.project_id ||
        snapshot.items.some((item) => item.projectId !== link.project_id)
      )
        continue;
      if (snapshot.quote.clientEmail?.trim().toLowerCase() !== normalized)
        continue;
      matches.push({
        id: link.id,
        projectId: link.project_id,
        quote: snapshot.quote,
        items: snapshot.items,
      });
    }
    if (data.length < 200) break;
  }
  if (!matches.length) return [] satisfies ClientEmailQuote[];

  const validRecords = new Map<string, Quote>();
  const liveProjectIds = new Set<string>();
  for (let start = 0; start < matches.length; start += 200) {
    const ids = matches.slice(start, start + 200).map((link) => link.projectId);
    const { data, error } = await admin
      .from("remodel_records")
      .select("id,kind,data")
      .eq("organization_id", organizationId)
      .in("id", ids);
    if (error) throw error;
    for (const record of data) {
      const current = record.data as Quote;
      if (
        current.clientEmail?.trim().toLowerCase() === normalized &&
        ((record.kind === "quote" &&
          (current.status === "Sent" || current.status === "Accepted")) ||
          (record.kind === "project" && Boolean(current.quoteAcceptedAt)))
      ) {
        validRecords.set(record.id, current);
        if (record.kind === "project") liveProjectIds.add(record.id);
      }
    }
  }
  // Legacy quote links can belong to a project; list its live scope, too.
  const liveProjectScope = new Map<string, ScopeItem[]>();
  for (const id of liveProjectIds) {
    const { data, error } = await admin
      .from("remodel_records")
      .select("data")
      .eq("organization_id", organizationId)
      .eq("project_id", id)
      .eq("kind", "scope")
      .limit(501);
    if (error) throw error;
    if (data.length > 500)
      throw new Error(
        "This project has too many scope items for the customer portal.",
      );
    liveProjectScope.set(
      id,
      data.map((row) => row.data as ScopeItem),
    );
  }
  return matches
    .filter((link) => validRecords.has(link.projectId))
    .sort((a, b) =>
      (b.quote.quoteSentAt || b.quote.updatedAt).localeCompare(
        a.quote.quoteSentAt || a.quote.updatedAt,
      ),
    )
    .map((link) => ({
      id: link.id,
      quote: {
        ...(liveProjectIds.has(link.projectId)
          ? validRecords.get(link.projectId)!
          : link.quote),
        quoteAcceptedAt: validRecords.get(link.projectId)?.quoteAcceptedAt,
        quoteSentAt:
          validRecords.get(link.projectId)?.quoteSentAt ||
          link.quote.quoteSentAt,
      },
      items: liveProjectScope.get(link.projectId) || link.items,
      url: `${origin}/client/${createClientEmailToken(link.id, normalized, issuedAt)}/quote`,
    }));
}
