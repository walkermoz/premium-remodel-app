"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import SignatureField, {
  signatureFieldComplete,
  type SignatureFieldValue,
} from "@/components/signature-field";
import type { AgreementField } from "@/lib/agreement-template-schema";
import styles from "./page.module.css";
import { signerNamesMatch } from "@/lib/signature-validation";

export default function AgreementSigningForm({
  token,
  signerName,
  fields,
  onsite = false,
  requiresSignature = true,
  sender,
}: {
  token: string;
  signerName: string;
  fields: AgreementField[];
  onsite?: boolean;
  requiresSignature?: boolean;
  sender?: {
    packetId: string;
    notify: boolean;
    alreadySigned: boolean;
    published: boolean;
  };
}) {
  const router = useRouter();
  const [signature, setSignature] = useState<SignatureFieldValue>({
    signedName: signerName,
    signatureMethod: "drawn",
    signatureStrokes: [],
  });
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [senderResult, setSenderResult] = useState<{
    published: boolean;
    delivery: string;
    error?: string;
  } | null>(
    sender?.alreadySigned
      ? { published: sender.published, delivery: "not_requested" }
      : null,
  );

  if (sender && senderResult)
    return (
      <section className={styles.complete}>
        <h2>{requiresSignature ? "Signature saved" : "Form submitted"}</h2>
        <p>
          {senderResult.published
            ? "This agreement is available to the customer in their portal."
            : requiresSignature
              ? "Your company signature is saved. Send the agreement to the customer when ready."
              : "Your form is saved. Send the document to the customer when ready."}
        </p>
        {(error ||
          senderResult.error ||
          senderResult.delivery === "failed") && (
          <p role="alert">
            {error ||
              senderResult.error ||
              "The customer email could not be sent. Your signature is saved; retry the email below."}
          </p>
        )}
        {(!senderResult.published || senderResult.delivery === "failed") && (
          <button
            type="button"
            className="button primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                const response = await fetch(
                  `/api/paperwork/${sender.packetId}`,
                  {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      action: "portal",
                      notify: sender.notify,
                    }),
                  },
                );
                const body = await response.json();
                if (!response.ok)
                  throw Error(body.error || "Could not send this document.");
                if (body.requiresSenderSignature && body.url) {
                  window.location.assign(body.url);
                  return;
                }
                setSenderResult(body);
                router.refresh();
              } catch (cause) {
                setError(
                  cause instanceof Error
                    ? cause.message
                    : "Could not send this document.",
                );
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy
              ? "Sending…"
              : senderResult.published
                ? "Retry customer email"
                : "Send to customer"}
          </button>
        )}
      </section>
    );

  return (
    <form
      className={styles.signingForm}
      onSubmit={async (event) => {
        event.preventDefault();
        if (
          requiresSignature &&
          !signatureFieldComplete(signature, { minNameLength: 1 })
        ) {
          setError("Add your signature before signing this agreement.");
          return;
        }
        if (
          requiresSignature &&
          !signerNamesMatch(signature.signedName, signerName)
        ) {
          setError(
            `Use the assigned signer name: ${signerName}. Ask the sender to correct the recipient if needed.`,
          );
          return;
        }
        setBusy(true);
        setError("");
        try {
          const form = event.currentTarget;
          const values: Record<string, unknown> = Object.fromEntries(
            new FormData(form),
          );
          for (const field of fields)
            if (field.type === "checkbox")
              values[field.id] = Boolean(
                (form.elements.namedItem(field.id) as HTMLInputElement | null)
                  ?.checked,
              );
          const response = await fetch(
            `/api/agreement-sign/${encodeURIComponent(token)}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                signedName: signature.signedName,
                accepted,
                ...(requiresSignature
                  ? {
                      signatureMethod: signature.signatureMethod,
                      signatureStrokes: signature.signatureStrokes,
                    }
                  : {}),
                values,
                ...(sender ? { sendToPortal: { notify: sender.notify } } : {}),
              }),
            },
          );
          const body = await response.json().catch(() => ({}));
          if (!response.ok)
            throw new Error(
              body.error ||
                (requiresSignature
                  ? "Could not sign this document."
                  : "Could not submit this form."),
            );
          if (sender && body.senderDelivery) {
            setSenderResult(body.senderDelivery);
            setBusy(false);
            router.refresh();
            return;
          }
          if (onsite && body.nextSigningUrl) {
            window.location.assign(body.nextSigningUrl);
            return;
          }
          router.refresh();
        } catch (cause) {
          setError(
            cause instanceof Error
              ? cause.message
              : requiresSignature
                ? "Could not sign this document."
                : "Could not submit this form.",
          );
          setBusy(false);
        }
      }}
    >
      {fields
        .filter((field) => !["signature", "initials"].includes(field.type))
        .map((field) => (
          <label key={field.id}>
            <span>{field.label}</span>
            {field.type === "multiline_text" ? (
              <textarea
                name={field.id}
                placeholder={field.placeholder || ""}
                required={field.required}
                disabled={busy}
              />
            ) : field.type === "checkbox" ? (
              <input
                name={field.id}
                type="checkbox"
                value="true"
                required={field.required}
                disabled={busy}
              />
            ) : (
              <input
                name={field.id}
                type={
                  field.type === "date"
                    ? "date"
                    : ["number", "currency"].includes(field.type)
                      ? "number"
                      : "text"
                }
                step={field.type === "currency" ? "0.01" : undefined}
                placeholder={field.placeholder || ""}
                required={field.required}
                disabled={busy}
              />
            )}
          </label>
        ))}
      {fields
        .filter((field) => field.type === "initials")
        .map((field) => (
          <label key={field.id}>
            <span>{field.label}</span>
            <input
              name={field.id}
              maxLength={12}
              required={field.required}
              disabled={busy}
            />
          </label>
        ))}
      {requiresSignature && (
        <SignatureField
          value={signature}
          onChange={(value) => {
            setSignature(value);
            setError("");
          }}
          disabled={busy}
          minNameLength={1}
        />
      )}
      <label className={styles.consent}>
        <input
          type="checkbox"
          checked={accepted}
          onChange={(event) => setAccepted(event.target.checked)}
          required
          disabled={busy}
        />
        <span>
          {requiresSignature
            ? "I have reviewed this document and intend my electronic signature to be legally binding."
            : "I have reviewed this document and confirm my answers are complete."}
        </span>
      </label>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <button
        type="submit"
        className="button primary"
        disabled={
          busy ||
          !accepted ||
          (requiresSignature &&
            !signatureFieldComplete(signature, { minNameLength: 1 }))
        }
      >
        {busy
          ? "Saving…"
          : sender
            ? requiresSignature
              ? "Sign & send to customer"
              : "Complete & send to customer"
            : requiresSignature
              ? "Sign document"
              : "Submit form"}
      </button>
    </form>
  );
}
