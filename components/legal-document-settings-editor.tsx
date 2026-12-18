"use client";
import { useState } from "react";
import type {
  LegalDocumentSettings,
  LegalMsaTemplate,
} from "@/lib/legal-document-settings";
import { msaPermitChoices } from "@/lib/msa-permits";
import { useBusinessConfig } from "./business-context";

export function LegalDocumentSettingsEditor({
  value,
  onChange,
  disabled,
  projectTypes,
}: {
  value: LegalDocumentSettings;
  onChange: (value: LegalDocumentSettings) => void;
  disabled: boolean;
  projectTypes?: readonly string[];
}) {
  const business = useBusinessConfig();
  const [category, setCategory] = useState<"general" | "kitchen" | "bathroom">(
    "general",
  );
  const msa = value.msa;
  function update(patch: Partial<LegalMsaTemplate>) {
    if (msa) onChange({ ...value, msa: { ...msa, ...patch } });
  }
  if (!msa)
    return (
      <p className="generation-note">
        This business has no built-in MSA. Create and publish your own agreement
        in Paperwork; another company’s contract terms are never copied into
        this workspace.
      </p>
    );
  const steps = msa.paymentSchedules[category];
  const mappedTypes = [
    ...(projectTypes || business?.projectTypes.options || []),
    ...Object.keys(msa.scheduleByProjectType),
  ].filter(
    (type, index, all) =>
      all.findIndex(
        (candidate) => candidate.toLowerCase() === type.toLowerCase(),
      ) === index,
  );
  const assignmentKey = (type: string) =>
    Object.keys(msa.scheduleByProjectType).find(
      (key) => key.toLowerCase() === type.toLowerCase(),
    );
  return (
    <div className="settings-field-stack">
      <p className="footnote">
        MSA revision {msa.revision}. Saving changed terms creates a new revision
        for newly prepared agreements. Saved document copies and signatures keep
        their recorded terms.
      </p>
      <details className="settings-template">
        <summary>Contractor identity &amp; cancellation recipient</summary>
        <div className="settings-field-stack">
          {(
            [
              ["contractorName", "Contractor legal name"],
              ["address", "Contractor address"],
              ["entityDescription", "Legal entity description"],
              ["licenseLabel", "License description"],
            ] as const
          ).map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                disabled={disabled}
                value={msa[key]}
                maxLength={
                  key === "address"
                    ? 500
                    : key === "entityDescription"
                      ? 250
                      : 200
                }
                onChange={(event) => update({ [key]: event.target.value })}
              />
            </label>
          ))}
          <label>
            Cancellation notice recipient and address
            <textarea
              disabled={disabled}
              rows={4}
              maxLength={1000}
              value={msa.cancellationRecipient}
              onChange={(event) =>
                update({ cancellationRecipient: event.target.value })
              }
            />
          </label>
          <p className="footnote">
            These legal identity fields are saved with the agreement separately
            from the company’s display name and marketing contact information.
          </p>
        </div>
      </details>
      <details className="settings-template">
        <summary>Default payment milestones</summary>
        <div className="settings-field-stack">
          <details className="settings-template">
            <summary>Project type assignments</summary>
            <div className="settings-field-stack">
              {mappedTypes.map((type) => (
                <label key={type}>
                  {type}
                  <select
                    disabled={disabled}
                    value={
                      msa.scheduleByProjectType[assignmentKey(type) || type] ||
                      "general"
                    }
                    onChange={(event) => {
                      const mapping = { ...msa.scheduleByProjectType };
                      delete mapping[assignmentKey(type) || type];
                      if (event.target.value !== "general")
                        mapping[type] = event.target.value as
                          "kitchen" | "bathroom";
                      update({ scheduleByProjectType: mapping });
                    }}
                  >
                    <option value="general">Other projects schedule</option>
                    <option value="kitchen">Kitchen schedule</option>
                    <option value="bathroom">Bathroom schedule</option>
                  </select>
                </label>
              ))}
              <p className="footnote">
                Assignments use the exact project type, never the project’s
                name. Unassigned types use the Other projects schedule.
              </p>
            </div>
          </details>
          <label>
            Milestone schedule
            <select
              value={category}
              onChange={(event) =>
                setCategory(event.target.value as typeof category)
              }
            >
              <option value="general">Other projects</option>
              <option value="kitchen">Kitchen</option>
              <option value="bathroom">Bathroom</option>
            </select>
          </label>
          {steps.map((step, index) => (
            <div className="form-grid" key={step.id}>
              <label>
                Milestone {index + 1}
                <input
                  disabled={disabled}
                  maxLength={500}
                  value={step.milestone}
                  onChange={(event) =>
                    update({
                      paymentSchedules: {
                        ...msa.paymentSchedules,
                        [category]: steps.map((row, position) =>
                          position === index
                            ? { ...row, milestone: event.target.value }
                            : row,
                        ),
                      },
                    })
                  }
                />
              </label>
              <label>
                Percent
                <input
                  disabled={disabled}
                  type="number"
                  min={0.01}
                  max={100}
                  step={0.01}
                  value={step.percent}
                  onChange={(event) =>
                    update({
                      paymentSchedules: {
                        ...msa.paymentSchedules,
                        [category]: steps.map((row, position) =>
                          position === index
                            ? { ...row, percent: Number(event.target.value) }
                            : row,
                        ),
                      },
                    })
                  }
                />
              </label>
              <button
                type="button"
                className="text-button"
                disabled={disabled || steps.length <= 1}
                onClick={() =>
                  update({
                    paymentSchedules: {
                      ...msa.paymentSchedules,
                      [category]: steps.filter(
                        (_, position) => position !== index,
                      ),
                    },
                  })
                }
              >
                Remove milestone
              </button>
            </div>
          ))}
          <p className="footnote">
            Total: {steps.reduce((sum, step) => sum + step.percent, 0)}%.
            Milestones must total 100%. Quote-specific saved milestones take
            precedence.
          </p>
          <button
            type="button"
            className="button secondary"
            disabled={disabled || steps.length >= 12}
            onClick={() =>
              update({
                paymentSchedules: {
                  ...msa.paymentSchedules,
                  [category]: [
                    ...steps,
                    {
                      id: `milestone-${Date.now()}`,
                      milestone: "New milestone",
                      percent: 1,
                    },
                  ],
                },
              })
            }
          >
            Add milestone
          </button>
        </div>
      </details>
      <details className="settings-template">
        <summary>Project term defaults</summary>
        <div className="settings-field-stack">
          {(
            [
              ["exclusions", "Exclusions"],
              ["allowances", "Selections and allowances"],
              ["retainage", "Retainage"],
              ["buildersRisk", "Builder’s risk"],
              ["siteAccess", "Site access and utilities"],
              ["plans", "Plans and specifications"],
            ] as const
          ).map(([key, label]) => (
            <label key={key}>
              {label}
              <textarea
                rows={3}
                maxLength={5000}
                disabled={disabled}
                value={msa.defaultTerms[key]}
                onChange={(event) =>
                  update({
                    defaultTerms: {
                      ...msa.defaultTerms,
                      [key]: event.target.value,
                    },
                  })
                }
              />
            </label>
          ))}
          <label>
            Default permit responsibility
            <select
              disabled={disabled}
              value={msa.permitResponsibility}
              onChange={(event) =>
                update({
                  permitResponsibility: event.target
                    .value as LegalMsaTemplate["permitResponsibility"],
                })
              }
            >
              {msaPermitChoices(msa.permitResponsibility).map((choice) => (
                <option key={choice.value} value={choice.value}>
                  {choice.label}
                </option>
              ))}
            </select>
          </label>
          <p className="footnote">
            Project-specific entries remain authoritative. Quoted exclusions or
            allowances may still require review before signing.
          </p>
        </div>
      </details>
      <details className="settings-template">
        <summary>General terms document</summary>
        <div className="settings-field-stack">
          <p className="footnote">
            Edit the ordered paragraphs and headings used in Exhibit A. This
            changes new agreement revisions only.
          </p>
          {msa.generalTerms.map((block, index) => (
            <label key={index}>
              Paragraph {index + 1}
              <select
                disabled={disabled}
                value={block.style}
                onChange={(event) =>
                  update({
                    generalTerms: msa.generalTerms.map((row, position) =>
                      position === index
                        ? {
                            ...row,
                            style: event.target.value as typeof block.style,
                          }
                        : row,
                    ),
                  })
                }
              >
                {["normal", "Heading 1", "Heading 2"].map((style) => (
                  <option key={style}>{style}</option>
                ))}
              </select>
              <textarea
                disabled={disabled}
                rows={block.text.length > 350 ? 5 : 2}
                maxLength={10000}
                value={block.text}
                onChange={(event) =>
                  update({
                    generalTerms: msa.generalTerms.map((row, position) =>
                      position === index
                        ? { ...row, text: event.target.value }
                        : row,
                    ),
                  })
                }
              />
              <button
                type="button"
                className="text-button"
                disabled={disabled || msa.generalTerms.length <= 1}
                onClick={() =>
                  update({
                    generalTerms: msa.generalTerms.filter(
                      (_, position) => position !== index,
                    ),
                  })
                }
              >
                Remove paragraph
              </button>
            </label>
          ))}
          <button
            type="button"
            className="button secondary"
            disabled={disabled || msa.generalTerms.length >= 400}
            onClick={() =>
              update({
                generalTerms: [
                  ...msa.generalTerms,
                  { style: "normal", text: "" },
                ],
              })
            }
          >
            Add paragraph
          </button>
        </div>
      </details>
      <label>
        New contract invoice prefix
        <input
          value={value.invoice.numberPrefix}
          disabled={disabled}
          maxLength={20}
          onChange={(event) =>
            onChange({
              ...value,
              invoice: { numberPrefix: event.target.value },
            })
          }
        />
        <small className="footnote">
          Saved with newly prepared agreements. Existing contract invoice
          numbers remain unchanged.
        </small>
      </label>
    </div>
  );
}
