"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type WebsiteSource = {
  id: string;
  origin: string;
  verification_token: string;
  verified_at: string | null;
  enabled: boolean;
  legacy_default: boolean;
};

export default function WebsiteSourcesSettings({
  demo = false,
}: {
  demo?: boolean;
}) {
  const [sources, setSources] = useState<WebsiteSource[]>([]);
  const [origin, setOrigin] = useState("");
  const [appOrigin, setAppOrigin] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (demo) return;
    let active = true;
    fetch("/api/public-sources")
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok)
          throw new Error(data.error || "Could not load website connections.");
        if (active) {
          setSources(data);
          setAppOrigin(window.location.origin);
        }
      })
      .catch((cause) => {
        if (active)
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load website connections.",
          );
      });
    return () => {
      active = false;
    };
  }, [demo]);
  async function save(body: unknown, method: "POST" | "PATCH") {
    if (busy || demo) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/public-sources", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const row = await response.json();
      if (!response.ok)
        throw new Error(row.error || "Could not update website connection.");
      setSources((current) => [
        ...current.filter((item) => item.id !== row.id),
        row,
      ]);
      if (method === "POST") setOrigin("");
      setMessage("Website connection saved.");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not update website connection.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="business-settings-content">
      <div className="business-panel-intro">
        <h3>Website connections</h3>
        <p>
          Verify each website before its forms can create leads for this
          business. Existing customer portal links continue to work.
        </p>
        <p className="footnote">
          Follow-up messages are controlled separately in Automation. Enable the
          Automations module, choose the Website form submitted trigger, and
          publish your workflow when it is ready. Existing inbound webhook
          workflows keep using their own webhook URL.
        </p>
        <Link href="/?view=Automation">
          Configure lead follow-up automation
        </Link>
      </div>
      {demo && (
        <p className="footnote">
          Website ownership can be configured in a real workspace.
        </p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save({ origin }, "POST");
        }}
        className="settings-field-stack"
      >
        <label>
          Website origin
          <input
            type="url"
            required
            placeholder="https://example.com"
            value={origin}
            disabled={busy || demo}
            onChange={(event) => setOrigin(event.target.value)}
            maxLength={300}
          />
        </label>
        <div>
          <button className="button secondary" disabled={busy || demo}>
            Add website
          </button>
        </div>
      </form>
      <div className="message-template-list">
        {sources.map((source) => (
          <section
            key={source.id}
            className="settings-template settings-field-stack"
            style={{ padding: 20 }}
          >
            <strong>{source.origin}</strong>
            <span>
              {source.verified_at
                ? source.enabled
                  ? "Verified and enabled"
                  : "Disabled"
                : "Waiting for ownership verification"}
            </span>
            {!source.verified_at && (
              <>
                <p className="footnote">
                  Add this TXT record with your domain provider, then verify.
                  Each website connection has its own proof.
                </p>
                <label>
                  TXT record name
                  <code
                    style={{ overflowWrap: "anywhere" }}
                  >{`_servicebuddy.${new URL(source.origin).hostname}`}</code>
                </label>
                <label>
                  TXT record value
                  <code
                    style={{ overflowWrap: "anywhere" }}
                  >{`servicebuddy-source=${source.id}.${source.verification_token}`}</code>
                </label>
                <div>
                  <button
                    type="button"
                    className="button secondary"
                    disabled={busy}
                    onClick={() =>
                      void save({ id: source.id, action: "verify" }, "PATCH")
                    }
                  >
                    Verify DNS record
                  </button>
                </div>
              </>
            )}
            {source.verified_at && (
              <>
                <label>
                  Lead form submission URL
                  <code
                    style={{ overflowWrap: "anywhere" }}
                  >{`${appOrigin}/api/leads?source=${source.id}`}</code>
                </label>
                <p className="footnote">
                  Use this as your form&apos;s JSON submission endpoint.
                  Requests must come from the exact verified website origin
                  above.
                </p>
                <label>
                  Customer portal sign-in URL
                  <code
                    style={{ overflowWrap: "anywhere" }}
                  >{`${appOrigin}/client/sign-in?source=${source.id}`}</code>
                </label>
                <div>
                  <button
                    type="button"
                    className="button secondary"
                    disabled={busy}
                    onClick={() =>
                      void save(
                        {
                          id: source.id,
                          action: source.enabled ? "disable" : "enable",
                        },
                        "PATCH",
                      )
                    }
                  >
                    {source.enabled
                      ? "Disable connection"
                      : "Enable connection"}
                  </button>
                </div>
              </>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
