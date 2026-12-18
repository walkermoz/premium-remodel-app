"use client";
import { useState } from "react";
import {
  customFieldTargets,
  type CustomFieldsSettings,
  type CustomFieldTarget,
} from "@/lib/custom-fields";

export function CustomFieldsSettingsEditor({
  value,
  onChange,
  disabled = false,
}: {
  value: CustomFieldsSettings;
  onChange: (value: CustomFieldsSettings) => void;
  disabled?: boolean;
}) {
  const [target, setTarget] = useState<CustomFieldTarget>("contact");
  const [label, setLabel] = useState("");
  return (
    <div className="business-settings-content">
      <p>
        Optional text fields for your team. These values stay inside the staff
        workspace and are excluded from customer documents and portals.
      </p>
      <div className="form-grid">
        <label>
          Record type
          <select
            value={target}
            disabled={disabled}
            onChange={(event) =>
              setTarget(event.target.value as CustomFieldTarget)
            }
          >
            {customFieldTargets.map((type) => (
              <option key={type} value={type}>
                {type[0].toUpperCase() + type.slice(1)}
              </option>
            ))}
          </select>
        </label>
        <label>
          New field label
          <input
            value={label}
            maxLength={120}
            disabled={disabled}
            onChange={(event) => setLabel(event.target.value)}
          />
        </label>
        <button
          type="button"
          className="button secondary"
          disabled={disabled || !label.trim() || value.fields.length >= 100}
          onClick={() => {
            onChange({
              fields: [
                ...value.fields,
                {
                  id: crypto.randomUUID(),
                  label: label.trim(),
                  target,
                  archived: false,
                },
              ],
            });
            setLabel("");
          }}
        >
          Add custom field
        </button>
      </div>
      {value.fields
        .filter((field) => field.target === target)
        .map((field) => (
          <div className="settings-field-group" key={field.id}>
            <label>
              {field.archived ? "Retired field" : "Field label"}
              <input
                value={field.label}
                disabled={disabled}
                maxLength={120}
                onChange={(event) =>
                  onChange({
                    fields: value.fields.map((item) =>
                      item.id === field.id
                        ? { ...item, label: event.target.value }
                        : item,
                    ),
                  })
                }
              />
            </label>
            <button
              type="button"
              className="button secondary"
              disabled={disabled}
              onClick={() =>
                onChange({
                  fields: value.fields.map((item) =>
                    item.id === field.id
                      ? { ...item, archived: !item.archived }
                      : item,
                  ),
                })
              }
            >
              {field.archived ? "Restore field" : "Retire field"}
            </button>
          </div>
        ))}
      <p className="footnote">
        Retiring a field stops new entries. Existing values remain available to
        staff on their original records. Field IDs stay unchanged when labels
        are renamed.
      </p>
    </div>
  );
}
