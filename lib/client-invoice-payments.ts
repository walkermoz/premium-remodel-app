import "server-only";
import { supabaseAdmin } from "./supabase/server";
import type { Activity } from "./types";

/** Matches dashboard balances, including deposits retained on the source quote. */
export async function receivedProjectPaymentCents(
  organizationId: string,
  projectId: string,
) {
  const admin = supabaseAdmin();
  const parent = await admin
    .from("remodel_records")
    .select("data")
    .eq("organization_id", organizationId)
    .eq("id", projectId)
    .eq("kind", "project")
    .maybeSingle();
  if (parent.error) throw parent.error;
  const ids = [
    ...new Set([
      projectId,
      ...(parent.data?.data.sourceQuoteId
        ? [String(parent.data.data.sourceQuoteId)]
        : []),
    ]),
  ];
  const { data: payments, error } = await admin
    .from("remodel_records")
    .select("data")
    .eq("organization_id", organizationId)
    .in("project_id", ids)
    .eq("kind", "activity")
    .limit(1000);
  if (error) throw error;
  return payments.reduce((sum, row) => {
    const payment = row.data as Activity;
    return payment.activityType === "Payment received"
      ? sum + Math.round((payment.amount || 0) * 100)
      : sum;
  }, 0);
}
