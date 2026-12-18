import "server-only";
import { supabaseAdmin } from "./supabase/server";
import { publicScheduleItems } from "./portal-schedule";
import type { PortalSettings } from "./portal-settings";
export type { ClientScheduleItem } from "./portal-schedule";
/** Returns only the task fields that are safe to publish to a customer. */
export async function readClientProjectSchedule(
  organizationId: string,
  projectId: string,
  settings: PortalSettings,
) {
  if (!settings.schedule) return [];
  const result = await supabaseAdmin()
    .from("remodel_records")
    .select("kind,data")
    .eq("organization_id", organizationId)
    .eq("project_id", projectId)
    .in("kind", ["task", "scope"])
    .limit(1000);
  if (result.error) throw result.error;
  return publicScheduleItems(result.data, settings);
}
