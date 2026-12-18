import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  CalendarDays,
  Check,
  ChevronDown,
  CreditCard,
  Download,
  FileText,
  Inbox,
  Mail,
  Menu,
  Phone,
  Plus,
  ReceiptText,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  readClientQuoteSource,
  type ClientPortalProject,
  type ClientScheduleItem,
  type ClientQuoteView,
} from "@/lib/client-quote";
import {
  createClientWalletFormToken,
  createClientEmailTokenExpiringAt,
  isExpiredClientPortalToken,
  parseClientPortalAccess,
} from "@/lib/client-portal";
import {
  clientQuotesForEmail,
  type ClientEmailQuote,
} from "@/lib/client-access";
import {
  cancellationDeadline,
  easternDate,
  msaPaymentRows,
} from "@/lib/msa-contract";
import {
  organizationStripeEnabled,
  organizationStripePayoutsEnabled,
} from "@/lib/stripe-payments";
import { cache } from "react";
import {
  portalSectionEnabled,
  type PortalSettings,
} from "@/lib/portal-settings";
import type { BusinessConfig } from "@/lib/business-config-schema";
import { supabaseAdmin } from "@/lib/supabase/server";
import MsaDocument from "@/components/msa-document";
import { savedPaymentMethods } from "@/lib/client-wallet";
import { changeOrderTerms, quotePaymentTerms } from "@/lib/quote-pdf";
import {
  customerQuoteSectionName,
  UNGROUPED_SCOPE_PROJECT_ID,
} from "@/lib/scope-projects";
import { appearsOnCustomerQuote } from "@/lib/customer-quote-scope";
import { resolveQuotePriceDisplay } from "@/lib/quote-price-display";
import {
  clientContractInvoice,
  contractInvoiceNumber,
} from "@/lib/client-invoice";
import { receivedProjectPaymentCents } from "@/lib/client-invoice-payments";
import { scopeTotal } from "@/lib/project-finances";
import ClientNewRequestForm from "./client-new-request-form";
import ClientProjectCalendar from "./client-project-calendar";
import CustomerAcceptance from "./customer-acceptance";
import MsaAcceptance from "./msa-acceptance";
import ClientQuoteFlow from "./client-quote-flow";
import { getPublicQuoteFlowInstance } from "@/lib/quote-flow-instances";
import styles from "./quote.module.css";
import { portalPaperwork } from "@/lib/paperwork";
import { groupPaperworkVersions } from "@/lib/paperwork-version-history";
import { readAgreementSigningSession } from "@/lib/agreement-packets";
import AgreementSigningView from "@/app/agreement/[token]/agreement-signing-view";
import PaperworkActionBar from "@/components/paperwork-action-bar";
import { portalPaperworkActions } from "@/lib/paperwork-actions";

export const dynamic = "force-dynamic";
const portalSource = cache((token: string, includeCombinedSchedule: boolean) =>
  readClientQuoteSource(token, { includeCombinedSchedule }),
);

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ projects?: string | string[] }>;
}): Promise<Metadata> {
  const source = await portalSource(
    (await params).token,
    (await searchParams).projects === "all",
  );
  return {
    title: source
      ? source.business.profile.name + " Customer Portal"
      : "Customer Portal",
    description:
      "Review your project details and shared documents in one private place.",
    robots: { index: false, follow: false, noarchive: true },
  };
}

function money(value: number, business: BusinessConfig) {
  return new Intl.NumberFormat(business.regional.locale, {
    style: "currency",
    currency: business.regional.currency,
  }).format(value);
}

function date(value: string | undefined, business: BusinessConfig) {
  if (!value) return "";
  const day = value;
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(day)
    ? new Date(`${day}T00:00:00Z`)
    : new Date(value);
  return Number.isNaN(parsed.valueOf())
    ? ""
    : new Intl.DateTimeFormat(business.regional.locale, {
        month: "long",
        day: "numeric",
        year: "numeric",
        timeZone: /^\d{4}-\d{2}-\d{2}$/.test(day)
          ? "UTC"
          : business.regional.timezone,
      }).format(parsed);
}

type PortalView =
  | "detail"
  | "schedule"
  | "requests"
  | "new-request"
  | "quotes"
  | "invoices"
  | "wallet"
  | "contact"
  | "msa"
  | "paperwork";

function ClientProjectSwitcher({
  projects,
  allProjects,
  hasSchedule,
  className,
}: {
  projects: ClientPortalProject[];
  allProjects: boolean;
  hasSchedule: boolean;
  className: string;
}) {
  if (projects.length < 2) return null;
  const current = projects.find((project) => project.current) || projects[0];
  return (
    <details className={className}>
      <summary>
        <span>
          <small>{allProjects ? "Viewing schedules" : "Current project"}</small>
          <strong>{allProjects ? "All projects" : current.name}</strong>
        </span>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <div className={styles.projectSwitcherPanel}>
        <span className={styles.projectSwitcherLabel}>Your projects</span>
        {projects.map((project) => (
          <a
            key={project.id}
            href={hasSchedule ? `${project.url}?view=schedule` : project.url}
            aria-current={!allProjects && project.current ? "page" : undefined}
          >
            <span>
              <strong>{project.name}</strong>
              <small>{project.address || project.category}</small>
            </span>
            {!allProjects && project.current && (
              <Check size={15} aria-hidden="true" />
            )}
          </a>
        ))}
        {hasSchedule && (
          <a
            href={`${current.url}?view=schedule&projects=all`}
            aria-current={allProjects ? "page" : undefined}
          >
            <span>
              <strong>All projects</strong>
              <small>Combined calendar</small>
            </span>
            {allProjects && <Check size={15} aria-hidden="true" />}
          </a>
        )}
      </div>
    </details>
  );
}

