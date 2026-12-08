"use client";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  MapPin,
  Pencil,
  Plus,
  Download,
  CalendarDays,
  Clock3,
  ArrowUpRight,
  ListChecks,
  MessageSquare,
  ImageIcon,
  LayoutDashboard,
  FileSignature,
  TriangleAlert,
  StickyNote,
  Share2,
  Trash2,
} from "lucide-react";
import type {
  Attachment,
  Entity,
  EntityKind,
  Project,
  ScopeItem,
  Task,
  User,
  Workspace,
} from "@/lib/types";
import { projectFinances, scopeDifference } from "@/lib/project-finances";
import { isActiveScopeItem } from "@/lib/scope-archive";
import TaskList from "./task-list";
import ScopeTable from "./scope-table";
import FilesPanel from "./files-panel";
import JobActivity from "./job-activity";
import ProjectPayments from "./project-payments";
import ProjectNotes from "./project-notes";
import type { Editor } from "./entity-form";
import UpcomingPanel from "./upcoming-panel";
import { workspacePageLabel } from "@/lib/workspace-objects";
import { timeLabel, workType, type UpcomingView } from "@/lib/work";
import { contractClock } from "@/lib/project-timing";
import ClientLinkDialog from "./client-link-dialog";
import Link from "next/link";
import MsaDraftPanel from "./msa-draft-panel";
import { useRegionalFormat } from "./regional-format-context";

export const projectTabs = [
  "Overview",
  "Upcoming",
  "Scope & costs",
  "Contracts",
  "Notes",
  "Photos & files",
  "Activity",
] as const;
export type ProjectTab = (typeof projectTabs)[number];

