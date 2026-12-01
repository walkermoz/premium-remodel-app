"use client";

export default function WorkflowIntakeCaptchaFields({
  value,
  disabled,
  secrets,
  onChange,
}: {
  value: unknown;
  disabled: boolean;
  secrets: Array<{ id: string; label: string }>;
  onChange: (value: Record<string, unknown>) => void;
}) {
  const policy =
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  const enabled = policy.enabled === true;
  const update = (patch: Record<string, unknown>) =>
    onChange({ ...policy, ...patch });
  return (
    <div className="workflow-schedule-editor">
      <div className="workflow-inspector-section-title">
        <span>CAPTCHA verification</span>
        <small className="workflow-condition-help">Before intake</small>
      </div>
      <label className="workflow-checkbox-row">
        <input
          type="checkbox"
          checked={enabled}
          disabled={disabled}
          onChange={(event) => update({ enabled: event.target.checked })}
        />
        <span>Require CAPTCHA for this trigger</span>
      </label>
      <p className="workflow-condition-help">
        Verify visitors before accepting a submission or creating contacts and
        leads. Changes take effect when this workflow is published.
      </p>
      {enabled && (
        <>
          <label className="workflow-field">
            <span>Turnstile secret</span>
            <select
              value={String(policy.secretId || "")}
              disabled={disabled}
              onChange={(event) => update({ secretId: event.target.value })}
            >
              <option value="">Choose an organization secret</option>
              {typeof policy.secretId === "string" &&
                policy.secretId &&
                !secrets.some((secret) => secret.id === policy.secretId) && (
                  <option value={policy.secretId}>
                    Unavailable saved secret
                  </option>
                )}
              {secrets.map((secret) => (
                <option key={secret.id} value={secret.id}>
                  {secret.label}
                </option>
              ))}
            </select>
          </label>
          <p className="workflow-condition-help">
            Save the private Cloudflare key in this business’s Workflow secrets,
            then select it here. Each business uses its own connection.
          </p>
          <label className="workflow-field">
            <span>Allowed website hostnames</span>
            <textarea
              rows={3}
              placeholder={"example.com\nwww.example.com"}
              value={
                Array.isArray(policy.allowedHostnames)
                  ? policy.allowedHostnames.join("\n")
                  : ""
              }
              disabled={disabled}
              onChange={(event) =>
                update({ allowedHostnames: event.target.value.split(/\r?\n/) })
              }
            />
          </label>
          <p className="workflow-condition-help">
            One exact hostname per line, including any preview hostname you use.
            Also allow these hostnames in Cloudflare.
          </p>
          <label className="workflow-field">
            <span>Verification action</span>
            <input
              value={String(policy.expectedAction ?? "lead_form")}
              maxLength={32}
              disabled={disabled}
              onChange={(event) =>
                update({ expectedAction: event.target.value })
              }
            />
          </label>
          <label className="workflow-field">
            <span>CAPTCHA token field</span>
            <input
              value={String(policy.tokenField ?? "turnstile_token")}
              disabled={disabled}
              onChange={(event) => update({ tokenField: event.target.value })}
            />
          </label>
          <label className="workflow-field">
            <span>Public site key (optional)</span>
            <input
              value={String(policy.siteKey || "")}
              disabled={disabled}
              onChange={(event) => update({ siteKey: event.target.value })}
            />
          </label>
          <p className="workflow-condition-help">
            Your website’s widget must use the matching public site key and
            verification action, and send its token in this field. Tokens are
            checked once at intake and excluded from workflow payloads.
          </p>
        </>
      )}
    </div>
  );
}
