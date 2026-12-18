import { z } from "zod";

/** Explicit customer-facing allowlist. New staff fields must never be added here. */
export const clientQuoteRecordSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  client: z.string(),
  clientEmail: z.union([z.email(), z.literal("")]).optional(),
  address: z.string(),
  category: z.string(),
  status: z.string(),
  quoteNumber: z.string().optional(),
  revisedDate: z.string().optional(),
  clientPhone: z.string().optional(),
  preparedBy: z.string().optional(),
  preparedByPhone: z.string().optional(),
  quoteSentAt: z.string().optional(),
  quoteAcceptedAt: z.string().optional(),
  quoteNotes: z.string().optional(),
  priceDisplay: z.enum(["itemized", "project", "total"]).optional(),
  quotePhotos: z
    .array(
      z.object({
        attachmentId: z.uuid(),
        kind: z.enum(["before", "example", "concept"]),
        caption: z.string().max(120),
      }),
    )
    .max(8)
    .optional(),
  updatedAt: z.string(),
});
