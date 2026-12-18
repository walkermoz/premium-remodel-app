import { z } from "zod";
import {
  apiError,
  appOrigin,
  checkOrigin,
  HttpError,
  limitAttempts,
} from "@/lib/auth";
import { clientPortalEntriesForEmail } from "@/lib/client-access";
import { sendClientAccessEmail } from "@/lib/client-access-email";
import {
  findContactIdForRecipient,
  recordContactCommunication,
} from "@/lib/contact-communications";
import { getBusinessConfigForOrganization } from "@/lib/business-config";
import {
  publicSourceOrganization,
  resolveWebsiteSource,
} from "@/lib/public-sources";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const raw = await request.text();
    if (raw.length > 2_000) throw new HttpError(413, "Request is too large.");
    const input = z
      .object({
        email: z.string(),
        organizationId: z.uuid().optional(),
        sourceId: z.uuid().optional(),
      })
      .parse(JSON.parse(raw));
    const email = z.email().max(320).parse(input.email.trim().toLowerCase());
    const ip = (
      request.headers.get("x-vercel-forwarded-for") ||
      request.headers.get("x-forwarded-for") ||
      "unknown"
    )
      .split(",")[0]
      .trim()
      .slice(0, 80);
    await limitAttempts(`client-access-ip:${ip}`, 10);
    const organizationId = input.sourceId
      ? await publicSourceOrganization(input.sourceId)
      : input.organizationId ||
        (await resolveWebsiteSource(new URL(request.url).origin))
          ?.organization_id;
    if (!organizationId)
      return Response.json(
        { sent: true },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    await limitAttempts(`client-access-email:${organizationId}:${email}`, 3);
    const matches = await clientPortalEntriesForEmail(
      organizationId,
      email,
      appOrigin(request),
    );
    if (matches.length) {
      try {
        const business = await getBusinessConfigForOrganization(organizationId);
        const {messageId,subject,body} = await sendClientAccessEmail({
          business,
          organizationId,
          email,
          url: matches[0].url,
        });
        try {
          const contactId = await findContactIdForRecipient({
            organizationId,
            channel: "email",
            recipient: email,
            preferredContactId: matches[0].quote.contactId,
          });
          if (contactId)
            await recordContactCommunication({
              organizationId,
              contactId,
              channel: "email",
              recipient: email,
              subject,
              body:body+"\n\n[Secure client portal link]",
              relatedKind: "client_portal",
              relatedId: matches[0].quote.id,
              providerId: messageId || undefined,
              dedupeKey: messageId
                ? `gmail:${messageId}`
                : `client-access:${matches[0].id}:${Date.now()}`,
              sentAt: new Date().toISOString(),
            });
        } catch {
          console.error("Could not record the client access communication.");
        }
      } catch {
        // The response must not reveal whether this email has a client portal.
        console.error("Client access email delivery failed.");
      }
    }
    return Response.json(
      { sent: true },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return apiError(error);
  }
}