function ClientNavigation({
  quoteUrl,
  view,
  className,
  portal,
  hasMsa,
  hasPaperwork,
  hasWallet,
  hasSchedule,
}: {
  quoteUrl: string;
  view: PortalView;
  className: string;
  portal: PortalSettings;
  hasMsa: boolean;
  hasPaperwork: boolean;
  hasWallet: boolean;
  hasSchedule: boolean;
}) {
  const links = [
    ...(hasSchedule
      ? [{ id: "schedule" as const, label: "Schedule", icon: CalendarDays }]
      : []),
    ...(portal.requests
      ? [{ id: "requests" as const, label: "Requests", icon: Inbox }]
      : []),
    { id: "quotes", label: "Quotes", icon: FileText },
    ...(hasPaperwork
      ? [{ id: "paperwork" as const, label: "Paperwork", icon: FileText }]
      : []),
    ...(hasMsa
      ? [{ id: "msa" as const, label: "Agreement", icon: FileText }]
      : []),
    ...(portal.invoices
      ? [{ id: "invoices" as const, label: "Invoices", icon: ReceiptText }]
      : []),
    ...(hasWallet
      ? [{ id: "wallet" as const, label: "Wallet", icon: CreditCard }]
      : []),
    { id: "contact", label: "Contact us", icon: Phone },
  ] as const;
  return (
    <nav className={className} aria-label="Client navigation">
      {links.map(({ id, label, icon: Icon }) => (
        <a
          key={id}
          href={`${quoteUrl}?view=${id}`}
          aria-current={
            view === id ||
            (view === "new-request" && id === "requests") ||
            (view === "detail" && id === "quotes")
              ? "page"
              : undefined
          }
        >
          <Icon size={18} aria-hidden="true" /> {label}
        </a>
      ))}
    </nav>
  );
}

function ClientPaperworkRow({
  document,
  quoteUrl,
  history = false,
}: {
  document: Awaited<ReturnType<typeof portalPaperwork>>[number];
  quoteUrl: string;
  history?: boolean;
}) {
  const href = `${quoteUrl}?view=paperwork&document=${document.id}`;
  return (
    <article>
      <div>
        <h3>{document.title}</h3>
        <p>
          {history
            ? "Previous version"
            : document.status === "completed"
              ? "Completed"
              : document.recipientComplete
                ? "Your part is complete; another signer is pending"
                : document.canOpen
                  ? "Ready for you"
                  : "Waiting for another signer"}
        </p>
      </div>
      <PaperworkActionBar
        className={styles.paperworkActions}
        buttonClassName={styles.outlineAction}
        primaryClassName={`${styles.outlineAction} ${styles.paperworkPrimary}`}
        actions={portalPaperworkActions({ ...document, history })}
        bindings={{
          preview: { href },
          complete: { href: `${href}#required-signing` },
        }}
      />
    </article>
  );
}

