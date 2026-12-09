"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarDays, ExternalLink, RefreshCw, Unplug } from "lucide-react";
import type { GoogleCalendarStatus } from "@/lib/google-calendar-types";
import { useRegionalFormat } from "./regional-format-context";

const emptyStatus: GoogleCalendarStatus = {
  configured: false,
  connected: false,
  email: null,
  calendarName: null,
  lastSyncedAt: null,
  lastError: null,
};

export default function GoogleCalendarSettings({ demo }: { demo: boolean }) {
  const regional = useRegionalFormat();
  const timeLabel = (value: string | null) =>
    value ? regional.dateTime(value) : "Not synced yet";
  const [status, setStatus] = useState<GoogleCalendarStatus>(emptyStatus);
  const [loading, setLoading] = useState(!demo);
  const [busy, setBusy] = useState<"sync" | "disconnect" | "">("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [noticeError, setNoticeError] = useState(false);

  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      if (demo) return;
      setError("");
      try {
        const response = await fetch("/api/google-calendar", {
          cache: "no-store",
          signal,
        });
        const data = await response.json();
        if (!response.ok)
          throw new Error(data.error || "Could not check Google Calendar.");
        if (!signal?.aborted) setStatus(data);
      } catch (caught) {
        if (!signal?.aborted)
          setError(
            caught instanceof Error
              ? caught.message
              : "Could not check Google Calendar.",
          );
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [demo],
  );

  useEffect(() => {
    if (demo) return;
    const params = new URLSearchParams(window.location.search);
    const result = params.get("calendar");
    const resultNotice = result
      ? result === "connected"
        ? "Google Calendar connected."
        : result === "denied"
          ? "Google Calendar access was not approved."
          : result === "expired"
            ? "The Google connection request expired. Please try again."
            : "Google Calendar could not be connected. Please try again."
      : "";
    if (result) {
      params.delete("calendar");
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}?${params.toString()}${window.location.hash}`,
      );
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      if (resultNotice) {
        setNotice(resultNotice);
        setNoticeError(result !== "connected");
      }
      void refresh(controller.signal);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [demo, refresh]);

  async function run(action: "sync" | "disconnect") {
    setBusy(action);
    setError("");
    setNotice("");
    setNoticeError(false);
    try {
      const response = await fetch("/api/google-calendar", {
        method: action === "sync" ? "POST" : "DELETE",
        headers: { "Content-Type": "application/json" },
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Google Calendar could not be updated.");
      setStatus(data);
      setNotice(
        action === "sync"
          ? "Calendar sync finished. Google events and Service Buddy dates have been refreshed."
          : "Google Calendar disconnected. The dedicated calendar remains in your Google account.",
      );
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Google Calendar could not be updated.",
      );
    } finally {
      setBusy("");
    }
  }

  return (
    <section
      id="connection-google-calendar"
      className="settings-section"
      aria-labelledby="google-calendar-heading"
    >
      <div className="settings-title">
        <CalendarDays size={22} aria-hidden="true" />
        <div>
          <h2 id="google-calendar-heading">
            Google Calendar{" "}
            <span className="connection-optional" aria-hidden="true">
              Optional · per person
            </span>
          </h2>
          <p>
            Keep the built-in schedule and add a private company calendar to
            your Google account.
          </p>
        </div>
      </div>
      <div
        className="settings-form google-calendar-settings"
        aria-busy={loading || Boolean(busy)}
      >
        {demo ? (
          <div className="calendar-connect-card">
            <div>
              <strong>Connect your Google account</strong>
              <p>
                Choose your Google account and approve access to a calendar
                created by the app.
              </p>
            </div>
            <button type="button" className="button primary" disabled>
              <CalendarDays size={15} aria-hidden="true" />
              Connect Google Calendar
            </button>
          </div>
        ) : (
          <>
            {loading && (
              <p className="generation-note" role="status">
                Checking Google Calendar…
              </p>
            )}
            {error && (
              <div className="alert" role="alert">
                {error}
              </div>
            )}
            {notice &&
              !loading &&
              !error &&
              (noticeError || !status.lastError) && (
                <div
                  className={noticeError ? "alert" : "success-note"}
                  role="status"
                >
                  {notice}
                </div>
              )}
            {!loading && !error && !status.configured && (
              <p className="generation-note" role="status">
                Calendar connection is being set up. Your schedule is still
                available in Service Buddy.
              </p>
            )}
            {status.configured && !status.connected && (
              <div className="calendar-connect-card">
                <div>
                  <strong>Connect your Google account</strong>
                  <p>
                    Choose an account and approve Google access. Your schedule
                    syncs automatically to a separate company calendar.
                  </p>
                </div>
                <a
                  className="button primary"
                  href="/api/google-calendar/connect"
                >
                  <CalendarDays size={15} aria-hidden="true" />
                  Connect Google Calendar
                </a>
              </div>
            )}
            {status.connected && (
              <>
                <div className="success-note" role="status">
                  {status.lastError
                    ? "Account connected · Sync needs attention"
                    : "Connected"}{" "}
                  · {status.email}
                </div>
                <dl className="google-calendar-details">
                  <div>
                    <dt>Google account</dt>
                    <dd>{status.email}</dd>
                  </div>
                  <div>
                    <dt>Calendar</dt>
                    <dd>{status.calendarName || "Company calendar"}</dd>
                  </div>
                  <div>
                    <dt>Last synced</dt>
                    <dd>{timeLabel(status.lastSyncedAt)}</dd>
                  </div>
                </dl>
                {status.lastError && (
                  <div className="alert" role="alert">
                    {status.lastError}
                  </div>
                )}
                {!status.personalEventsConnected && (
                  <div className="calendar-connect-card">
                    <div>
                      <strong>Show your personal Google events too</strong>
                      <p>
                        Reconnect once to approve read access. Personal
                        appointments will be visible only to you in Service
                        Buddy.
                      </p>
                    </div>
                    <a
                      className="button primary"
                      href="/api/google-calendar/connect"
                    >
                      Enable Google event import
                    </a>
                  </div>
                )}
                <div className="google-calendar-actions">
                  <button
                    type="button"
                    className="button secondary"
                    disabled={Boolean(busy)}
                    onClick={() => void run("sync")}
                  >
                    <RefreshCw size={15} aria-hidden="true" />
                    {busy === "sync" ? "Syncing…" : "Sync now"}
                  </button>
                  {status.lastError?.includes("Reconnect Google Calendar") && (
                    <a
                      className="button primary"
                      href="/api/google-calendar/connect"
                    >
                      Reconnect Google Calendar
                    </a>
                  )}
                  <a
                    className="button secondary"
                    href="https://calendar.google.com"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open Google Calendar
                    <ExternalLink size={14} aria-hidden="true" />
                  </a>
                  <button
                    type="button"
                    className="button danger"
                    disabled={Boolean(busy)}
                    onClick={() => void run("disconnect")}
                  >
                    <Unplug size={14} aria-hidden="true" />
                    {busy === "disconnect" ? "Disconnecting…" : "Disconnect"}
                  </button>
                </div>
              </>
            )}
          </>
        )}
        <p className="generation-note calendar-sync-note">
          Project dates, work, inspections, deliveries, and visits sync
          automatically after changes, with a backup sync every five minutes.
          Only timed work and consultations assigned to you mark you busy.
          Untimed items and work assigned to others stay visible without
          blocking bookings. Date changes on the company Google calendar also
          update the linked Service Buddy work. If both sides change before a
          sync, Service Buddy dates take priority. Deleting a linked event
          clears its scheduled dates without deleting the work item. Your
          primary Google calendar and events added to the company calendar
          appear only in your own Service Buddy calendar, never in customer
          portals or teammates’ views. Google events cover the past 90 days and
          the next year; recurring events, changes and cancellations refresh
          every five minutes.
        </p>
      </div>
    </section>
  );
}