export default function ProjectDetail({
  project,
  contractToday,
  workspace,
  user,
  demo,
  onBack,
  onEdit,
  onLogActivity,
  onLogPayment,
  onSave,
  onDelete,
  onUpload,
  onToggle,
  notify,
  tab,
  onTabChange: setTab,
  upcomingView,
  onUpcomingViewChange,
  canEditScope = true,
  initialScopeId = "",
}: {
  project: Project;
  contractToday: string;
  workspace: Workspace;
  user: User;
  demo: boolean;
  onBack: () => void;
  onEdit: (editor: Editor) => void;
  onLogActivity: (projectId: string) => void;
  onLogPayment: (projectId: string) => void;
  onSave: (
    kind: EntityKind,
    data: Record<string, unknown>,
    entity?: Entity,
    requestId?: string,
  ) => Promise<void>;
  onDelete: (kind: EntityKind, entity: Entity) => void;
  onUpload: (file: File, projectId: string) => Promise<Attachment>;
  onToggle: (task: Task) => void;
  notify: (message: string, error?: boolean) => void;
  tab: ProjectTab;
  onTabChange: (tab: ProjectTab) => void;
  upcomingView: UpcomingView;
  onUpcomingViewChange: (view: UpcomingView) => void;
  canEditScope?: boolean;
  initialScopeId?: string;
}) {
  const regional = useRegionalFormat();
  const percent = (value: number | null) =>
    value === null
      ? "—"
      : regional.number(value, {
          style: "percent",
          maximumFractionDigits: 1,
        });
  const [quoteLinkOpen, setQuoteLinkOpen] = useState(false);
  const [focusScopeId, setFocusScopeId] = useState(initialScopeId);
  function focusScope(item: ScopeItem) {
    setFocusScopeId(item.id);
    setTab("Scope & costs");
  }
  const clock = contractClock(project, contractToday, (value) =>
    regional.date(value),
  );
  const tabs = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const container = tabs.current;
    const active = container?.querySelector<HTMLElement>(
      '[aria-selected="true"]',
    );
    if (!container || !active) return;
    const bounds = container.getBoundingClientRect(),
      selected = active.getBoundingClientRect();
    if (selected.right > bounds.right)
      container.scrollLeft += selected.right - bounds.right + 12;
    else if (selected.left < bounds.left)
      container.scrollLeft += selected.left - bounds.left - 12;
  }, [tab]);
  const items = workspace.scope.filter((i) => i.projectId === project.id);
  const activeItems = items.filter(isActiveScopeItem);
  const tasks = workspace.tasks.filter((t) => t.projectId === project.id);
  const scheduledScope = activeItems.filter(
    (item) => item.dueDate && item.status !== "Done",
  );
  const files = workspace.attachments.filter((f) => f.projectId === project.id);
  const comments = workspace.comments.filter((c) => c.projectId === project.id);
  const finances = projectFinances(project, items, workspace.activities);
  const {
    total: estimated,
    costs,
    subCosts,
    materialCosts,
    margin,
    legacyDifference,
  } = finances;
  const contractPercentage = percent(finances.marginPercent);
  const done = tasks.filter((t) => t.status === "Done").length;
  const progress = tasks.length
    ? Math.round((done / tasks.length) * 100)
    : project.status === "Completed"
      ? 100
      : 0;
  const addScope = () => onEdit({ kind: "scope", projectId: project.id });
  const addTask = () => onEdit({ kind: "task", projectId: project.id });
  function exportSheet() {
    const rows: (string | number)[][] = [
      ["JOB MASTER SHEET"],
      ["Project", project.name],
      ["Address", project.address],
      ["Client", project.client],
      ["Scope total / project price", estimated],
      ...(legacyDifference
        ? [
            [
              "Previous contract amount (reference only)",
              project.contractPrice ?? "",
            ],
            ["Scope difference", legacyDifference],
          ]
        : []),
      ["Collected", finances.collected],
      ["Remaining to collect", finances.remaining],
      ["Collected percentage", percent(finances.collectedPercent)],
      ["Remaining percentage", percent(finances.remainingPercent)],
      ["Overpayment", finances.credit],
      ["Start date", project.startDate],
      ["Target completion", project.endDate],
      ["Actual completion", project.completedDate || ""],
      ["Days on contract", clock.days ?? ""],
      ["Status", project.status],
      ["Full scope of work", project.description],
      [],
      [
        "Project section",
        "Item",
        "Scope details",
        "Quantity",
        "Unit",
        "Price",
        "Subcontractor cost",
        "Material cost",
        "Profit",
        "Contractor",
        "Status",
      ],
      ...items.map((i) => [
        i.sectionName || project.category || "General scope",
        i.title,
        i.details || "",
        i.quantity,
        i.unit,
        i.estimate,
        i.subCost,
        i.materialCost ?? 0,
        scopeDifference(i),
        workspace.contractors.find((c) => c.id === i.contractorId)?.name ||
          "Unassigned",
        i.archived ? "Archived" : i.status,
      ]),
      [
        "TOTAL",
        "",
        "",
        "",
        "",
        estimated,
        subCosts,
        materialCosts,
        margin,
        "",
        "",
      ],
      [],
      [
        "Work",
        "Type",
        "Contractor",
        "Date",
        "Start time (Eastern)",
        "End time (Eastern)",
        "Priority",
        "Status",
        "Notes",
      ],
      ...tasks.map((t) => [
        t.title,
        workType(t),
        workspace.contractors.find((c) => c.id === t.contractorId)?.name ||
          "Unassigned",
        t.dueDate,
        t.startTime || "",
        t.endTime || "",
        t.priority,
        t.status,
        t.description,
      ]),
    ];
    const csv = rows
      .map((row) =>
        row
          .map((v) => {
            const text =
              typeof v === "string" && /^[\s]*[=+@\-]/.test(v)
                ? `'${v}`
                : String(v);
            return `"${text.replaceAll('"', '""')}"`;
          })
          .join(","),
      )
      .join("\r\n");
    const url = URL.createObjectURL(
      new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `${project.name.replace(/[^a-zA-Z0-9]+/g, "-")}-job-master.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify("Job master sheet exported");
  }
  const scopeTable = (
    <ScopeTable
      items={items}
      workspace={workspace}
      onAdd={addScope}
      onEdit={(item: ScopeItem) => onEdit({ kind: "scope", entity: item })}
      onDelete={(item) => onDelete("scope", item)}
      defaultSectionName={project.category || "General scope"}
      onUpdateWork={
        canEditScope ? (data, item) => onSave("scope", data, item) : undefined
      }
      focusWorkId={focusScopeId}
    />
  );
  const taskList = (limited: boolean) => (
    <TaskList
      tasks={
        limited
          ? tasks
              .filter((task) => task.status !== "Done")
              .sort(
                (a, b) =>
                  (a.dueDate || "9999").localeCompare(b.dueDate || "9999") ||
                  (a.startTime || "99:99").localeCompare(
                    b.startTime || "99:99",
                  ),
              )
              .slice(0, 5)
          : tasks
      }
      workspace={workspace}
      compact={limited}
      onAdd={addTask}
      onEdit={(task) => onEdit({ kind: "task", entity: task })}
      onToggle={onToggle}
      onDelete={(task) => onDelete("task", task)}
    />
  );
  return (
    <div className="project-detail">
      <button className="back-link" onClick={onBack}>
        <ArrowLeft size={15} />
        All projects
      </button>
      <div className="project-heading">
        <div>
          <h1>{project.name}</h1>
          <div className="project-address">
            <MapPin size={15} />
            {project.address || "No address added"}
            <span className="address-divider">·</span>
            {project.client || "No client added"}
          </div>
        </div>
        <div className="project-actions">
          {user.role === "admin" && !demo && (
            <button
              className="button secondary"
              onClick={() => setQuoteLinkOpen(true)}
            >
              <Share2 size={15} /> Customer portal URL
            </button>
          )}
          <button className="button secondary" onClick={exportSheet}>
            <Download size={15} />
            <span>Export sheet</span>
          </button>
          <button
            className="button primary"
            onClick={() => onEdit({ kind: "project", entity: project })}
          >
            <Pencil size={15} />
            Edit project
          </button>
          {user.role === "admin" && (
            <button
              className="button secondary"
              onClick={() => onDelete("project", project)}
            >
              <Trash2 size={15} />
              Delete project
            </button>
          )}
        </div>
      </div>
      {quoteLinkOpen && (
        <ClientLinkDialog
          project={project}
          kind="project"
          onClose={() => setQuoteLinkOpen(false)}
          notify={notify}
        />
      )}
      <div className="project-status-line">
        <span className="badge badge-category">
          {project.category || "Remodel"}
        </span>
        <label className="sr-only" htmlFor="project-status">
          Project status
        </label>
        <select
          id="project-status"
          className={`inline-status status-${project.status.toLowerCase().replaceAll(" ", "-")}`}
          value={project.status}
          onChange={(e) =>
            void onSave(
              "project",
              { ...project, status: e.target.value },
              project,
            ).catch((err) => notify(err.message, true))
          }
        >
          {["Planning", "In progress", "On hold", "Completed"].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <span className="muted">
          {done} of {tasks.length} items complete
        </span>
        {project.smsScheduleEnabled && (
          <span className="muted">
            Homeowner texts · {timeLabel(project.smsScheduleTime || "09:00")}
          </span>
        )}
        <span className="mini-progress">
          <i style={{ width: `${progress}%` }} />
        </span>
        <strong>{progress}%</strong>
      </div>
      <div className="project-contract-clock">
        <Clock3 size={21} aria-hidden="true" />
        <div>
          <span>Days on contract</span>
          <strong>{clock.label}</strong>
          <p>{clock.detail}</p>
        </div>
      </div>
      <div className="detail-metrics scope-metrics">
        <div>
          <span>Scope total · project price</span>
          <strong>{regional.money(estimated)}</strong>
          <small>
            {activeItems.length} active items
            {items.length > activeItems.length
              ? ` · ${items.length - activeItems.length} archived`
              : ""}
          </small>
          {legacyDifference !== 0 && (
            <p className="scope-price-warning">
              <TriangleAlert size={14} aria-hidden="true" />
              <span>
                Scope is {regional.money(Math.abs(legacyDifference))}{" "}
                {legacyDifference > 0 ? "above" : "below"} the previous contract
                amount of {regional.money(project.contractPrice!)}.
              </span>
            </p>
          )}
        </div>
        <div>
          <span>Budgeted costs</span>
          <strong>{regional.money(costs)}</strong>
          <small>Subcontractors · {regional.money(subCosts)}</small>
          <small>Materials · {regional.money(materialCosts)}</small>
        </div>
        <div>
          <span>Scope less costs</span>
          <div className="metric-value-row">
            <strong className={margin < 0 ? "is-overdue" : ""}>
              {regional.money(margin)}
            </strong>
            <span
              className={`metric-percentage ${margin < 0 ? "is-negative" : ""}`}
              title={
                estimated > 0
                  ? "Percentage of scope total remaining after subcontractor and material costs, before other project expenses"
                  : "Add scope pricing to calculate the percentage"
              }
              aria-label={
                estimated > 0
                  ? `${contractPercentage} of scope total, before other project expenses`
                  : "Percentage unavailable until scope pricing is added"
              }
            >
              {contractPercentage}
            </span>
          </div>
          <small>Before other project expenses</small>
        </div>
      </div>
      <div ref={tabs} className="detail-tabs" role="tablist">
        {[
          { name: "Overview", icon: LayoutDashboard },
          {
            name: "Upcoming",
            icon: CalendarDays,
            count:
              tasks.filter((t) => t.status !== "Done").length +
              scheduledScope.length,
          },
          { name: "Scope & costs", icon: ListChecks, count: items.length },
          {
            name: "Contracts",
            icon: FileSignature,
            count: project.quoteAcceptedAt ? 1 : 0,
          },
          { name: "Notes", icon: StickyNote, count: comments.length },
          { name: "Photos & files", icon: ImageIcon, count: files.length },
          {
            name: "Activity",
            icon: MessageSquare,
            count:
              comments.length +
              (workspace.activities || []).filter(
                (item) => item.projectId === project.id,
              ).length,
          },
        ].map((t) => (
          <button
            key={t.name}
            role="tab"
            aria-selected={tab === t.name}
            className={tab === t.name ? "active" : ""}
            onClick={() => setTab(t.name as ProjectTab)}
          >
            <t.icon size={16} />
            {workspacePageLabel(t.name)}
            {t.count !== undefined && <span>{t.count}</span>}
          </button>
        ))}
      </div>
      <div
        className="detail-tab-content"
        role="tabpanel"
        aria-label={workspacePageLabel(tab)}
      >
        <div hidden={tab !== "Notes"}>
          <ProjectNotes
            comments={comments}
            files={files}
            demo={demo}
            user={user}
            onUpload={(file) => onUpload(file, project.id)}
            onPost={(body, attachmentIds, requestId) =>
              onSave(
                "comment",
                { projectId: project.id, body, attachmentIds },
                undefined,
                requestId,
              )
            }
            onDelete={(comment) => onDelete("comment", comment)}
          />
        </div>
        {tab === "Overview" && (
          <>
            <ProjectPayments
              project={project}
              workspace={workspace}
              demo={demo}
              onLog={() => onLogPayment(project.id)}
              canCreateCardLink={user.role === "admin" && !demo}
            />
            <div className="overview-columns">
              <section className="project-brief">
                <div className="section-heading">
                  <h2>Project brief</h2>
                  <button
                    className="icon-button"
                    onClick={() => onEdit({ kind: "project", entity: project })}
                    aria-label="Edit project brief"
                  >
                    <Pencil size={15} />
                  </button>
                </div>
                <p className="scope-description">
                  {project.description ||
                    "No scope description yet. Edit the project to add the full scope of work."}
                </p>
              </section>
              <aside className="project-facts">
                <div>
                  <CalendarDays size={18} />
                  <span>
                    Start date
                    <strong>{regional.date(project.startDate)}</strong>
                  </span>
                </div>
                <div>
                  <CalendarDays size={18} />
                  <span>
                    Target completion
                    <strong>{regional.date(project.endDate)}</strong>
                  </span>
                </div>
                {project.completedDate && (
                  <div>
                    <CalendarDays size={18} />
                    <span>
                      Actual completion
                      <strong>{regional.date(project.completedDate)}</strong>
                    </span>
                  </div>
                )}
              </aside>
            </div>
            <section className="content-section">
              <div className="section-heading">
                <div>
                  <h2>
                    Scope of work{" "}
                    <span className="count-pill">{activeItems.length}</span>
                  </h2>
                  <p>Your job master sheet, broken down by item.</p>
                </div>
                <button
                  className="button secondary small-button"
                  onClick={addScope}
                >
                  <Plus size={15} />
                  Add item
                </button>
              </div>
              {scopeTable}
            </section>
            <section className="content-section">
              <div className="section-heading">
                <h2>
                  Upcoming work{" "}
                  <span className="count-pill">
                    {tasks.filter((task) => task.status !== "Done").length +
                      scheduledScope.length}
                  </span>
                </h2>
                <button
                  className="text-button link"
                  onClick={() => setTab("Upcoming")}
                >
                  View upcoming work
                  <ArrowUpRight size={15} />
                </button>
              </div>
              {scheduledScope.length > 0 && (
                <ul className="scope-scheduled-work">
                  {scheduledScope.map((item) => (
                    <li key={item.id}>
                      <button
                        className="text-button link"
                        onClick={() => focusScope(item)}
                      >
                        {item.title}
                      </button>
                      <span>
                        {regional.date(`${item.dueDate}T12:00:00`, {
                          month: "short",
                          day: "numeric",
                        })}
                        {item.endDate &&
                          item.endDate !== item.dueDate &&
                          ` - ${regional.date(`${item.endDate}T12:00:00`, { month: "short", day: "numeric" })}`}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {(tasks.length > 0 || scheduledScope.length === 0) &&
                taskList(true)}
            </section>
          </>
        )}
        {tab === "Contracts" &&
          (project.sourceQuoteId ? (
            <section className="content-section">
              <h2>Project paperwork</h2>
              <p>
                Forms, signatures and completed copies stay linked to the
                original quote.
              </p>
              <Link
                className="button secondary"
                href={`/?view=Quotes&project=${project.sourceQuoteId}&tab=paperwork`}
              >
                Open paperwork
              </Link>
            </section>
          ) : project.quoteAcceptedAt ? (
            <MsaDraftPanel
              key={`${project.id}:${JSON.stringify(project.msaPaymentSchedule)}:${project.msaPermitResponsibility || ""}:${JSON.stringify(project.msaContractTerms)}`}
              project={project}
              items={items}
              signer={user}
              demo={demo}
              onSaveTerms={(terms) =>
                onSave("project", { ...project, ...terms }, project)
              }
            />
          ) : (
            <section className="content-section" aria-label="Contracts">
              <div className="section-heading">
                <div>
                  <h2>Contracts</h2>
                  <p>
                    Agreements and signed contract documents will appear here
                    after the quote is accepted.
                  </p>
                </div>
              </div>
            </section>
          ))}
        {tab === "Upcoming" && (
          <UpcomingPanel
            workspace={workspace}
            projectId={project.id}
            view={upcomingView}
            onViewChange={onUpcomingViewChange}
            onEditTask={(task) => onEdit({ kind: "task", entity: task })}
            onEditScope={(item) => focusScope(item)}
            onEditProject={(project) =>
              onEdit({ kind: "project", entity: project })
            }
            onAddWork={(dueDate, _projectId, workType) =>
              onEdit({ kind: "task", projectId: project.id, dueDate, workType })
            }
            onToggleTask={onToggle}
            onDeleteTask={(task) => onDelete("task", task)}
          />
        )}
        {tab === "Scope & costs" && (
          <>
            <div className="section-heading">
              <div>
                <h2>Scope & cost breakdown</h2>
                <p>Amounts are totals for each item, not unit prices.</p>
              </div>
              <button className="button primary" onClick={addScope}>
                <Plus size={16} />
                Add item
              </button>
            </div>
            {scopeTable}
            <p className="footnote">
              “Profit” is the item’s price less its subcontractor and material
              costs, before other labor, overhead, or taxes. Material cost
              excludes materials already included in the subcontractor cost.
            </p>
          </>
        )}
        {tab === "Photos & files" && (
          <>
            <div className="section-heading">
              <div>
                <h2>Photos & files</h2>
                <p>
                  Progress photos and project documents, shared with your team.
                </p>
              </div>
              <span className="muted">{files.length} files</span>
            </div>
            <FilesPanel
              files={files}
              coverId={project.coverAttachmentId}
              onUpload={async (file) => {
                await onUpload(file, project.id);
              }}
              onSetCover={async (file) => {
                await onSave(
                  "project",
                  { ...project, coverAttachmentId: file.id },
                  project,
                );
              }}
              onDelete={(file: Attachment) => onDelete("attachment", file)}
              admin={user.role === "admin"}
              demo={demo}
            />
          </>
        )}
        {tab === "Activity" && (
          <JobActivity
            workspace={workspace}
            user={user}
            demo={demo}
            projectId={project.id}
            onLog={() => onLogActivity(project.id)}
            onDelete={onDelete}
            onTask={(task) => onEdit({ kind: "task", entity: task })}
          />
        )}
      </div>
    </div>
  );
}