async function ClientSectionView({
  section,
  quoteUrl,
  quoteView,
  contactPhone,
  contactHref,
  token,
  result,
  organizationId,
  emailQuotes,
  business,
  onsite,
  schedule,
  scheduleProjectName,
  projectPortal,
  paperwork,
  documentId,
}: {
  section: Exclude<PortalView, "detail">;
  quoteUrl: string;
  quoteView: ClientQuoteView;
  contactPhone: string;
  contactHref: string;
  token: string;
  result: string;
  organizationId: string;
  emailQuotes: ClientEmailQuote[];
  business: BusinessConfig;
  onsite: boolean;
  schedule: Array<ClientScheduleItem & { projectName?: string }>;
  scheduleProjectName: string;
  projectPortal: boolean;
  paperwork: Awaited<ReturnType<typeof portalPaperwork>>;
  documentId: string;
}) {
  const { quote, total } = quoteView;
  const requestUrl = `${quoteUrl}?view=new-request`;
  if (section === "paperwork") {
    if (documentId) {
      // Resolve the signer only from paperwork authorized by this portal.
      const document = paperwork.find((document) => document.id === documentId);
      if (!document?.canOpen || !document.url) notFound();
      const signingToken = document.url.slice("/agreement/".length);
      const session = await readAgreementSigningSession(signingToken).catch(
        () => null,
      );
      if (!session || session.packetId !== document.id) notFound();
      return (
        <AgreementSigningView
          token={signingToken}
          session={session}
          embedded
          portalReturn={`${quoteUrl}?view=paperwork`}
        />
      );
    }
    const versions = groupPaperworkVersions(paperwork);
    const pending = versions.current.filter(
      (d) => !d.recipientComplete && d.status !== "completed",
    );
    const complete = versions.current.filter(
      (d) => d.recipientComplete || d.status === "completed",
    );
    return (
      <section className={styles.portalPaperwork}>
        <h1>Your paperwork</h1>
        <p>Review, complete and download the documents shared with you.</p>
        {pending.length > 0 && (
          <section>
            <h2>Needs your attention</h2>
            {pending.map((d) => (
              <ClientPaperworkRow key={d.id} document={d} quoteUrl={quoteUrl} />
            ))}
          </section>
        )}
        {complete.length > 0 && (
          <section>
            <h2>Completed Paperwork</h2>
            {complete.map((d) => (
              <ClientPaperworkRow key={d.id} document={d} quoteUrl={quoteUrl} />
            ))}
          </section>
        )}
        {versions.history.length > 0 && (
          <details className={styles.paperworkHistory}>
            <summary>Previous versions ({versions.history.length})</summary>
            {versions.history.map((document) => (
              <ClientPaperworkRow
                key={document.id}
                document={document}
                quoteUrl={quoteUrl}
                history
              />
            ))}
          </details>
        )}
      </section>
    );
  }

  if (section === "msa") {
    const agreement = quoteView.msa;
    if (!agreement || !business.features.agreements)
      return (
        <main className={styles.sectionPage}>
          <h1>Agreement unavailable</h1>
        </main>
      );
    const today = easternDate(new Date());
    const displayedAgreement =
      agreement.status === "sent"
        ? {
            ...agreement,
            transactionDate: today,
            cancellationDeadline: cancellationDeadline(today),
          }
        : agreement;
    let paidCents = 0;
    let cardAvailable =
      business.features.payments &&
      business.quotePreferences.paymentProvider === "stripe" &&
      (await organizationStripeEnabled(organizationId));
    if (agreement.status === "signed") {
      paidCents = await receivedProjectPaymentCents(organizationId, quote.id);
      if (cardAvailable) {
        try {
          cardAvailable =
            await organizationStripePayoutsEnabled(organizationId);
        } catch {
          cardAvailable = false;
        }
      }
    }
    const currentInvoice = clientContractInvoice(
      agreement,
      paidCents,
      projectPortal ? quoteView.total : undefined,
    );
    const depositCents =
      currentInvoice?.depositCents ??
      Math.round(msaPaymentRows(agreement)[0].amount * 100);
    const dueCents =
      currentInvoice?.depositDueCents ?? Math.max(0, depositCents - paidCents);
    return (
      <main className={styles.sectionPage}>
        <h1>Master Services Agreement</h1>
        <p className={styles.sectionIntro}>
          {agreement.status === "signed"
            ? "Your signed agreement and deposit options are below."
            : "Review the full agreement before signing."}
        </p>
        <div
          className={styles.msaDocumentScroll}
          role="region"
          aria-label="Scrollable master services agreement"
          tabIndex={0}
        >
          <MsaDocument
            agreement={displayedAgreement}
            highlightOwnerSignature={onsite && agreement.status === "sent"}
          />
        </div>
        {agreement.status === "sent" && (
          <MsaAcceptance token={token} agreement={displayedAgreement} />
        )}
        {agreement.status === "signed" && (
          <div
            className={styles.walletCard}
            style={{ maxWidth: 850, margin: "24px auto" }}
          >
            <h2>Signed agreement</h2>
            <div className={styles.signedAgreementActions}>
              <a
                className={styles.outlineAction}
                href={`/api/client-quote/${encodeURIComponent(token)}/msa/pdf`}
              >
                <Download size={18} /> Download signed PDF
              </a>
              {business.portal.invoices && (
                <a
                  className={styles.outlineAction}
                  href={`${quoteUrl}?view=invoices`}
                >
                  <ReceiptText size={18} /> View invoice
                </a>
              )}
            </div>
            <h2>Deposit</h2>
            <p>
              {dueCents > 0
                ? `${money(dueCents / 100, business)} remaining toward the ${money(depositCents / 100, business)} deposit.`
                : "Deposit recorded. Thank you."}{" "}
              Work begins after the deposit is received.
            </p>
            {dueCents > 0 && (
              <>
                {cardAvailable ? (
                  <form
                    method="post"
                    action={`/api/client-quote/${encodeURIComponent(token)}/msa/deposit`}
                  >
                    <input
                      type="hidden"
                      name="authenticity"
                      value={createClientWalletFormToken(token)}
                    />
                    <button type="submit" className={styles.outlineAction}>
                      <CreditCard size={18} /> Pay deposit online
                    </button>
                  </form>
                ) : (
                  <p>Online card payment is temporarily unavailable.</p>
                )}
                {business.compliance.checkPayee && (
                  <>
                    <h3>Pay by check</h3>
                    <p>
                      Make the check payable to {business.compliance.checkPayee}
                      .
                      {business.compliance.checkMailingAddress
                        ? " Contact us to arrange delivery, or mail it to " +
                          business.compliance.checkMailingAddress +
                          "."
                        : " Contact us to arrange delivery."}
                      &nbsp;We will record it when received.
                    </p>
                  </>
                )}
              </>
            )}
            {result === "payment-return" && (
              <p role="status">
                If you completed checkout, your payment may take a moment to
                appear. Refresh this page to check.
              </p>
            )}
            {result === "unavailable" && (
              <p role="alert">
                Online payment could not be started. Please try again later or
                contact us.
              </p>
            )}
            {result === "expired" && (
              <p role="alert">
                This payment form expired. Refresh and try again.
              </p>
            )}
          </div>
        )}
      </main>
    );
  }

  if (section === "contact")
    return (
      <main className={styles.sectionPage}>
        <h1>Contact us</h1>
        <div className={styles.contactCard}>
          <h2>Contact details</h2>
          {business.portal.workingHours && (
            <div>
              <strong>Working hours</strong>
              <p style={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>
                {business.portal.workingHours}
              </p>
            </div>
          )}
          {contactPhone && (
            <a href={`tel:${contactPhone.replace(/[^\d+]/g, "")}`}>
              <Phone size={21} aria-hidden="true" /> {contactPhone}
            </a>
          )}
          {business.profile.email && (
            <a href={contactHref}>
              <Mail size={21} aria-hidden="true" />{" "}
              {business.profile.email || "Email us"}
            </a>
          )}
        </div>
      </main>
    );

  if (section === "schedule")
    return (
      <main className={`${styles.sectionPage} ${styles.schedulePage}`}>
        <ClientProjectCalendar
          schedule={schedule}
          locale={business.regional.locale}
          timeZone={business.regional.timezone}
          projectName={scheduleProjectName}
        />
      </main>
    );

  if (section === "requests")
    return (
      <main className={styles.sectionPage}>
        <h1>Your requests</h1>
        <div className={styles.emptyState}>
          <span className={styles.emptyIcon}>
            <Inbox size={30} aria-hidden="true" />
          </span>
          <h2>Get work done</h2>
          <p>Send us a request to fill us in on the details.</p>
          <a className={styles.outlineAction} href={requestUrl}>
            <Plus size={19} aria-hidden="true" /> New request
          </a>
        </div>
      </main>
    );

  if (section === "new-request")
    return (
      <main className={styles.sectionPage}>
        <h1>New request</h1>
        <ClientNewRequestForm
          requestsUrl={`${quoteUrl}?view=requests`}
          portalToken={token}
          businessName={
            business.compliance.smsProgramName || business.profile.name
          }
          privacyUrl={business.compliance.privacyUrl}
          termsUrl={business.compliance.termsUrl}
          smsConsentEnabled={Boolean(
            business.compliance.smsPolicyVersion &&
            business.compliance.privacyUrl &&
            business.compliance.termsUrl,
          )}
        />
      </main>
    );

  if (section === "invoices") {
    const agreement = quoteView.msa;
    if (!agreement || agreement.status !== "signed")
      return (
        <main className={styles.sectionPage}>
          <h1>Your invoices</h1>
          <div className={styles.emptyState}>
            <span className={styles.emptyIcon}>
              <ReceiptText size={30} aria-hidden="true" />
            </span>
            <h2>No invoices are available in this quote link</h2>
            <p>Your contract invoice will appear here after it is signed.</p>
            <a className={styles.outlineAction} href={contactHref}>
              <Mail size={18} aria-hidden="true" /> Email us
            </a>
          </div>
        </main>
      );

    const invoice = clientContractInvoice(
      agreement,
      await receivedProjectPaymentCents(organizationId, quote.id),
      projectPortal ? quoteView.total : undefined,
    )!;
    const invoiceNumber = contractInvoiceNumber(
      agreement,
      quote.quoteNumber,
      quote.id,
    );
    return (
      <main className={styles.sectionPage}>
        <h1>Your invoices</h1>
        <p className={styles.sectionIntro}>
          {projectPortal
            ? "Based on your current project scope and payments received."
            : "This invoice was created automatically from your signed agreement."}
        </p>
        <section
          className={styles.invoice}
          aria-label={`Invoice ${invoiceNumber}`}
        >
          <header className={styles.invoiceHeader}>
            <div>
              <span>Contract invoice</span>
              <h2>{invoiceNumber}</h2>
              <p>
                {quote.name} · Signed{" "}
                {date(agreement.transactionDate, business)}
              </p>
            </div>
            <span
              className={`${styles.invoiceStatus} ${invoice.status === "paid" ? styles.invoicePaid : ""}`}
            >
              {invoice.status === "paid" ? "Paid" : "Open"}
            </span>
          </header>
          <dl className={styles.invoiceAmounts}>
            <div>
              <dt>{projectPortal ? "Project total" : "Contract total"}</dt>
              <dd>{money(invoice.totalCents / 100, business)}</dd>
            </div>
            <div>
              <dt>Payments received</dt>
              <dd>{money(invoice.paidCents / 100, business)}</dd>
            </div>
            <div>
              <dt>Remaining balance</dt>
              <dd>{money(invoice.balanceCents / 100, business)}</dd>
            </div>
          </dl>
          <div className={styles.invoiceDue}>
            <span>Deposit currently due</span>
            <strong>{money(invoice.depositDueCents / 100, business)}</strong>
          </div>
          <footer className={styles.invoiceActions}>
            <a className={styles.outlineAction} href={`${quoteUrl}?view=msa`}>
              <FileText size={18} aria-hidden="true" /> View signed agreement
            </a>
            {invoice.depositDueCents > 0 && (
              <a className={styles.outlineAction} href={`${quoteUrl}?view=msa`}>
                <CreditCard size={18} aria-hidden="true" /> Payment options
              </a>
            )}
          </footer>
        </section>
      </main>
    );
  }

  if (section === "quotes")
    return (
      <main className={styles.sectionPage}>
        <h1>Your quotes</h1>
        {(projectPortal
          ? [
              { id: quote.id, quote, items: [], url: quoteUrl },
              ...emailQuotes.filter((entry) => entry.quote.id !== quote.id),
            ]
          : emailQuotes.length
            ? emailQuotes
            : [{ id: quote.id, quote, items: [], url: quoteUrl }]
        ).map((entry) => {
          const projectScope = projectPortal && entry.quote.id === quote.id;
          const entryApproved =
            projectScope || Boolean(entry.quote.quoteAcceptedAt);
          const entryTotal =
            entry.quote.id === quote.id ? total : scopeTotal(entry.items);
          return (
            <div key={entry.id}>
              <h2
                className={`${styles.quoteGroup} ${entryApproved ? styles.approved : ""}`}
              >
                {projectScope
                  ? "Current project scope"
                  : entryApproved
                    ? "Approved"
                    : "Awaiting response"}
              </h2>
              <a className={styles.quoteCard} href={entry.url}>
                <strong>
                  Quote #
                  {entry.quote.quoteNumber ||
                    entry.quote.id.slice(0, 8).toUpperCase()}
                </strong>
                <span>
                  <CalendarDays size={20} aria-hidden="true" />{" "}
                  {projectScope
                    ? "Active project"
                    : entryApproved
                      ? "Approved"
                      : "Sent"}{" "}
                  {date(
                    entryApproved && !projectScope
                      ? entry.quote.quoteAcceptedAt
                      : entry.quote.quoteSentAt,
                    business,
                  ) ||
                    date(
                      entry.quote.revisedDate || entry.quote.updatedAt,
                      business,
                    )}
                </span>
                <span className={styles.quoteAddress}>
                  {entry.quote.address || "Project address to be confirmed"}
                </span>
                <span className={styles.quoteCardTotal}>
                  <small>Total</small>
                  <b>{money(entryTotal, business)}</b>
                </span>
              </a>
            </div>
          );
        })}
      </main>
    );

  let methods: Awaited<ReturnType<typeof savedPaymentMethods>> = [];
  let methodsUnavailable =
    !business.features.payments ||
    business.quotePreferences.paymentProvider !== "stripe" ||
    !(await organizationStripeEnabled(organizationId));
  if (!methodsUnavailable) {
    try {
      methods = await savedPaymentMethods(token);
    } catch {
      methodsUnavailable = true;
    }
  }
  const walletFormToken = createClientWalletFormToken(token);
  return (
    <main className={styles.sectionPage}>
      <h1>Payment methods</h1>
      <p className={styles.sectionIntro}>
        Add a card or bank account securely with Stripe for future invoices.
        Nothing is charged today.
      </p>
      <div className={styles.walletCard}>
        <h2>Saved payment methods</h2>
        {methodsUnavailable ? (
          <p>
            Payment methods are temporarily unavailable. Please contact us for
            help.
          </p>
        ) : methods.length ? (
          <ul className={styles.savedMethods}>
            {methods.map((method) => (
              <li key={method.id}>
                <CreditCard size={18} aria-hidden="true" /> {method.label}
              </li>
            ))}
          </ul>
        ) : (
          <p>No payment methods saved yet.</p>
        )}
        {result === "unavailable" && (
          <p role="alert" className={styles.walletError}>
            We couldn’t open secure payment setup. Please try again later or
            contact us.
          </p>
        )}
        {result === "expired" && (
          <p role="alert" className={styles.walletError}>
            Please try saving your payment method again.
          </p>
        )}
        {!methodsUnavailable && (
          <div className={styles.walletActions}>
            <form
              method="post"
              action={`/api/client-quote/${encodeURIComponent(token)}/wallet`}
            >
              <input
                type="hidden"
                name="authenticity"
                value={walletFormToken}
              />
              <button type="submit">
                <CreditCard size={18} aria-hidden="true" /> Add payment method
              </button>
            </form>
          </div>
        )}
        <p className={styles.walletNote}>
          You’ll enter your details on Stripe’s secure page. Nothing is charged
          today; we’ll only charge an amount you agree to for future work.
        </p>
      </div>
    </main>
  );
}

export default async function ClientQuotePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{
    view?: string | string[];
    result?: string | string[];
    onsite?: string | string[];
    projects?: string | string[];
    document?: string | string[];
  }>;
}) {
  const [{ token }, query] = await Promise.all([params, searchParams]);
  const requestedAllProjects = query.projects === "all";
  const source = await portalSource(token, requestedAllProjects);
  if (!source) {
    if (isExpiredClientPortalToken(token))
      redirect("/client/sign-in?expired=1");
    notFound();
  }
  // Keep old quote URLs valid while opening the separately created project.
  if (source.currentQuote.linkedProjectId && query.view !== "paperwork") {
    const access = parseClientPortalAccess(token);
    const email = source.currentQuote.clientEmail;
    if (access && email) {
      const link = await supabaseAdmin()
        .from("remodel_client_links")
        .select("id")
        .eq("organization_id", source.organizationId)
        .eq("project_id", source.currentQuote.linkedProjectId)
        .eq("kind", "project")
        .is("revoked_at", null)
        .maybeSingle();
      if (link.error) throw link.error;
      if (link.data)
        redirect(
          `/client/${createClientEmailTokenExpiringAt(link.data.id, email, access.expiresAt)}/quote${typeof query.view === "string" ? `?view=${encodeURIComponent(query.view)}` : ""}`,
        );
    }
  }
  const view = source.view;
  const business = source.business;
  const portal = {
    ...business.portal,
    invoices: business.portal.invoices && business.features.agreements,
  };
  const [paperwork, quoteFlow] = await Promise.all([
    portalPaperwork(token),
    getPublicQuoteFlowInstance(source.organizationId, source.view.quote.id),
  ]);
  const customQuoteFlow = source.projectPortal
    ? null
    : quoteFlow?.portalRenderer === "legacy_quote_portal_v1"
      ? null
      : quoteFlow;
  const walletEnabled =
    portal.wallet &&
    business.features.payments &&
    business.quotePreferences.paymentProvider === "stripe" &&
    (await organizationStripeEnabled(source.organizationId));
  const logoSrc =
    business.profile.logoUrl === "/api/business-logo"
      ? `/api/client-quote/${encodeURIComponent(token)}/logo`
      : business.profile.logoUrl;
  const bannerSrc =
    business.profile.bannerUrl === "/api/business-branding/banner"
      ? `/api/client-quote/${encodeURIComponent(token)}/banner`
      : business.profile.bannerUrl;
  const onsite = query.onsite === "1";
  const hasSchedule = portal.schedule && view.approved;
  const allProjects =
    hasSchedule && requestedAllProjects && source.customerProjects.length > 1;

  const rawSection = typeof query.view === "string" ? query.view : "";
  const section: PortalView =
    portalSectionEnabled(rawSection, portal, view.approved, walletEnabled) &&
    [
      "schedule",
      "requests",
      "new-request",
      "quotes",
      "invoices",
      "wallet",
      "contact",
      "msa",
      "paperwork",
    ].includes(rawSection)
      ? (rawSection as PortalView)
      : source.projectPortal && hasSchedule
        ? "schedule"
        : "detail";
  const { quote, items, total, approved } = view;
  const priceDisplay = resolveQuotePriceDisplay(
    quote,
    business.quotePreferences.showCustomerLineItemPrices,
  );
  const number = quote.quoteNumber || quote.id.slice(0, 8).toUpperCase();
  const quoteUrl = `/client/${encodeURIComponent(token)}/quote`;
  const access = parseClientPortalAccess(token);
  const emailQuotes =
    section === "quotes" &&
    access?.emailTag &&
    access.expiresAt &&
    quote.clientEmail
      ? await clientQuotesForEmail(
          source.organizationId,
          quote.clientEmail,
          "",
          (access.expiresAt - 30 * 24 * 60 * 60) * 1000,
        )
      : [];
  const contactHref = `mailto:${business.profile.email}?subject=${encodeURIComponent(
    source.projectPortal
      ? `Question about ${quote.name}`
      : `Question about ${business.profile.name} Quote #${number}`,
  )}`;
  const contactPhone = quote.preparedByPhone || business.profile.phone;
  const sectionTotals = new Map<string, number>();
  const sections: Array<{
    key: string;
    name: string;
    items: Array<{ item: (typeof items)[number]; striped: boolean }>;
  }> = [];
  items.forEach((item) => {
    const key = item.sectionId?.trim()
      ? `id:${item.sectionId.trim()}`
      : item.sectionName?.trim()
        ? `name:${item.sectionName.trim().toLowerCase()}`
        : "ungrouped";
    sectionTotals.set(key, (sectionTotals.get(key) || 0) + item.estimate);
  });
  items.filter(appearsOnCustomerQuote).forEach((item, index) => {
    const name = customerQuoteSectionName(item.sectionName);
    const key = item.sectionId?.trim()
      ? `id:${item.sectionId.trim()}`
      : item.sectionName?.trim()
        ? `name:${item.sectionName.trim().toLowerCase()}`
        : "ungrouped";
    if (sections.at(-1)?.key !== key) sections.push({ key, name, items: [] });
    sections.at(-1)!.items.push({ item, striped: index % 2 === 1 });
  });

  return (
    <div className={`${styles.page} ${onsite ? styles.onsitePage : ""}`}>
      {onsite && (
        <header className={styles.onsiteHeader}>
          <div>
            {logoSrc ? (
              <img src={logoSrc} alt={business.profile.name} />
            ) : (
              <span className={styles.onsiteMark}>SB</span>
            )}
            <span>
              <strong>On-device signing</strong>
              <small>
                {business.profile.name} · Protected customer handoff
              </small>
            </span>
          </div>
          <div>
            <span className={styles.onsiteBadge}>
              <ShieldCheck size={15} /> Staff workspace hidden
            </span>
            <Link href="/?view=Quotes">
              <X size={16} /> Exit customer signing
            </Link>
          </div>
        </header>
      )}
      <aside
        className={styles.sidebar}
        aria-label={`${business.profile.name} client portal`}
      >
        <div className={styles.sidebarBrand}>
          {logoSrc ? (
            <img src={logoSrc} alt={business.profile.name} />
          ) : (
            <strong>{business.profile.name}</strong>
          )}
        </div>
        <ClientProjectSwitcher
          projects={source.customerProjects}
          allProjects={allProjects}
          hasSchedule={hasSchedule}
          className={styles.projectSwitcher}
        />
        {portal.requests && (
          <a
            className={styles.newRequest}
            href={`${quoteUrl}?view=new-request`}
          >
            <Plus size={18} aria-hidden="true" /> New request
          </a>
        )}
        <ClientNavigation
          quoteUrl={quoteUrl}
          view={section}
          className={styles.sidebarNav}
          hasMsa={business.features.agreements && Boolean(view.msa)}
          hasPaperwork={paperwork.length > 0}
          hasWallet={walletEnabled}
          hasSchedule={hasSchedule}
          portal={portal}
        />
        <div className={styles.sidebarContact}>
          <span>
            Need help with your {source.projectPortal ? "project" : "quote"}?
          </span>
          {contactPhone && (
            <a href={`tel:${contactPhone.replace(/[^\d+]/g, "")}`}>
              <Phone size={15} aria-hidden="true" /> {contactPhone}
            </a>
          )}
          {business.profile.email && (
            <a href={contactHref}>
              <Mail size={15} aria-hidden="true" /> Email us
            </a>
          )}
          <Link href={`/client/sign-in?org=${source.organizationId}`}>
            Sign in on another device
          </Link>
        </div>
        <details className={styles.mobileMenu}>
          <summary>
            <Menu size={18} aria-hidden="true" /> Menu
          </summary>
          <div className={styles.mobileMenuPanel}>
            <ClientProjectSwitcher
              projects={source.customerProjects}
              allProjects={allProjects}
              hasSchedule={hasSchedule}
              className={styles.mobileProjectSwitcher}
            />
            {portal.requests && (
              <a
                className={styles.mobileNewRequest}
                href={`${quoteUrl}?view=new-request`}
              >
                <Plus size={18} aria-hidden="true" /> New request
              </a>
            )}
            <ClientNavigation
              quoteUrl={quoteUrl}
              view={section}
              className={styles.mobileNav}
              hasMsa={business.features.agreements && Boolean(view.msa)}
              hasPaperwork={paperwork.length > 0}
              hasWallet={walletEnabled}
              hasSchedule={hasSchedule}
              portal={portal}
            />
          </div>
        </details>
      </aside>

      <div
        className={`${styles.content} ${section !== "detail" ? styles.sectionContent : ""} ${onsite ? styles.onsiteContent : ""}`}
      >
        {bannerSrc && !onsite && (
          <div className={styles.portalBanner}>
            <img src={bannerSrc} alt="" />
          </div>
        )}
        {section === "detail" ? (
          <>
            <nav className={styles.toolbar} aria-label="Quote actions">
              <div className={styles.toolbarMeta}>
                <span>
                  {business.profile.name}{" "}
                  {source.projectPortal ? "Project" : `Quote #${number}`}
                </span>
                <span className={styles.toolbarStatus}>
                  {source.projectPortal
                    ? "Active project"
                    : approved
                      ? "Signed"
                      : "Awaiting response"}
                </span>
              </div>
              <div className={styles.toolbarActions}>
                <a
                  className={styles.download}
                  href={`/api/client-quote/${encodeURIComponent(token)}/pdf${view.acceptance ? `?signed=${encodeURIComponent(view.acceptance.signedAt)}` : ""}`}
                >
                  <Download size={16} aria-hidden="true" /> Download PDF
                </a>
              </div>
            </nav>

            {customQuoteFlow &&
              customQuoteFlow.definition.stages.length > 0 && (
                <ClientQuoteFlow
                  token={token}
                  initial={customQuoteFlow}
                  onsite={onsite}
                  quoteTotal={total}
                  projectType={quote.category}
                  locale={business.regional.locale}
                  currency={business.regional.currency}
                />
              )}

            <main className={styles.document}>
              <div className={styles.masthead}>
                <p>
                  {business.profile.name.toUpperCase()}&nbsp; | &nbsp;
                  {source.projectPortal ? "PROJECT SCOPE" : "PROJECT QUOTE"}
                </p>
                {logoSrc ? (
                  <img src={logoSrc} alt={business.profile.name} />
                ) : (
                  <strong>{business.profile.name}</strong>
                )}
              </div>

              <header className={styles.titleBlock}>
                <h1>{quote.name}</h1>
                <p>
                  {source.projectPortal ? "Project" : `Quote #${number}`}{" "}
                  <span aria-hidden="true">|</span> Updated{" "}
                  {date(quote.revisedDate || quote.updatedAt, business)}
                </p>
              </header>

              <section className={styles.parties} aria-label="Quote details">
                <div>
                  <h2>Prepared for</h2>
                  <p>{quote.client || "Client"}</p>
                  {quote.clientPhone && <p>{quote.clientPhone}</p>}
                  <small>
                    Prepared by {quote.preparedBy || business.profile.name}
                  </small>
                </div>
                <div>
                  <h2>Project address</h2>
                  {quote.address ? (
                    quote.address
                      .split(",")
                      .map((part) => part.trim())
                      .filter(Boolean)
                      .map((part, index) => (
                        <p key={`${index}-${part}`}>{part}</p>
                      ))
                  ) : (
                    <p>Address to be confirmed</p>
                  )}
                </div>
              </section>

              <section
                className={styles.investment}
                aria-label="Total project investment"
              >
                <span>Total project investment</span>
                <strong>{money(total, business)}</strong>
              </section>

              <section className={styles.scope} aria-label="Scope of work">
                <div className={styles.scopeHeader}>
                  <h2>Scope of work</h2>
                  {priceDisplay === "itemized" && <span>Line total</span>}
                </div>
                {sections.map((section, index) => (
                  <div key={`${section.key}-${index}`}>
                    {section.name &&
                      section.key !== `id:${UNGROUPED_SCOPE_PROJECT_ID}` && (
                        <div className={styles.sectionHeader}>
                          <h3>{section.name}</h3>
                          {priceDisplay !== "total" && (
                            <span>
                              Section total&nbsp;{" "}
                              {money(
                                sectionTotals.get(section.key) || 0,
                                business,
                              )}
                            </span>
                          )}
                        </div>
                      )}
                    {section.items.map(({ item, striped }) => (
                      <div
                        className={`${styles.item} ${striped ? styles.striped : ""}`}
                        key={item.id}
                      >
                        <div>
                          <strong>{item.title}</strong>
                          {item.details && <p>{item.details}</p>}
                        </div>
                        {priceDisplay === "itemized" && (
                          <span>{money(item.estimate, business)}</span>
                        )}
                      </div>
                    ))}
                  </div>
                ))}
              </section>

              {!!quote.quotePhotos?.length && (
                <section
                  className={styles.quotePhotos}
                  aria-label="Quote photos"
                >
                  <h2>Quote photos</h2>
                  <div className={styles.quotePhotoGrid}>
                    {quote.quotePhotos.map((photo) => (
                      <figure key={photo.attachmentId}>
                        <img
                          src={`/api/client-quote/${encodeURIComponent(token)}/photos/${encodeURIComponent(photo.attachmentId)}`}
                          alt={photo.caption || `${photo.kind} project photo`}
                        />
                        <figcaption>
                          <strong>
                            {photo.kind === "before"
                              ? "Before"
                              : photo.kind === "concept"
                                ? "AI concept"
                                : "Example photo"}
                          </strong>
                          {photo.caption && <span>{photo.caption}</span>}
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                  {quote.quotePhotos.some(
                    (photo) => photo.kind === "concept",
                  ) && (
                    <p className={styles.quotePhotoNote}>
                      AI concepts illustrate a possible finished look. The
                      agreed work and materials are defined in the scope above.
                    </p>
                  )}
                </section>
              )}

              <section className={styles.terms} aria-labelledby="terms-title">
                <h2 id="terms-title">Notes &amp; payment</h2>
                {quote.quoteNotes && <p>{quote.quoteNotes}</p>}
                <p>{changeOrderTerms}</p>
                <p>
                  {quotePaymentTerms(
                    source.pdfQuote,
                    business.quotePreferences.paymentTerms,
                  )}
                </p>
              </section>

              {onsite && !approved && (
                <section className={styles.onsiteSignatureTarget}>
                  <span>Signing here</span>
                  <h2>Customer acceptance</h2>
                  <div>
                    <p>
                      <small>Print name</small>
                      <strong>{quote.client}</strong>
                    </p>
                    <p>
                      <small>Date</small>
                      <strong>
                        {new Intl.DateTimeFormat(business.regional.locale, {
                          month: "long",
                          day: "numeric",
                          year: "numeric",
                          timeZone: business.regional.timezone,
                        }).format(new Date())}
                      </strong>
                    </p>
                  </div>
                </section>
              )}

              {!source.projectPortal && (
                <section
                  className={styles.acceptance}
                  aria-label="Customer acceptance"
                >
                  <h2>Customer acceptance</h2>
                  <CustomerAcceptance
                    token={token}
                    clientName={quote.client}
                    today={new Intl.DateTimeFormat(business.regional.locale, {
                      month: "long",
                      day: "numeric",
                      year: "numeric",
                      timeZone: business.regional.timezone,
                    }).format(new Date())}
                    quoteUpdatedAt={quote.updatedAt}
                    paymentTerms={quotePaymentTerms(
                      source.pdfQuote,
                      business.quotePreferences.paymentTerms,
                    )}
                    approved={approved}
                    acceptance={view.acceptance}
                    businessName={business.profile.name}
                    locale={business.regional.locale}
                    timeZone={business.regional.timezone}
                    onsite={onsite}
                  />
                </section>
              )}

              <footer className={styles.footer}>
                <span>
                  {business.profile.website
                    ? new URL(business.profile.website).host
                    : business.profile.name}
                  &nbsp; | &nbsp;
                  {quote.preparedBy || business.profile.name}&nbsp; | &nbsp;
                  {quote.preparedByPhone || business.profile.phone}
                </span>
                <span>Page 1</span>
              </footer>
            </main>
          </>
        ) : (
          <ClientSectionView
            section={section}
            paperwork={paperwork}
            documentId={
              typeof query.document === "string" ? query.document : ""
            }
            quoteUrl={quoteUrl}
            quoteView={view}
            contactPhone={contactPhone}
            contactHref={contactHref}
            token={token}
            result={typeof query.result === "string" ? query.result : ""}
            organizationId={source.organizationId}
            emailQuotes={emailQuotes}
            business={business}
            onsite={onsite}
            schedule={allProjects ? source.combinedSchedule : source.schedule}
            scheduleProjectName={allProjects ? "All projects" : quote.name}
            projectPortal={source.projectPortal}
          />
        )}
      </div>
    </div>
  );
}
