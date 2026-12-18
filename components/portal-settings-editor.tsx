import type { PortalSettings } from "@/lib/portal-settings";

export function PortalSettingsEditor({
  value,
  onChange,
  disabled,
  payments,
  invoices,
}: {
  value: PortalSettings;
  onChange: (next: PortalSettings) => void;
  disabled: boolean;
  payments: boolean;
  invoices: boolean;
}) {
  function toggle(
    key: "schedule" | "descriptions" | "requests" | "invoices" | "wallet",
    label: string,
  ) {
    return (
      <label className="business-option">
        <input
          type="checkbox"
          checked={value[key]}
          disabled={disabled}
          onChange={(e) => onChange({ ...value, [key]: e.target.checked })}
        />
        {label}
      </label>
    );
  }
  return (
    <div className="business-settings-content">
      <div className="settings-field-group">
        <div>
          <strong>Project calendar</strong>
          <span>
            Only approved work appears. Archived and hidden scope items stay
            private.
          </span>
        </div>
        <div className="settings-field-stack">
          {toggle("schedule", "Show project schedules")}
          {value.schedule && (
            <>
              <label>
                Tasks on the calendar
                <select
                  disabled={disabled}
                  value={value.tasks}
                  onChange={(e) =>
                    onChange({
                      ...value,
                      tasks: e.target.value as PortalSettings["tasks"],
                    })
                  }
                >
                  <option value="all">
                    All tasks except those marked private
                  </option>
                  <option value="shared">
                    Only tasks marked for customers
                  </option>
                  <option value="none">
                    No tasks, just scheduled scope items
                  </option>
                </select>
              </label>
              {toggle(
                "descriptions",
                "Include task descriptions and scope details",
              )}
            </>
          )}
        </div>
      </div>
      <div className="settings-field-group">
        <div>
          <strong>Customer actions</strong>
          <span>
            Shared quotes and paperwork stay available through their existing
            links.
          </span>
        </div>
        <div className="settings-field-stack">
          {toggle("requests", "Allow new service requests")}
          {invoices && toggle("invoices", "Show contract invoices")}
          {payments &&
            toggle("wallet", "Allow customers to save payment methods")}
        </div>
      </div>
      <div className="settings-field-group">
        <div>
          <strong>Contact us</strong>
          <span>
            Display only. This never limits bookings or automated messages.
          </span>
        </div>
        <label>
          Working hours
          <textarea
            rows={3}
            maxLength={350}
            value={value.workingHours}
            disabled={disabled}
            placeholder="Monday–Friday, 8 am–5 pm"
            onChange={(e) =>
              onChange({ ...value, workingHours: e.target.value })
            }
          />
          <small className="footnote">Leave blank to hide hours.</small>
        </label>
      </div>
    </div>
  );
}
