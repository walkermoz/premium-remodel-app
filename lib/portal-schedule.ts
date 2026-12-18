import { z } from "zod";
import { isActiveScopeItem } from "./scope-archive";
import { publishScheduleRow, type PortalSettings } from "./portal-settings";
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

export function publicScheduleItems(
  rows: { kind: string; data: Record<string, unknown> }[],
  settings: PortalSettings,
) {
  return rows
    .filter(
      (row) =>
        publishScheduleRow(settings, row.kind, row.data?.customerVisible) &&
        (row.kind !== "scope" || isActiveScopeItem(row.data || {})),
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
    .map((item) =>
      settings.descriptions ? item.data : { ...item.data, description: "" },
    )
    .sort((a, b) =>
      `${a.dueDate} ${a.startTime || ""} ${a.title}`.localeCompare(
        `${b.dueDate} ${b.startTime || ""} ${b.title}`,
      ),
    );
}
