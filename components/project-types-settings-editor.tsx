"use client";
import type { ProjectTypesSettings } from "@/lib/project-types";

export function ProjectTypesSettingsEditor({
  value,
  onChange,
  disabled = false,
}: {
  value: ProjectTypesSettings;
  onChange: (value: ProjectTypesSettings) => void;
  disabled?: boolean;
}) {
  return (
    <div className="settings-field-group">
      <div>
        <strong>Project types</strong>
        <span>
          Used when creating quotes, projects, and door-to-door leads.
        </span>
      </div>
      <div className="settings-field-stack">
        <label>
          Available project types
          <textarea
            rows={8}
            disabled={disabled}
            value={value.options.join("\n")}
            onChange={(event) => {
              const options = event.target.value.split("\n");
              onChange({
                options,
                defaultType: options.includes(value.defaultType)
                  ? value.defaultType
                  : options.find((item) => item.trim()) || "",
              });
            }}
          />
          <small className="footnote">
            One type per line, up to 50. Removing or renaming a type keeps the
            original label on existing work.
          </small>
        </label>
        <label>
          Default project type
          <select
            value={value.defaultType}
            disabled={disabled}
            onChange={(event) =>
              onChange({ ...value, defaultType: event.target.value })
            }
          >
            {value.options.filter(Boolean).map((option, index) => (
              <option key={`${index}-${option}`}>{option}</option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}
