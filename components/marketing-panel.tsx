"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  FileSpreadsheet,
  Mail,
  Plus,
  RefreshCw,
  Send,
  Users,
} from "lucide-react";
import type { Contact } from "@/lib/types";
import type { MarketingOverview } from "@/lib/marketing-types";
import {
  IndividualCampaignDetail,
  IndividualComposer,
} from "./marketing-individual-panel";
import styles from "./marketing-panel.module.css";

async function jsonResponse<T>(response: Response): Promise<T> {
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || "Marketing request failed.");
  return body as T;
}

export default function MarketingPanel({
  contacts,
  demo,
  businessName,
}: {
  contacts: Contact[];
  demo: boolean;
  businessName: string;
}) {
  const [data, setData] = useState<MarketingOverview | null>(
    demo
      ? {
          sender: "hello@example.com",
          postalAddress: "123 Sample Street, Raleigh, NC 27601",
          aiReady: true,
          campaigns: [
            {
              id: "sample-campaign",
              subject: "A quick update from our team",
              body: "Hi Taylor,\n\nWe have a few project openings coming up and wanted to share what we have been working on. If you have a project in mind, just reply and tell us about it.\n\nThanks,\nThe team",
              mode: "bulk",
              state: "draft",
              created_at: "2026-12-01T14:00:00Z",
            },
            {
              id: "sample-individual",
              subject: "Local business introductions",
              body: "Introduce our company and invite each business to reply if they have an upcoming project.",
              mode: "individual",
              state: "draft",
              created_at: "2026-12-01T13:00:00Z",
            },
          ],
          subscribers: [
            {
              email: "taylor@example.com",
              status: "subscribed",
              consent_source: "Sample website opt-in",
              consent_recorded_at: "2026-11-20T14:00:00Z",
            },
          ],
          deliveries: [
            {
              id: "sample-bulk-delivery",
              campaign_id: "sample-campaign",
              recipient_email: "taylor@example.com",
              recipient_name: "Taylor",
              fields: {},
              subject: null,
              body: null,
              approved_at: null,
              state: "pending",
              error: null,
              completed_at: null,
            },
            {
              id: "sample-individual-delivery",
              campaign_id: "sample-individual",
              recipient_email: "jordan@sampleplumbing.com",
              recipient_name: "Jordan",
              fields: {
                company_name: "Sample Plumbing",
                contact_name: "Jordan",
                city: "Cary",
                notes: "Local plumbing company",
              },
              subject: "A quick introduction for Sample Plumbing",
              body: "Hi Jordan,\n\nI wanted to introduce Premium Remodel. We work with local businesses on renovation projects and thought there might be opportunities to collaborate with Sample Plumbing in Cary. If that sounds useful, I would be glad to learn more about your team and see where we could help.\n\nWould you be open to a quick conversation?",
              approved_at: null,
              state: "ready",
              error: null,
              completed_at: null,
            },
            {
              id: "sample-approved-delivery",
              campaign_id: "sample-individual",
              recipient_email: "casey@sampleelectric.com",
              recipient_name: "Casey",
              fields: {
                company_name: "Sample Electric",
                contact_name: "Casey",
              },
              subject: "A quick introduction for Sample Electric",
              body: "Hi Casey, I wanted to introduce Premium Remodel and see whether our teams might collaborate on a future renovation project.",
              approved_at: "2026-12-01T13:30:00Z",
              state: "pending",
              error: null,
              completed_at: null,
            },
          ],
        }
      : null,
  );
  const [view, setView] = useState<
    "campaigns" | "choose" | "bulk" | "individual" | "audience"
  >("choose");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeId, setActiveId] = useState("");
  const [search, setSearch] = useState("");
  const [consentContact, setConsentContact] = useState<Contact | null>(null);
  const [consentSource, setConsentSource] = useState("");
  const [editingAddress, setEditingAddress] = useState(false);
  const [postalDraft, setPostalDraft] = useState("");
  const [loading, setLoading] = useState(!demo);
  const [working, setWorking] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const sendingRef = useRef(false);

  const refresh = useCallback(async () => {
    if (demo) return;
    try {
      const next = await jsonResponse<MarketingOverview>(
        await fetch("/api/marketing", { cache: "no-store" }),
      );
      setData(next);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not load Marketing.",
      );
    } finally {
      setLoading(false);
    }
  }, [demo]);

  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);
  useEffect(
    () => () => {
      sendingRef.current = false;
    },
    [],
  );

  const subscribers = useMemo(
    () => new Map(data?.subscribers.map((item) => [item.email, item]) || []),
    [data?.subscribers],
  );
  const emailContacts = useMemo(() => {
    const unique = new Map<string, Contact>();
    for (const contact of contacts) {
      const email = contact.email?.trim().toLowerCase();
      if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        unique.set(email, contact);
    }
    return [...unique.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [contacts]);
  const visibleContacts = emailContacts.filter((contact) =>
    `${contact.name} ${contact.email}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  const eligibleContacts = emailContacts.filter(
    (contact) =>
      subscribers.get(contact.email.trim().toLowerCase())?.status !==
      "unsubscribed",
  );
  const active = data?.campaigns.find((campaign) => campaign.id === activeId);
  const activeDeliveries =
    data?.deliveries.filter((item) => item.campaign_id === activeId) || [];

  async function action<T>(payload: object) {
    return jsonResponse<T>(
      await fetch("/api/marketing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
    );
  }

  async function recordPermission() {
    if (!consentContact || !consentSource.trim()) return;
    if (demo) {
      setNotice("Sample mode does not save subscribers.");
      return;
    }
    setWorking(true);
    setError("");
    try {
      await action({
        action: "subscribe",
        contactId: consentContact.id,
        consentSource,
      });
      setNotice(`${consentContact.name} added to the marketing audience.`);
      setConsentContact(null);
      setConsentSource("");
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save permission.",
      );
    } finally {
      setWorking(false);
    }
  }

  async function saveAddress() {
    if (demo) {
      setNotice("Sample mode does not save settings.");
      return;
    }
    setWorking(true);
    setError("");
    try {
      await action({ action: "address", postalAddress: postalDraft });
      await refresh();
      setEditingAddress(false);
      setNotice("Sender mailing address saved.");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save address.",
      );
    } finally {
      setWorking(false);
    }
  }

  async function suppress(email: string) {
    if (demo) return;
    setWorking(true);
    setError("");
    try {
      await action({ action: "unsubscribe", email });
      setSelectedIds((ids) =>
        ids.filter(
          (id) =>
            contacts
              .find((contact) => contact.id === id)
              ?.email.toLowerCase() !== email,
        ),
      );
      setNotice(`${email} removed from the marketing audience.`);
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not update subscriber.",
      );
    } finally {
      setWorking(false);
    }
  }

  async function saveCampaign() {
    if (demo) {
      setNotice("Sample mode does not save campaigns.");
      return;
    }
    setWorking(true);
    setError("");
    try {
      const result = await action<{ id: string }>({
        action: "create",
        subject,
        body,
        contactIds: selectedIds,
      });
      setActiveId(result.id);
      setView("campaigns");
      setNotice("Campaign saved as a draft. Review it before sending.");
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save campaign.",
      );
    } finally {
      setWorking(false);
    }
  }

  async function createIndividual(input: {
    name: string;
    brief: string;
    rows: Array<{ email: string; fields: Record<string, string> }>;
  }) {
    if (demo) {
      setView("campaigns");
      setActiveId("sample-individual");
      setNotice("Sample mode shows a prepared personalized draft.");
      return;
    }
    const result = await action<{
      id: string;
      imported: number;
      suppressed: number;
    }>({ action: "createIndividual", ...input });
    setView("campaigns");
    setActiveId(result.id);
    setNotice(
      `${result.imported} company rows imported${result.suppressed ? `; ${result.suppressed} previously unsubscribed addresses skipped` : ""}. Generate and review drafts before sending.`,
    );
    await refresh();
  }

  async function sendCampaign(id: string) {
    if (demo || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setError("");
    setNotice("");
    try {
      for (let attempt = 0; attempt < 501 && sendingRef.current; attempt++) {
        const result = await action<{ outcome: string; recipient?: string }>({
          action: "sendNext",
          campaignId: id,
        });
        if (result.outcome === "complete") {
          setNotice("Campaign finished. Review delivery results below.");
          break;
        }
        if (result.outcome === "paused") {
          setNotice(
            "All approved emails have been sent. Review the remaining drafts when ready.",
          );
          break;
        }
        if (result.outcome === "busy") {
          setNotice(
            "Another send is in progress. Refresh to review its result.",
          );
          break;
        }
        if (result.outcome === "failed" || result.outcome === "unknown") {
          setError(
            `Sending paused at ${result.recipient || "a recipient"}. Review the delivery result before continuing.`,
          );
          break;
        }
        if (attempt % 3 === 2) await refresh();
        await new Promise((resolve) => setTimeout(resolve, 1200));
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sending paused.");
    } finally {
      sendingRef.current = false;
      setSending(false);
      await refresh();
    }
  }

  return (
    <section className={styles.shell} aria-label="Marketing email">
      <div className={styles.heading}>
        <div>
          <span className="eyebrow">OUTREACH</span>
          <h1>
            Marketing<span className="accent">.</span>
          </h1>
          <p>Send email campaigns from your connected company Gmail account.</p>
        </div>
        <div className={styles.headingActions}>
          <button
            className="button secondary"
            onClick={() => {
              setView("audience");
              setActiveId("");
            }}
          >
            Audience
          </button>
          <button
            className="button primary"
            onClick={() => {
              setView(view === "choose" ? "campaigns" : "choose");
              setActiveId("");
            }}
          >
            {view === "choose" ? (
              "Campaigns"
            ) : (
              <>
                <Plus size={15} /> New campaign
              </>
            )}
          </button>
        </div>
      </div>

      {error && (
        <div className={styles.error} role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className={styles.notice} role="status">
          {notice}
        </div>
      )}
      <div className={styles.statusLine}>
        <span>
          <Mail size={15} />{" "}
          {loading
            ? "Checking Gmail…"
            : data?.sender
              ? `Sending from ${data.sender}`
              : "Gmail is not connected"}
        </span>
        <span>
          {eligibleContacts.length} eligible contact
          {eligibleContacts.length === 1 ? "" : "s"}
        </span>
        {!data?.sender && !loading && (
          <Link href="/?view=Settings#connections">
            Connect Gmail in Settings <ArrowRight size={13} />
          </Link>
        )}
        {data && (
          <button
            className={styles.addressLink}
            onClick={() => {
              setPostalDraft(data.postalAddress);
              setEditingAddress(true);
            }}
          >
            {data.postalAddress
              ? "Edit sender mailing address"
              : "Add sender mailing address"}
          </button>
        )}
      </div>
      {editingAddress && (
        <div className={styles.addressEditor}>
          <div>
            <strong>Sender mailing address</strong>
            <p>
              Included in every campaign email footer. Use your business’s valid
              postal address.
            </p>
          </div>
          <input
            value={postalDraft}
            onChange={(event) => setPostalDraft(event.target.value)}
            maxLength={500}
            placeholder="Street, city, state, ZIP"
            aria-label="Sender mailing address"
          />
          <button
            className="button primary"
            onClick={() => void saveAddress()}
            disabled={working || postalDraft.trim().length < 10}
          >
            Save address
          </button>
          <button
            className="button secondary"
            onClick={() => setEditingAddress(false)}
          >
            Cancel
          </button>
        </div>
      )}

      {view === "audience" ? (
        <div className={styles.workspace}>
          <div className={styles.sectionTop}>
            <div>
              <h2>Audience</h2>
              <p>
                Track subscriptions and opt-outs for your contacts. Opted-out
                addresses are excluded from every campaign.
              </p>
            </div>
            <button
              className="button secondary"
              onClick={() => setView("campaigns")}
            >
              Back to campaigns
            </button>
          </div>
          <input
            className={styles.search}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search contacts"
            aria-label="Search contacts"
          />
          <div className={styles.contactList}>
            {visibleContacts.map((contact) => {
              const email = contact.email.trim().toLowerCase();
              const subscription = subscribers.get(email);
              return (
                <div className={styles.contactRow} key={contact.id}>
                  <div>
                    <strong>{contact.name}</strong>
                    <span>{email}</span>
                  </div>
                  <div className={styles.contactActions}>
                    <span
                      className={
                        subscription?.status === "subscribed"
                          ? styles.subscribed
                          : styles.unsubscribed
                      }
                    >
                      {subscription?.status === "subscribed"
                        ? "Subscribed"
                        : subscription?.status === "unsubscribed"
                          ? "Unsubscribed"
                          : "No permission recorded"}
                    </span>
                    {subscription?.status === "subscribed" ? (
                      <button
                        onClick={() => void suppress(email)}
                        disabled={working}
                      >
                        Remove
                      </button>
                    ) : (
                      <button
                        onClick={() => {
                          setConsentContact(contact);
                          setConsentSource("");
                        }}
                      >
                        Record permission
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            {!visibleContacts.length && (
              <p className={styles.empty}>
                No contacts with email addresses found.
              </p>
            )}
          </div>
          {consentContact && (
            <div className={styles.consent}>
              <div>
                <strong>Record permission for {consentContact.name}</strong>
                <p>
                  Enter how and when they agreed to marketing emails. A customer
                  request or quote alone does not record marketing permission.
                </p>
              </div>
              <input
                value={consentSource}
                onChange={(event) => setConsentSource(event.target.value)}
                placeholder="For example: opted in on website form, Dec 1"
                aria-label="How they agreed"
                maxLength={300}
              />
              <div>
                <button
                  className="button primary"
                  onClick={() => void recordPermission()}
                  disabled={working || consentSource.trim().length < 3}
                >
                  Save permission
                </button>
                <button
                  className="button secondary"
                  onClick={() => setConsentContact(null)}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      ) : view === "choose" ? (
        <div className={styles.workspace}>
          <div className={styles.sectionTop}>
            <div>
              <h2>How would you like to send?</h2>
              <p>
                Choose one shared email or prepare a unique note for each
                company.
              </p>
            </div>
            <button
              className="button secondary"
              onClick={() => setView("campaigns")}
            >
              Back to campaigns
            </button>
          </div>
          <div className={styles.modeChoices}>
            <button onClick={() => setView("bulk")}>
              <Users size={24} />
              <span>
                <strong>Bulk send</strong>
                <small>
                  One subject and message for a selected list of contacts.
                  Everyone receives the same email.
                </small>
              </span>
              <ArrowRight size={18} />
            </button>
            <button onClick={() => setView("individual")}>
              <FileSpreadsheet size={24} />
              <span>
                <strong>Individual send</strong>
                <small>
                  Import a CSV. OpenRouter prepares a personal subject and note
                  from each row for your review.
                </small>
              </span>
              <ArrowRight size={18} />
            </button>
          </div>
        </div>
      ) : view === "individual" ? (
        <IndividualComposer
          demo={demo}
          aiReady={Boolean(data?.aiReady)}
          onBack={() => setView("choose")}
          onCreate={createIndividual}
        />
      ) : view === "bulk" ? (
        <div className={styles.workspace}>
          <div className={styles.sectionTop}>
            <div>
              <h2>Bulk send</h2>
              <p>
                Write one email for your contacts, then save a draft for review.
              </p>
            </div>
            <button
              className="button secondary"
              onClick={() => setView("choose")}
            >
              Back to send options
            </button>
          </div>
          <div className={styles.composer}>
            <div className={styles.editor}>
              <label>
                Subject
                <input
                  value={subject}
                  onChange={(event) => setSubject(event.target.value)}
                  placeholder="Your email subject"
                  maxLength={180}
                />
              </label>
              <label>
                Message
                <textarea
                  value={body}
                  onChange={(event) => setBody(event.target.value)}
                  placeholder="Write your message…"
                  rows={11}
                  maxLength={20000}
                />
              </label>
              <div className={styles.recipientTop}>
                <strong>Recipients</strong>
                <button
                  onClick={() =>
                    setSelectedIds(
                      eligibleContacts
                        .slice(0, 500)
                        .map((contact) => contact.id),
                    )
                  }
                >
                  Select all contacts
                </button>
                <button onClick={() => setSelectedIds([])}>Clear</button>
              </div>
              <div className={styles.recipientList}>
                {eligibleContacts.map((contact) => {
                  const selected = selectedIds.includes(contact.id);
                  return (
                    <button
                      type="button"
                      key={contact.id}
                      className={selected ? styles.recipientSelected : ""}
                      onClick={() =>
                        setSelectedIds((ids) =>
                          selected
                            ? ids.filter((id) => id !== contact.id)
                            : ids.length < 500
                              ? [...ids, contact.id]
                              : ids,
                        )
                      }
                    >
                      <span>
                        {contact.name}
                        <small>{contact.email}</small>
                      </span>
                      {selected && <Check size={16} />}
                    </button>
                  );
                })}
                {!eligibleContacts.length && (
                  <p className={styles.empty}>
                    No eligible contacts yet.{" "}
                    <button onClick={() => setView("audience")}>
                      Manage audience
                    </button>
                  </p>
                )}
              </div>
              <div className={styles.editorFooter}>
                <span>
                  {selectedIds.length} selected · Opted-out contacts are
                  excluded
                  {eligibleContacts.length > 500
                    ? " · 500 max per campaign"
                    : ""}
                </span>
                <button
                  className="button primary"
                  onClick={() => void saveCampaign()}
                  disabled={
                    working ||
                    !subject.trim() ||
                    !body.trim() ||
                    !selectedIds.length
                  }
                >
                  Save draft <ArrowRight size={15} />
                </button>
              </div>
            </div>
            <div className={styles.preview}>
              <span className={styles.overline}>EMAIL PREVIEW</span>
              <div className={styles.previewMeta}>
                <span>From</span>
                <strong>
                  {businessName} &lt;{data?.sender || "connect Gmail"}&gt;
                </strong>
                <span>Subject</span>
                <strong>{subject || "Your subject"}</strong>
              </div>
              <div className={styles.previewBody}>
                <strong>{businessName}</strong>
                <h2>{subject || "Your subject"}</h2>
                <p>{body || "Your message will appear here."}</p>
                <small>
                  {data?.postalAddress || "Add sender mailing address"} ·
                  Unsubscribe from marketing emails
                </small>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className={styles.workspace}>
          <div className={styles.sectionTop}>
            <div>
              <h2>Campaigns</h2>
              <p>
                Drafts stay here until you send them. Delivery progress is saved
                per recipient.
              </p>
            </div>
            <button
              className={styles.refresh}
              onClick={() => void refresh()}
              aria-label="Refresh campaigns"
            >
              <RefreshCw size={15} />
            </button>
          </div>
          {active?.mode === "individual" ? (
            <IndividualCampaignDetail
              campaign={active}
              deliveries={activeDeliveries}
              sender={data?.sender || null}
              postalAddress={data?.postalAddress || ""}
              demo={demo}
              aiReady={Boolean(data?.aiReady)}
              sending={sending}
              onBack={() => setActiveId("")}
              onSend={() => void sendCampaign(active.id)}
              action={action}
              refresh={refresh}
            />
          ) : active ? (
            <div className={styles.campaignDetail}>
              <button className={styles.back} onClick={() => setActiveId("")}>
                ← All campaigns
              </button>
              <div className={styles.detailHeader}>
                <div>
                  <span className={styles.overline}>
                    {active.state.toUpperCase()}
                  </span>
                  <h3>{active.subject}</h3>
                </div>
                {active.state !== "completed" && (
                  <button
                    className="button primary"
                    disabled={sending || !data?.sender || !data.postalAddress}
                    onClick={() => void sendCampaign(active.id)}
                  >
                    <Send size={15} />{" "}
                    {sending
                      ? "Sending…"
                      : active.state === "draft"
                        ? "Send campaign"
                        : "Continue sending"}
                  </button>
                )}
              </div>
              <p className={styles.messagePreview}>{active.body}</p>
              <div className={styles.deliverySummary}>
                {[
                  "pending",
                  "sending",
                  "sent",
                  "failed",
                  "unknown",
                  "skipped",
                ].map((state) => (
                  <span key={state}>
                    <strong>
                      {
                        activeDeliveries.filter((item) => item.state === state)
                          .length
                      }
                    </strong>{" "}
                    {state}
                  </span>
                ))}
              </div>
              <div className={styles.deliveryList}>
                {activeDeliveries.map((item) => (
                  <div key={item.recipient_email}>
                    <span>{item.recipient_email}</span>
                    <span>
                      {item.state}
                      {item.error ? ` · ${item.error}` : ""}
                    </span>
                  </div>
                ))}
              </div>
              {activeDeliveries.some(
                (item) => item.state === "unknown" || item.state === "sending",
              ) && (
                <p className={styles.caution}>
                  Unconfirmed messages are never retried automatically. Check
                  Gmail Sent before taking further action.
                </p>
              )}
            </div>
          ) : data?.campaigns.length ? (
            <div className={styles.campaignList}>
              {data.campaigns.map((campaign) => {
                const deliveries = data.deliveries.filter(
                  (item) => item.campaign_id === campaign.id,
                );
                return (
                  <button
                    key={campaign.id}
                    onClick={() => setActiveId(campaign.id)}
                  >
                    <div>
                      <strong>{campaign.subject}</strong>
                      <span>
                        {new Date(campaign.created_at).toLocaleDateString()} ·{" "}
                        {campaign.mode === "individual" ? "Individual" : "Bulk"}{" "}
                        · {deliveries.length} recipient
                        {deliveries.length === 1 ? "" : "s"}
                      </span>
                    </div>
                    <span>{campaign.state}</span>
                    <ArrowRight size={15} />
                  </button>
                );
              })}
            </div>
          ) : (
            <div className={styles.emptyCampaigns}>
              <Mail size={25} />
              <h3>No campaigns yet</h3>
              <p>
                Create an email and choose contacts who agreed to receive
                marketing updates.
              </p>
              <button
                className="button primary"
                onClick={() => setView("choose")}
              >
                Create campaign <ArrowRight size={15} />
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
