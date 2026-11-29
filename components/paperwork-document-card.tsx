import type { ReactNode } from "react";
import { FileText } from "lucide-react";
import type { PaperworkConfiguration } from "@/lib/paperwork-schema";

export default function PaperworkDocumentCard({
  title,
  description,
  status,
  statusLabel,
  configuration,
  recipients,
  templateVersion,
  completedAt,
  actions,
  managementActions,
}: {
  title: string;
  description: string;
  status: string;
  statusLabel: string;
  configuration: Pick<PaperworkConfiguration, "audience" | "completion">;
  recipients: { name: string; email?: string }[];
  templateVersion?: number;
  completedAt?: string;
  actions: ReactNode;
  managementActions?: ReactNode;
}) {
  return (
    <article className="paperwork-row">
      <div className="paperwork-row-content">
        <FileText size={20} />
        <div>
          <h3>{title}</h3>
          <p>{description}</p>
          {templateVersion !== undefined && (
            <small>
              Template version {templateVersion}
              {completedAt
                ? ` · Completed ${new Date(completedAt).toLocaleDateString()}`
                : ""}
            </small>
          )}
        </div>
        <span className={`paperwork-status is-${status}`}>{statusLabel}</span>
      </div>
      {actions}
      <details>
        <summary>Details & history</summary>
        <p>
          {configuration.audience === "staff"
            ? "Staff only"
            : "Customer paperwork"}
          {" · "}
          {configuration.completion === "signature"
            ? "Signatures required"
            : configuration.completion === "form"
              ? "Answers required"
              : "For review"}
        </p>
        <p>
          {recipients
            .map(
              (recipient) =>
                `${recipient.name}${recipient.email ? ` (${recipient.email})` : ""}`,
            )
            .join(" · ")}
        </p>
        {status === "draft" && <p>Not sent.</p>}
        {managementActions}
      </details>
    </article>
  );
}
