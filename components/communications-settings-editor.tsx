"use client";

import { useState } from "react";
import {
  renderCommunicationTemplate,
  communicationTemplateVariables,
  type CommunicationsSettings,
} from "@/lib/communications-settings";

const templates = [
  {
    id: "quote",
    title: "Sending a quote",
    subject: "quoteSubjectTemplate",
    body: "quoteBodyTemplate",
    description:
      "Starting text for the quote email composer. You can edit it before sending.",
  },
  {
    id: "paperwork",
    title: "Paperwork invitations",
    subject: "paperworkSubjectTemplate",
    body: "paperworkBodyTemplate",
    description: "Email sent when you share a document for completion.",
  },
  {
    id: "portal",
    title: "Customer portal sign-in",
    subject: "portalSubjectTemplate",
    body: "portalBodyTemplate",
    description:
      "Sent when a customer requests access. The app adds a private link and its expiration.",
  },
  {
    id: "lead",
    title: "Website lead acknowledgements",
    subject: "leadSubjectTemplate",
    body: "leadBodyTemplate",
    description:
      "Defaults for lead acknowledgements. A workflow’s customized message takes precedence.",
  },
] as const;

export default function CommunicationsSettingsEditor({
  value,
  businessName,
  disabled,
  onChange,
}: {
  value: CommunicationsSettings;
  businessName: string;
  disabled: boolean;
  onChange: (value: CommunicationsSettings) => void;
}) {
  const [preview, setPreview] = useState<string | null>(null);
  const sample = {
    "business.name": businessName,
    "customer.name": "Jordan Taylor",
    "customer.firstName": "Jordan",
    "recipient.name": "Jordan Taylor",
    "recipient.firstName": "Jordan",
    "quote.name": "Home improvement project",
    "sender.firstName": "Alex",
    "paperwork.name": "Project agreement",
    "project.type": "home improvement",
  };
  function update(key: keyof CommunicationsSettings, next: string) {
    onChange({ ...value, [key]: next });
  }
  return (
    <div className="business-settings-content">
      <div className="business-panel-intro">
        <h3>Email & text</h3>
        <p>
          Company defaults for new messages. Existing campaign drafts and
          customized workflow messages keep their own text.
        </p>
      </div>
      <div className="settings-field-group">
        <div>
          <strong>Email presentation</strong>
          <span>
            Your company details and logos come from Company and Branding.
          </span>
        </div>
        <div className="settings-field-stack">
          <label>
            Default email format
            <select
              value={value.defaultEmailFormat}
              disabled={disabled}
              onChange={(event) =>
                update("defaultEmailFormat", event.target.value)
              }
            >
              <option value="branded">
                Branded — company header and styling
              </option>
              <option value="text">Plain — simple message</option>
            </select>
          </label>
          <label>
            Company signature fallback
            <textarea
              rows={4}
              maxLength={2000}
              value={value.plainSignature}
              disabled={disabled}
              onChange={(event) => update("plainSignature", event.target.value)}
              placeholder="Your name, title, and contact details"
            />
            <small className="footnote">
              Plain emails use this fallback. When a plain marketing email has a
              Gmail sender signature, that sender’s signature takes priority.
            </small>
          </label>
        </div>
      </div>
      <div className="message-template-list">
        {templates.map((template) => (
          <details
            className="settings-template"
            key={template.id}
            open={template.id === "quote" ? true : undefined}
          >
            <summary>{template.title}</summary>
            <div className="settings-field-stack">
              <p className="footnote">{template.description}</p>
              <label>
                Subject
                <input
                  value={value[template.subject]}
                  maxLength={180}
                  disabled={disabled}
                  onChange={(event) =>
                    update(template.subject, event.target.value)
                  }
                />
              </label>
              <label>
                Message
                <textarea
                  rows={7}
                  value={value[template.body]}
                  maxLength={5000}
                  disabled={disabled}
                  onChange={(event) =>
                    update(template.body, event.target.value)
                  }
                />
              </label>
              <p className="settings-variable-help">
                Available variables:{" "}
                {communicationTemplateVariables[template.id].map((variable) => (
                  <code key={variable}>{`{{${variable}}}`}</code>
                ))}
              </p>
              {template.id === "lead" && (
                <label>
                  Text message
                  <textarea
                    rows={4}
                    maxLength={1600}
                    value={value.leadSmsTemplate}
                    disabled={disabled}
                    onChange={(event) =>
                      update("leadSmsTemplate", event.target.value)
                    }
                  />
                </label>
              )}
              <button
                type="button"
                className="button secondary small-button"
                aria-expanded={preview === template.id}
                onClick={() =>
                  setPreview(preview === template.id ? null : template.id)
                }
              >
                {preview === template.id
                  ? "Hide sample"
                  : template.id === "paperwork"
                    ? "Preview with sample recipient"
                    : "Preview with sample customer"}
              </button>
              {preview === template.id && (
                <div className="settings-message-sample">
                  <span className="eyebrow">SAMPLE MESSAGE</span>
                  <strong>
                    {renderCommunicationTemplate(
                      value[template.subject],
                      sample,
                    )}
                  </strong>
                  <p>
                    {renderCommunicationTemplate(value[template.body], sample)}
                  </p>
                  <small>
                    Secure links and document attachments are added when
                    sending.
                  </small>
                </div>
              )}
            </div>
          </details>
        ))}
      </div>
    </div>
  );
}
