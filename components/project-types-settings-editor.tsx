"use client";

import { useState } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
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
  const [edit, setEdit] = useState<{
    index: number;
    before: ProjectTypesSettings;
    text: string;
  } | null>(null);

  const { options, defaultType } = edit?.before ?? value;
  const defaultIndex = options.indexOf(defaultType);
  const rows = edit?.index === options.length ? [...options, ""] : options;

  function validationError(text: string) {
    const name = text.trim().toLowerCase();
    if (!name) return "Enter a project type.";
    if (
      options.some(
        (option, i) => i !== edit?.index && option.toLowerCase() === name,
      )
    )
      return "This project type already exists.";
    return "";
  }
  const error = edit ? validationError(edit.text) : "";

  // Publish valid edits immediately for Save changes and section navigation.
  // Keep incomplete input local so it can't leave a blank or duplicate row behind.
  function rename(input: HTMLInputElement) {
    if (!edit) return;
    const text = input.value;
    const problem = validationError(text);
    input.setCustomValidity(problem);
    setEdit({ ...edit, text });
    if (problem) return onChange(edit.before);
    const updated = [...options];
    updated[edit.index] = text.trim();
    onChange({
      options: updated,
      defaultType: updated[defaultIndex],
    });
  }
  function finish(cancel = false) {
    if (!edit || (!cancel && error)) return;
    if (cancel) onChange(edit.before);
    setEdit(null);
  }

  return (
    <div className="settings-field-group">
      <div>
        <strong>Project types</strong>
        <span>
          Used for quotes, projects, and door-to-door leads. Select a row to set
          the default.
        </span>
      </div>
      <div className="project-type-editor">
        <div className="project-type-toolbar">
          <strong>
            {options.length} {options.length === 1 ? "type" : "types"}
          </strong>
          <button
            type="button"
            className="button secondary small"
            disabled={disabled || !!edit || options.length >= 50}
            onClick={() =>
              setEdit({ index: options.length, before: value, text: "" })
            }
          >
            <Plus size={14} /> Add project type
          </button>
        </div>
        <ul aria-label="Project types">
          {rows.map((item, i) => (
            <li key={i}>
              {edit?.index === i ? (
                <>
                  <input
                    type="text"
                    aria-label="Project type name"
                    placeholder="Project type name"
                    autoFocus
                    required
                    maxLength={80}
                    disabled={disabled}
                    value={edit.text}
                    aria-invalid={!!edit.text && !!error}
                    onChange={(event) => rename(event.currentTarget)}
                    onKeyDown={(event) => {
                      if (event.nativeEvent.isComposing) return;
                      if (event.key === "Enter" || event.key === "Escape") {
                        event.preventDefault();
                        finish(event.key === "Escape");
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="icon-button"
                    disabled={disabled || !!error}
                    aria-label="Done editing"
                    title="Done"
                    onClick={() => finish()}
                  >
                    <Check size={16} />
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    disabled={disabled}
                    aria-label="Cancel editing"
                    title="Cancel"
                    onClick={() => finish(true)}
                  >
                    <X size={16} />
                  </button>
                  {error && edit.text && <small role="alert">{error}</small>}
                </>
              ) : (
                <>
                  <label>
                    <input
                      type="radio"
                      name="project-type-default"
                      aria-label={"Set " + item + " as default"}
                      checked={i === defaultIndex}
                      disabled={disabled || !!edit}
                      onChange={() => onChange({ ...value, defaultType: item })}
                    />
                    <span>{item}</span>
                    {i === defaultIndex && <small>Default</small>}
                  </label>
                  <button
                    type="button"
                    className="icon-button"
                    disabled={disabled || !!edit}
                    title="Rename"
                    aria-label={"Rename " + item}
                    onClick={() =>
                      setEdit({ index: i, before: value, text: item })
                    }
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    type="button"
                    className="icon-button delete-action"
                    disabled={disabled || !!edit || options.length === 1}
                    title={
                      options.length === 1
                        ? "Keep at least one project type"
                        : "Remove"
                    }
                    aria-label={"Remove " + item}
                    onClick={() => {
                      const remaining = options.filter(
                        (_, index) => index !== i,
                      );
                      onChange({
                        options: remaining,
                        defaultType:
                          i === defaultIndex ? remaining[0] : defaultType,
                      });
                    }}
                  >
                    <Trash2 size={15} />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
        <p>
          {options.length >= 50 && "Maximum of 50 types. "}Renaming or removing
          a type keeps its original name on existing work.
        </p>
      </div>
    </div>
  );
}
