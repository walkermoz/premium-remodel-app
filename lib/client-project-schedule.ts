import "server-only";

import { z } from "zod";
import { supabaseAdmin } from "./supabase/server";
import { isActiveScopeItem } from "./scope-archive";

const optionalTimeSchema = z.preprocess(
  (value) => (value === "" || value === null ? undefined : value),
  z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .optional(),
);

const clientScheduleItemSchema = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1),
  description: z.string().optional().default(""),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  startTime: optionalTimeSchema,
  endTime: optionalTimeSchema,
  workType: z
    .enum(["Task", "Inspection", "Delivery", "Contractor visit"])
    .default("Task"),
  status: z.enum(["To do", "In progress", "Done"]),
});

export type ClientScheduleItem = z.infer<typeof clientScheduleItemSchema>;

/** Returns only the task fields that are safe to publish to a customer. */
export async function readClientProjectSchedule(
  organizationId: string,
  projectId: string,
) {
  const result = await supabaseAdmin()
    .from("remodel_records")
    .select("kind,data")
    .eq("organization_id", organizationId)
    .eq("project_id", projectId)
    .in("kind", ["task", "scope"])
    .limit(1000);
  if (result.error) throw result.error;
  return result.data
    .filter(
      (row) =>
        row.kind !== "scope" ||
        (isActiveScopeItem(row.data || {}) &&
          row.data?.customerVisible !== false),
    )
    .map((row) =>
      clientScheduleItemSchema.safeParse(
        row.kind === "scope"
          ? {
              id: row.data?.id,
              title: row.data?.title,
              description: row.data?.details || "",
              dueDate: row.data?.dueDate,
              endDate: row.data?.endDate || undefined,
              status: row.data?.status,
              workType: "Task",
            }
          : row.data,
      ),
    )
    .filter((item) => item.success)
    .map((item) => item.data)
    .sort((a, b) =>
      `${a.dueDate} ${a.startTime || ""} ${a.title}`.localeCompare(
        `${b.dueDate} ${b.startTime || ""} ${b.title}`,
      ),
    );
}
