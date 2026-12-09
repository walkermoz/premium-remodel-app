"use client";
import { useEffect, useRef, useState } from "react";
import {
  CalendarDays,
  List,
  Plus,
  Search,
  Check,
  Pencil,
  Trash2,
  Flag,
  ClipboardCheck,
  Truck,
  HardHat,
  CheckSquare,
  CalendarClock,
  ExternalLink,
} from "lucide-react";
import {
  workTypes,
  type Project,
  type ScopeItem,
  type Task,
  type Workspace,
  type WorkType,
} from "@/lib/types";
import {
  calendarDate,
  calendarEntries,
  type CalendarEntry,
} from "@/lib/calendar";
import {
  entryTiming,
  entryType,
  groupUpcoming,
  workToday,
  type UpcomingView,
} from "@/lib/work";
import CalendarPanel from "./calendar-panel";
import { Badge } from "./ui";
import { useRegionalFormat } from "./regional-format-context";
import {
  importedCalendarEntries,
  type ImportedCalendarEvent,
} from "@/lib/google-calendar-import";

const icons = {
  Task: CheckSquare,
  Inspection: ClipboardCheck,
  Delivery: Truck,
  "Contractor visit": HardHat,
  Milestone: Flag,
  Consultation: CalendarClock,
  "Google Calendar": CalendarDays,
};

