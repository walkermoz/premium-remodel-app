"use client";
import type {
  CustomFieldsSettings,
  CustomFieldTarget,
  CustomFieldValues,
} from "@/lib/custom-fields";

export default function InternalCustomFields({
  settings,
  target,
  values = {},
}: {
  settings: CustomFieldsSettings;
  target: CustomFieldTarget;
  values?: CustomFieldValues;
}) {
  const fields = settings.fields.filter(
    (field) => field.target === target && !field.archived,
  );
  const retired = Object.entries(values).filter(
    ([id, value]) => value && !fields.some((field) => field.id === id),
  );
  if (!fields.length && !retired.length) return null;
  return (
    <fieldset className="customer-record-fields">
      <legend>
        Internal custom fields <span>Staff only</span>
      </legend>
      <div className="form-grid">
        {fields.map((field) => (
          <label key={field.id}>
            {field.label}
            <input
              name={`custom_${field.id}`}
              defaultValue={values[field.id] || ""}
              maxLength={2000}
            />
          </label>
        ))}
      </div>
      {retired.length > 0 && (
        <details>
          <summary>Retired field values</summary>
          {retired.map(([id, value]) => (
            <label key={id}>
              {settings.fields.find((field) => field.id === id)?.label ||
                "Retired field"}
              <textarea rows={2} value={value} readOnly />
            </label>
          ))}
        </details>
      )}
    </fieldset>
  );
}
