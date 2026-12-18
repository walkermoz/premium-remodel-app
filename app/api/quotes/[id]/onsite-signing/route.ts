import { z } from "zod";
import { requirePremiumAgreement } from "@/lib/agreements";
import {
  apiError,
  appOrigin,
  checkOrigin,
  HttpError,
  limitAttempts,
  requireUser,
} from "@/lib/auth";
import { createClientEmailToken } from "@/lib/client-portal";
import { ensureEmailedQuoteLink } from "@/lib/client-quote-link";
import { readClientQuoteSource } from "@/lib/client-quote";
import { getBusinessConfig } from "@/lib/business-config";
import { quotePaymentTerms } from "@/lib/quote-pdf";
import { cancellationDeadline, easternDate } from "@/lib/msa-contract";
import { preparedMsaMatchesQuote } from "@/lib/msa-quote-match";
import { findRecord, getWorkspace, updateRecord } from "@/lib/repository";
import type { Quote } from "@/lib/types";
import { requireWorkspaceTabs } from "@/lib/workspace-tab-access-server";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    checkOrigin(request);
    const user = await requireUser();
    await requireWorkspaceTabs(user, "Quotes");
    requirePremiumAgreement(user.organizationId);
    if (user.group === "doorknocker")
      throw new HttpError(403, "This account cannot start on-site signing.");
    const { id } = await params;
    if (!z.uuid().safeParse(id).success)
      throw new HttpError(400, "Choose a valid quote.");
    await limitAttempts(`onsite-signing:${user.id}:${id}`, 12);
    const quote = (await findRecord(user, id, "quote")) as Quote | null;
    if (!quote) throw new HttpError(404, "Quote not found.");
    const quoteAlreadySigned =
      quote.status === "Accepted" && Boolean(quote.quoteAcceptance);
    if (
      quote.status !== "Draft" &&
      quote.status !== "Sent" &&
      !quoteAlreadySigned
    )
      throw new HttpError(409, "This quote is not available for signing.");
    if (!quote.clientEmail)
      throw new HttpError(400, "Add the client's email to the quote first.");
    const workspace = await getWorkspace(user);
    if (!preparedMsaMatchesQuote(quote, workspace.scope))
      throw new HttpError(
        409,
        "Sign and prepare an MSA matching this quote before starting on-site signing.",
      );
    if (quote.msaAgreement?.status === "signed")
      throw new HttpError(
        409,
        "The quote and service agreement are already signed.",
      );
    const now = new Date().toISOString();
    const linkId = await ensureEmailedQuoteLink(
      user,
      quote,
      workspace.scope,
      now,
    );
    if (
      quote.status !== "Sent" ||
      !quote.quoteSentAt ||
      !quote.quoteOnsiteAt ||
      (quoteAlreadySigned && quote.msaAgreement?.status === "prepared")
    )
      await updateRecord(
        user,
        quote,
        {
          ...quote,
          status: quoteAlreadySigned ? "Accepted" : "Sent",
          quoteSentAt: quote.quoteSentAt || now,
          quoteOnsiteAt: now,
          msaAgreement:
            quoteAlreadySigned && quote.msaAgreement?.status === "prepared"
              ? {
                  ...quote.msaAgreement,
                  status: "sent" as const,
                  sentAt: now,
                }
              : quote.msaAgreement,
        },
        quote.updatedAt,
      );
    const token = createClientEmailToken(linkId, quote.clientEmail);
    // The signing form must use the private document revision's timestamp,
    // not the live record changed by opening this signing session.
    const source = await readClientQuoteSource(token, { recordView: false });
    if (!source) throw new HttpError(409, "Refresh the quote before signing.");
    const onsitePath = quoteAlreadySigned ? "?view=msa&onsite=1" : "?onsite=1";
    const transactionDate = easternDate(new Date());
    const business = await getBusinessConfig(user);
    return Response.json(
      {
        url: `${appOrigin(request)}/client/${token}/quote${onsitePath}`,
        transactionDate,
        cancellationDeadline: cancellationDeadline(transactionDate),
        quoteUpdatedAt: source.pdfQuote.updatedAt,
        paymentTerms: quotePaymentTerms(
          source.pdfQuote,
          business.quotePreferences.paymentTerms,
        ),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return apiError(error);
  }
}