export default function UpcomingPanel({
  workspace,
  projectId,
  view,
  onViewChange,
  onEditTask,
  onEditScope,
  onEditProject,
  onOpenProject,
  onOpenLead,
  onAddWork,
  onToggleTask,
  onDeleteTask,
  initialItemId = "",
  includeGoogleEvents = false,
}: {
  workspace: Workspace;
  projectId?: string;
  view: UpcomingView;
  onViewChange: (view: UpcomingView) => void;
  onEditTask: (task: Task) => void;
  onEditScope?: (item: ScopeItem) => void;
  onEditProject: (project: Project) => void;
  onOpenProject?: (id: string) => void;
  onOpenLead?: (id: string) => void;
  onAddWork: (date?: string, projectId?: string, workType?: WorkType) => void;
  onToggleTask: (task: Task) => void;
  onDeleteTask: (task: Task) => void;
  initialItemId?: string;
  includeGoogleEvents?: boolean;
}) {
  const regional = useRegionalFormat();
  const [query, setQuery] = useState("");
  const [projectFilter, setProjectFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("All types");
  const [statusFilter, setStatusFilter] = useState("Open");
  const [selectedDay, setSelectedDay] = useState(() =>
    workToday(new Date(), regional.timezone),
  );
  const openedItemRef = useRef("");
  const [googleEvents, setGoogleEvents] = useState<ImportedCalendarEvent[]>([]);
  const [googleError, setGoogleError] = useState("");
  useEffect(() => {
    if (!includeGoogleEvents || projectId) return;
    const controller = new AbortController();
    async function refresh() {
      if (document.visibilityState === "hidden") return;
      try {
        const response = await fetch("/api/google-calendar/events", {
          cache: "no-store",
          signal: controller.signal,
        });
        const data = await response.json();
        if (!response.ok)
          throw new Error(data.error || "Google events could not be loaded.");
        if (!controller.signal.aborted) {
          setGoogleEvents(data.events);
          setGoogleError("");
        }
      } catch (error) {
        if (!controller.signal.aborted)
          setGoogleError(
            error instanceof Error
              ? error.message
              : "Google events could not be loaded.",
          );
      }
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 60000);
    const visible = () => void refresh();
    document.addEventListener("visibilitychange", visible);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [includeGoogleEvents, projectId]);
  useEffect(() => {
    if (!initialItemId || openedItemRef.current === initialItemId) return;
    const task = workspace.tasks.find(
      (candidate) => candidate.id === initialItemId,
    );
    if (!task) return;
    openedItemRef.current = initialItemId;
    onEditTask(task);
  }, [initialItemId, onEditTask, workspace.tasks]);
  const scopedProject = projectId || projectFilter;
  const today = workToday(new Date(), regional.timezone);
  const entries = [
    ...calendarEntries(workspace, scopedProject, true, true),
    ...(!scopedProject && includeGoogleEvents
      ? importedCalendarEntries(googleEvents)
      : []),
  ]
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        (
          a.google?.startTime ||
          a.task?.startTime ||
          a.lead?.quoteStartTime ||
          "99:99"
        ).localeCompare(
          b.google?.startTime ||
            b.task?.startTime ||
            b.lead?.quoteStartTime ||
            "99:99",
        ),
    )
    .filter((entry) => {
      const contractor = workspace.contractors.find(
        (c) => c.id === (entry.task || entry.scope)?.contractorId,
      );
      return (
        (statusFilter === "All work" ||
          (statusFilter === "Completed"
            ? entry.completed
            : !entry.completed)) &&
        (typeFilter === "All types" || entryType(entry) === typeFilter) &&
        `${entry.title} ${entry.project?.name || ""} ${entry.contact?.address || ""} ${entry.contact?.phone || ""} ${entry.task?.description || entry.scope?.details || ""} ${contractor?.name || ""} ${contractor?.company || ""}`
          .toLowerCase()
          .includes(query.trim().toLowerCase())
      );
    });
  const groups = groupUpcoming(entries, today);
  const hasFilters =
    query ||
    projectFilter ||
    typeFilter !== "All types" ||
    statusFilter !== "Open";
  function resetFilters() {
    setQuery("");
    setProjectFilter("");
    setTypeFilter("All types");
    setStatusFilter("Open");
  }
  function openEntry(entry: CalendarEntry) {
    if (entry.google)
      window.open(entry.google.url, "_blank", "noopener,noreferrer");
    else if (entry.lead) onOpenLead?.(entry.lead.id);
    else if (entry.scope) onEditScope?.(entry.scope);
    else if (entry.task) onEditTask(entry.task);
    else if (entry.project) onEditProject(entry.project);
  }

  return (
    <section
      className="upcoming-panel"
      aria-label={
        projectId ? "Project upcoming work" : "Workspace upcoming work"
      }
    >
      <div className="upcoming-toolbar">
        <div
          className="upcoming-view-toggle"
          role="group"
          aria-label="Upcoming view"
        >
          {(["List", "Calendar"] as const).map((mode) => {
            const Icon = mode === "List" ? List : CalendarDays;
            return (
              <button
                key={mode}
                aria-pressed={view === mode}
                onClick={() => onViewChange(mode)}
              >
                <Icon size={16} />
                {mode}
              </button>
            );
          })}
        </div>
        <button
          className="button primary"
          disabled={!workspace.projects.length}
          onClick={() =>
            onAddWork(
              view === "Calendar" ? selectedDay : undefined,
              scopedProject || undefined,
              workTypes.includes(typeFilter as WorkType)
                ? (typeFilter as WorkType)
                : undefined,
            )
          }
        >
          <Plus size={16} />
          Add item
        </button>
      </div>
      <div className="upcoming-filters">
        <label className="upcoming-search">
          <Search size={15} />
          <span className="sr-only">Search upcoming work</span>
          <input
            type="search"
            placeholder="Search work or contractor…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        {!projectId && (
          <label>
            <span className="sr-only">Filter by project</span>
            <select
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
            >
              <option value="">All projects</option>
              {workspace.projects.map((p) => (
                <option value={p.id} key={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          <span className="sr-only">Filter by work type</span>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
          >
            {[
              "All types",
              ...workTypes,
              "Milestone",
              ...(!projectId && includeGoogleEvents ? ["Google Calendar"] : []),
            ].map((type) => (
              <option key={type}>{type}</option>
            ))}
          </select>
        </label>
        <label>
          <span className="sr-only">Work status</span>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            {["Open", "Completed", "All work"].map((status) => (
              <option key={status}>{status}</option>
            ))}
          </select>
        </label>
        {!!hasFilters && (
          <button className="text-button link" onClick={resetFilters}>
            Clear filters
          </button>
        )}
      </div>
      <p className="upcoming-context">
        Items, visits, and project milestones{" "}
        <span>· Times in Eastern Time</span>
      </p>
      {googleError && (
        <p className="alert" role="alert">
          {googleError}
        </p>
      )}
      {!scopedProject && includeGoogleEvents && googleEvents.length > 0 && (
        <p className="generation-note">
          Your Google events are visible only to you. Open a Google event to
          edit it in Google Calendar.
        </p>
      )}
      {view === "Calendar" ? (
        <CalendarPanel
          workspace={workspace}
          projectId={projectId}
          entries={entries}
          selectedDay={selectedDay}
          onSelectDay={setSelectedDay}
          onEditTask={onEditTask}
          onEditScope={onEditScope}
          onEditProject={onEditProject}
          onOpenProject={onOpenProject}
          onOpenLead={onOpenLead}
          onToggleTask={onToggleTask}
        />
      ) : (
        <div className="upcoming-list">
          {!groups.length && (
            <div className="upcoming-empty">
              <CalendarDays size={25} />
              <h3>
                {!workspace.projects.length
                  ? "Create a project to start scheduling work"
                  : hasFilters
                    ? "No work matches these filters"
                    : "Your schedule is clear"}
              </h3>
              <p>
                {!workspace.projects.length
                  ? "Add your first project from Projects."
                  : hasFilters
                    ? "Try another project, type, or status."
                    : "Add an item, inspection, delivery, or contractor visit to get started."}
              </p>
            </div>
          )}
          {groups.map(([name, items]) => (
            <section
              className={`upcoming-group ${name === "Overdue" ? "upcoming-overdue" : ""}`}
              aria-label={name}
              key={name}
            >
              <div className="upcoming-group-heading">
                <h3>{name}</h3>
                <span>{items.length}</span>
              </div>
              <ul>
                {items.map((entry) => {
                  const type = entryType(entry);
                  const Icon = icons[type];
                  const contractor = workspace.contractors.find(
                    (c) => c.id === (entry.task || entry.scope)?.contractorId,
                  );
                  const date = entry.date
                    ? regional.date(calendarDate(entry.date), {
                        month: "short",
                        day: "numeric",
                        ...(entry.date.slice(0, 4) !== today.slice(0, 4)
                          ? { year: "numeric" }
                          : {}),
                      })
                    : "No date";
                  return (
                    <li
                      key={entry.id}
                      className={`upcoming-row ${entry.completed ? "is-completed" : ""}`}
                    >
                      <div className="upcoming-date">
                        <strong>{name === "Today" ? "Today" : date}</strong>
                        <span>{entryTiming(entry)}</span>
                      </div>
                      <div className="upcoming-work-body">
                        <div className="upcoming-work-type">
                          <Icon size={13} />
                          {type}
                          {entry.task?.priority === "High" && (
                            <span className="upcoming-high-priority">
                              High priority
                            </span>
                          )}
                        </div>
                        <button
                          className="upcoming-work-title"
                          onClick={() => openEntry(entry)}
                        >
                          {entry.title}
                        </button>
                        <div className="upcoming-work-meta">
                          {entry.google && (
                            <span>
                              Only you ·{" "}
                              {entry.google.calendar === "personal"
                                ? "Personal Google calendar"
                                : "Company Google calendar"}
                            </span>
                          )}
                          {!projectId &&
                            onOpenProject &&
                            (entry.project ? (
                              <button
                                onClick={() => onOpenProject(entry.project!.id)}
                              >
                                {entry.project.name}
                              </button>
                            ) : entry.lead ? (
                              <button
                                onClick={() => onOpenLead?.(entry.lead!.id)}
                              >
                                Lead · {entry.lead.name}
                              </button>
                            ) : null)}
                          {(entry.task || entry.scope) && (
                            <span>{contractor?.name || "None"}</span>
                          )}
                          {(entry.task || entry.scope) && (
                            <Badge
                              status={(entry.task || entry.scope)!.status}
                            />
                          )}
                        </div>
                      </div>
                      <div className="upcoming-row-actions">
                        <button
                          className="icon-button"
                          aria-label={`${entry.google ? "Open in Google Calendar" : "Edit"} ${entry.title}`}
                          onClick={() => openEntry(entry)}
                        >
                          {entry.google ? (
                            <ExternalLink size={14} />
                          ) : (
                            <Pencil size={14} />
                          )}
                        </button>
                        {entry.task && (
                          <>
                            <button
                              className="icon-button delete-action"
                              aria-label={`Delete ${entry.title}`}
                              onClick={() => onDeleteTask(entry.task!)}
                            >
                              <Trash2 size={14} />
                            </button>
                            <button
                              className={`task-check ${entry.completed ? "checked" : ""}`}
                              aria-label={`${entry.completed ? "Reopen" : "Complete"} ${entry.title}`}
                              onClick={() => onToggleTask(entry.task!)}
                            >
                              {entry.completed && <Check size={14} />}
                            </button>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}
