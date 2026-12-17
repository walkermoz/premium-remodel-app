"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  LayoutDashboard,
  FolderKanban,
  ListTodo,
  HardHat,
  Users,
  Settings,
  Search,
  Plus,
  ChevronRight,
  ArrowUpRight,
  Grid2X2,
  List,
  MapPin,
  MapPinned,
  LocateFixed,
  CalendarDays,
  Check,
  Clock3,
  CircleDollarSign,
  ExternalLink,
  LogOut,
  Menu,
  X,
  ArrowRight,
  ArrowLeft,
  CircleAlert,
  RefreshCw,
  Phone,
  Mail,
  Pencil,
  CheckCheck,
  SlidersHorizontal,
  WandSparkles,
  FileText,
  Inbox,
  Footprints,
  Workflow,
  Megaphone,
  ChartNoAxesCombined,
  Newspaper,
  ShieldAlert,
} from "lucide-react";
import { demoWorkspace } from "@/lib/demo";
import { quoteProjectHandoffDemoWorkspace } from "@/lib/demo-quote-handoff";
import { contractorServices } from "@/lib/contractor-services";
import { contactPhotoUrl } from "@/lib/contact-photo";
import { calculatedQuotePrice } from "@/lib/quote-bulk-pricing";
import { newestCustomerLead } from "@/lib/contacts";
import {
  emptyWorkspace,
  kindKey,
  type Entity,
  type EntityKind,
  type Project,
  type Task,
  type User,
  type Workspace,
  type Activity,
  type Attachment,
  type Quote,
  type ScopeItem,
  type WorkspaceAlert,
  type Contact,
  type Contractor,
  type Lead,
  type DoorVisit,
} from "@/lib/types";
import { overdue, projectReference } from "@/lib/utils";
import {
  scopeTotal,
  preserveScopeCosts,
} from "@/lib/project-finances";
import { nextQuoteNumber, preserveProjectHistory } from "@/lib/quotes";
import {
  isActiveFunnelLead,
  leadDisposition,
  leadPatchFromQuote,
  quotePrefillFromLead,
  withDispositionChange,
} from "@/lib/leads";
import QuotesPanel, { QuoteDetail } from "./quotes-panel";
import { schemas } from "@/lib/schemas";
import {
  buildManualLeadRecords,
  type ManualLeadInput,
} from "@/lib/manual-lead";
import { Avatar, Badge, Empty, Loading, Modal } from "./ui";
import { EntityForm, type Editor } from "./entity-form";
import ProjectDetail, { projectTabs, type ProjectTab } from "./project-detail";
import UpcomingPanel from "./upcoming-panel";
import type { UpcomingView } from "@/lib/work";
import { workToday } from "@/lib/work";
import { contractClock, projectDates } from "@/lib/project-timing";
import TeamPanel from "./team-panel";
import SettingsPanel from "./settings-panel";
import GeneratePanel from "./generate-panel";
import MediaPanel from "./media-panel";
import JobActivity from "./job-activity";
import RecentActivity from "./recent-activity";
import { ThemeToggle } from "./theme-controls";
import ActivityLogForm from "./activity-log-form";
import { completedWorkActivity, demoActivityMembers } from "@/lib/activity";
import TeamMapPanel from "./team-map-panel";
import { useLocationSharing } from "./use-location-sharing";
import { checkUploadFile, FILE_VALIDATION_VERSION } from "@/lib/file-policy";
import OverviewAlerts from "./overview-alerts";
import AssignedPaperwork from "./assigned-paperwork";
import LeadsPanel from "./leads-panel";
import CustomerContactsPanel from "./customer-contacts-panel";
import DoorKnockingPanel, { type DoorVisitDraft } from "./door-knocking-panel";
import type { ImportedQuote } from "@/lib/quote-import";
import type { BusinessConfig } from "@/lib/business-config";
import type { NavigationPage } from "@/lib/business-config-schema";
import OrganizationSwitcher from "./organization-switcher";
import PricebookPanel from "./pricebook-panel";
import {
  canOpenWorkspaceTab,
  canEditWorkspaceRecord,
} from "@/lib/workspace-tab-access";
import AutomationPanel from "./automation-panel";
import MarketingPanel from "./marketing-panel";
import AnalyticsPanel from "./analytics-panel";
import { workspaceObjects, workspacePageLabel } from "@/lib/workspace-objects";
import { RegionalFormatProvider } from "./regional-format-context";
import { productVisibility } from "@/lib/product-visibility";

const tradeContactObject = workspaceObjects.tradeContact;
type Page =
  | "Overview"
  | "Projects"
  | "Quotes"
  | "Price book"
  | "Leads"
  | "Automation"
  | "Marketing"
  | "Analytics"
  | "Contacts"
  | "Door knocking"
  | "Upcoming"
  | "Activity"
  | "Contractors"
  | "Media"
  | "Generate"
  | "Team"
  | "Team map"
  | "Settings";
const demoKey = "premium-remodel-sample-v1";
export default function WorkspaceApp({
  user,
  config,
  demo = false,
  demoScenario,
}: {
  user: User;
  config: BusinessConfig;
  demo?: boolean;
  demoScenario?: "quote-project-handoff";
}) {
  const money = useCallback(
    (value: number) =>
      new Intl.NumberFormat(config.regional.locale, {
        style: "currency",
        currency: config.regional.currency,
        maximumFractionDigits: 0,
      }).format(value),
    [config.regional.currency, config.regional.locale],
  );
  const date = useCallback(
    (
      value: string,
      options: Intl.DateTimeFormatOptions = {
        month: "short",
        day: "numeric",
        year: "numeric",
      },
    ) =>
      new Intl.DateTimeFormat(config.regional.locale, {
        timeZone: config.regional.timezone,
        ...options,
      }).format(new Date(value)),
    [config.regional.locale, config.regional.timezone],
  );
  const locationSharing = useLocationSharing(user, demo);
  const canOpenPage = useCallback(
    (next: Page) => {
      if (next === "Analytics" && !productVisibility.analytics) return false;
      return canOpenWorkspaceTab(config, user.group, next);
    },
    [config, user.group],
  );
  const [workspace, setWorkspace] = useState<Workspace>(emptyWorkspace);
  const workspaceRef = useRef(workspace);
  const [loaded, setLoaded] = useState(false);
  const [contractToday, setContractToday] = useState(() =>
    workToday(new Date(), config.regional.timezone),
  );
  const [loadError, setLoadError] = useState("");
  const [page, setPage] = useState<Page>(
    canOpenPage("Overview")
      ? "Overview"
      : (config.roleNavigation[user.group].find((tab) =>
          canOpenPage(tab),
        ) as Page | undefined) || "Settings",
  );
  const [projectId, setProjectId] = useState("");
  const [recordId, setRecordId] = useState("");
  const [projectTab, setProjectTab] = useState<ProjectTab>("Overview");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Project["status"]>("In progress");
  const [upcomingView, setUpcomingView] = useState<UpcomingView>("Calendar");
  const [view, setView] = useState("grid");
  const [sort, setSort] = useState("Recently updated");
  const [serviceFilter, setServiceFilter] = useState("all");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [activityProject, setActivityProject] = useState<string | null>(null);
  const [activityType, setActivityType] = useState<
    "Payment received" | "General update"
  >("General update");
  const logActivity = (
    id = "",
    type: "Payment received" | "General update" = "General update",
  ) => {
    setActivityType(type);
    setActivityProject(id);
  };
  const [toast, setToast] = useState<{
    message: string;
    error: boolean;
  } | null>(null);
  const [sidebar, setSidebar] = useState(false);
  const [deleting, setDeleting] = useState<{
    kind: EntityKind;
    entity: Entity;
  } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteConfirmationName, setDeleteConfirmationName] = useState("");
  const pending = useRef(new Set<string>());
  const syncVersion = useRef(0);
  const searchInput = useRef<HTMLInputElement>(null);
  const notify = useCallback(
    (message: string, error = false) => setToast({ message, error }),
    [],
  );
  useEffect(() => {
    if (toast) {
      const timeout = setTimeout(
        () => setToast(null),
        toast.error ? 8000 : 4000,
      );
      return () => clearTimeout(timeout);
    }
  }, [toast]);
  const commit = useCallback(
    (next: Workspace, persist = false) => {
      if (demo && persist) localStorage.setItem(demoKey, JSON.stringify(next));
      workspaceRef.current = next;
      setWorkspace(next);
    },
    [demo],
  );
  const refresh = useCallback(async () => {
    const version = syncVersion.current;
    try {
      if (demo) {
        if (demoScenario === "quote-project-handoff") {
          commit(quoteProjectHandoffDemoWorkspace());
          setLoadError("");
          setLoaded(true);
          return;
        }
        const stored = localStorage.getItem(demoKey);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (!Array.isArray(parsed.projects) || !Array.isArray(parsed.tasks))
            throw new Error(
              "Sample data could not be loaded. Clear this site's sample storage to start again.",
            );
          const sampleContractor = demoWorkspace().contractors.find(
            (contractor) => contractor.id === "c6",
          );
          const savedContractors = Array.isArray(parsed.contractors)
            ? parsed.contractors
            : [];
          commit({
            ...emptyWorkspace,
            ...parsed,
            contractors:
              sampleContractor &&
              !savedContractors.some(
                (contractor: Contractor) =>
                  contractor.id === sampleContractor.id,
              )
                ? [...savedContractors, sampleContractor]
                : savedContractors,
          });
        } else commit(demoWorkspace());
      } else {
        const response = await fetch("/api/workspace", { cache: "no-store" });
        if (response.status === 401) {
          window.location.href = "/login";
          return;
        }
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        if (version === syncVersion.current && !pending.current.size)
          commit(data);
      }
      setLoadError("");
      setLoaded(true);
    } catch (e) {
      setLoadError(
        e instanceof Error
          ? e.message
          : "Could not load the workspace. Please try again.",
      );
    }
  }, [demo, demoScenario, commit]);
  useEffect(() => {
    const timer = setTimeout(() => void refresh(), 0);
    const updateDay = () =>
      setContractToday(workToday(new Date(), config.regional.timezone));
    const interval = setInterval(() => {
      updateDay();
      if (!demo && !document.hidden && !pending.current.size) void refresh();
    }, 30000);
    window.addEventListener("focus", updateDay);
    return () => {
      clearTimeout(timer);
      clearInterval(interval);
      window.removeEventListener("focus", updateDay);
    };
  }, [config.regional.timezone, demo, refresh]);
  useEffect(() => {
    function readLocation() {
      const params = new URLSearchParams(window.location.search);
      const legacyPage = params.get("view");
      const nextPage =
        legacyPage === "Tasks" || legacyPage === "Calendar"
          ? "Upcoming"
          : legacyPage;
      setPage(
        (nextPage === "Activity" ||
          config.roleNavigation[user.group].includes(
            nextPage as NavigationPage,
          )) &&
          canOpenPage(nextPage as Page)
          ? (nextPage as Page)
          : (config.roleNavigation[user.group].find((tab) =>
              canOpenPage(tab),
            ) as Page | undefined) || "Settings",
      );
      setProjectId(
        (nextPage === "Projects" || nextPage === "Quotes") &&
          canOpenWorkspaceTab(config, user.group, nextPage)
          ? params.get("project") || ""
          : "",
      );
      setRecordId(
        nextPage === "Contacts" || nextPage === "Leads" || nextPage === "Upcoming"
          ? params.get("record") || ""
          : "",
      );
      const legacyTab = params.get("tab");
      const nextTab =
        legacyTab === "Tasks" || legacyTab === "Calendar"
          ? "Upcoming"
          : legacyTab === "Updates"
            ? "Activity"
            : legacyTab;
      setUpcomingView(params.get("layout") === "List" ? "List" : "Calendar");
      setProjectTab(
        projectTabs.includes(nextTab as ProjectTab)
          ? (nextTab as ProjectTab)
          : "Overview",
      );
    }
    const timer = setTimeout(readLocation, 0);
    window.addEventListener("popstate", readLocation);
    const keydown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "k") {
        e.preventDefault();
        searchInput.current?.focus();
      }
    };
    window.addEventListener("keydown", keydown);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("popstate", readLocation);
      window.removeEventListener("keydown", keydown);
    };
  }, [user.group, config, canOpenPage]);
  function navigate(
    next: Page,
    id = "",
    tab: ProjectTab = "Overview",
    layout: UpcomingView = "Calendar",
  ) {
    if (!canOpenPage(next)) return;
    setPage(next);
    setProjectId(id);
    setRecordId("");
    setProjectTab(tab);
    setUpcomingView(layout);
    setSidebar(false);
    setSearch("");
    setFilter("In progress");
    const params = new URLSearchParams({ view: next });
    if (demo && user.group === "doorknocker") params.set("as", "doorknocker");
    if (id) params.set("project", id);
    if (id && tab !== "Overview") params.set("tab", tab);
    if (next === "Upcoming" || (id && tab === "Upcoming"))
      params.set("layout", layout);
    window.history.pushState(null, "", `${demo ? "/demo" : "/"}?${params}`);
    window.scrollTo({ top: 0 });
  }
  function changeProjectTab(tab: ProjectTab) {
    if (tab === projectTab) return;
    setProjectTab(tab);
    setUpcomingView("Calendar");
    const params = new URLSearchParams(window.location.search);
    params.delete("layout");
    if (tab === "Overview") params.delete("tab");
    else params.set("tab", tab);
    window.history.pushState(null, "", `${demo ? "/demo" : "/"}?${params}`);
  }
  function changeUpcomingView(layout: UpcomingView) {
    setUpcomingView(layout);
    const params = new URLSearchParams(window.location.search);
    params.set("view", projectId ? "Projects" : "Upcoming");
    if (projectId) params.set("tab", "Upcoming");
    params.set("layout", layout);
    window.history.pushState(null, "", (demo ? "/demo" : "/") + "?" + params);
  }
  async function save(
    kind: EntityKind,
    data: Record<string, unknown>,
    existing?: Entity,
    requestId?: string,
  ) {
    const key = existing?.id || `new-${kind}`;
    if (pending.current.has(key))
      throw new Error("A save is already in progress. Please wait.");
    pending.current.add(key);
    syncVersion.current++;
    try {
      let entity: Entity;
      let relatedActivity: Activity | null = null;
      if (demo) {
        if (kind === "project")
          data = projectDates(data, existing as Project | undefined);
        if (kind === "scope")
          data = preserveScopeCosts(data, existing as ScopeItem | undefined);
        if (kind !== "attachment") {
          if (
            kind === "contact" &&
            !existing &&
            !String(data.email || "").trim() &&
            !String(data.phone || "").trim()
          )
            throw new Error("Enter an email address or phone number.");
          const legacyLead = kind === "lead" ? { ...data } : null;
          const parsed = schemas[kind].safeParse(
            legacyLead
              ? {
                  ...data,
                  contactId:
                    typeof data.contactId === "string" &&
                    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
                      data.contactId,
                    )
                      ? data.contactId
                      : crypto.randomUUID(),
                  canvasserId:
                    typeof data.canvasserId === "string" &&
                    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
                      data.canvasserId,
                    )
                      ? data.canvasserId
                      : undefined,
                }
              : data,
          );
          if (!parsed.success) throw new Error(parsed.error.issues[0].message);
          data = parsed.data;
          if (legacyLead) {
            data.contactId = legacyLead.contactId;
            if (legacyLead.canvasserId)
              data.canvasserId = legacyLead.canvasserId;
          }
        }
        const now = new Date().toISOString();
        if (kind === "alert") {
          if (user.role !== "admin")
            throw new Error("Only administrators can manage alerts.");
          if (existing) {
            const alert = existing as WorkspaceAlert;
            const now = Date.now();
            const expiresAt = Date.parse(String(data.expiresAt || ""));
            if (!Number.isFinite(expiresAt) || expiresAt <= now)
              throw new Error("Choose an expiration time in the future.");
            if (expiresAt > now + 525_600 * 60_000)
              throw new Error("Alerts can expire up to one year from now.");
            data = {
              ...data,
              audiences: alert.audiences,
              durationMinutes: Math.max(
                1,
                Math.ceil((expiresAt - now) / 60_000),
              ),
              expiresAt: new Date(expiresAt).toISOString(),
              authorId: alert.authorId,
              authorName: alert.authorName,
              lastEditedById: user.id,
              lastEditedByName: user.name,
              lastEditedAt: new Date(now).toISOString(),
            };
          } else {
            data = {
              ...data,
              expiresAt: new Date(
                Date.now() + Number(data.durationMinutes) * 60_000,
              ).toISOString(),
              authorId: user.id,
              authorName: user.name,
            };
          }
        }
        if (kind === "project" || kind === "quote") {
          data = preserveProjectHistory(
            data,
            existing as Project | Quote | undefined,
          );
          if (kind === "quote") {
            const prior = existing as Quote | undefined;
            const contactId = String(data.contactId || "");
            const linked = workspaceRef.current.leads.find(
              (lead) => lead.id === data.leadId,
            );
            if (contactId && linked?.contactId !== contactId) {
              const associated = newestCustomerLead(
                contactId,
                workspaceRef.current.leads,
              );
              if (associated) data.leadId = associated.id;
              else delete data.leadId;
            }
            data.quoteNumber =
              prior?.quoteNumber || nextQuoteNumber(workspaceRef.current);
            data.preparedBy =
              prior?.preparedBy || user.name || config.profile.name;
            if (data.status === "Sent" && prior?.status !== "Sent")
              data.quoteSentAt = now;
            if (
              (data.status === "Declined" || data.status === "Expired") &&
              prior?.status !== data.status
            )
              data.outcomeAt = now;
          }
        }
        if (kind === "lead") {
          const currentLead = (existing as Lead | undefined) || {
            disposition: "Active",
            dispositionHistory: [],
          };
          const nextDisposition =
            (data.disposition as Lead["disposition"]) ||
            leadDisposition(currentLead as Lead);
          if (
            existing &&
            nextDisposition !== leadDisposition(existing as Lead)
          ) {
            Object.assign(
              data,
              withDispositionChange(existing as Lead, nextDisposition, {
                id: user.id,
                name: user.name,
              }),
            );
          } else {
            data.disposition = nextDisposition;
          }
        }
        if (kind === "activity") {
          const actor = demoActivityMembers(user).find(
            (member) => member.id === data.actorId,
          );
          if (!actor) throw new Error("Choose an existing teammate.");
          data = {
            ...data,
            actorName: actor.name,
            authorId: user.id,
            authorName: user.name,
          };
          const previous = (workspaceRef.current.activities || []).find(
            (item) => item.id === requestId,
          );
          if (previous) return previous;
        }
        if (kind === "task") {
          const previous = existing as Task | undefined;
          if (data.status === "Done" && previous?.status !== "Done")
            data.completion = {
              id: crypto.randomUUID(),
              at: now,
              byId: user.id,
              byName: user.name,
            };
          else if (previous?.completion) data.completion = previous.completion;
        }
        entity = {
          ...data,
          ...(kind === "comment"
            ? { authorId: user.id, authorName: user.name }
            : {}),
          id: existing?.id || requestId || crypto.randomUUID(),
          createdAt: existing?.createdAt || now,
          updatedAt: now,
        } as Entity;
        if (kind === "comment" && requestId) {
          const previous = workspaceRef.current.comments.find(
            (item) => item.id === requestId,
          );
          if (previous) return previous;
        }
        if (
          kind === "task" &&
          data.status === "Done" &&
          (existing as Task | undefined)?.status !== "Done"
        )
          relatedActivity = completedWorkActivity(entity as Task);
      } else {
        const response = await fetch("/api/workspace", {
          method: existing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind,
            data,
            id: existing?.id,
            updatedAt: existing?.updatedAt,
            requestId,
          }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        const { relatedActivity: activity, ...record } = result;
        relatedActivity = activity || null;
        entity = record;
      }
      const collection = kindKey[kind];
      const current = workspaceRef.current;
      let leads = current.leads;
      if (demo && kind === "quote") {
        const quote = entity as Quote;
        if (quote.leadId) {
          leads = current.leads.map((lead) => {
            if (lead.id !== quote.leadId) return lead;
            const patch = leadPatchFromQuote(lead, quote);
            return patch
              ? { ...lead, ...patch, updatedAt: new Date().toISOString() }
              : lead;
          });
        }
      }
      commit(
        {
          ...current,
          leads,
          [collection]: existing
            ? (current[collection] as Entity[]).map((item) =>
                item.id === existing.id ? entity : item,
              )
            : [
                entity,
                ...(current[collection] || []).filter(
                  (item) => item.id !== entity.id,
                ),
              ],
          ...(relatedActivity
            ? {
                activities: [
                  relatedActivity,
                  ...(current.activities || []).filter(
                    (item) => item.id !== relatedActivity.id,
                  ),
                ],
              }
            : {}),
        },
        true,
      );
      if (!demo)
        window.dispatchEvent(new Event("premium-remodel-audit-updated"));
      notify(
        existing
          ? "Changes saved"
          : {
              project: "Project created",
              quote: "Quote created",
              task: "Work added",
              contractor: `${tradeContactObject.singularTitle} added`,
              scope: "Item added",
              comment: "Note added",
              attachment: "File uploaded",
              activity: "Activity logged",
              alert: "Alert posted",
              contact: "Contact created",
              lead: "Lead created",
              door_visit: "House visit saved",
            }[kind],
      );
      if (kind === "quote" && !existing) navigate("Quotes", entity.id);
      return entity;
    } catch (e) {
      if (e instanceof DOMException && e.name === "QuotaExceededError")
        throw new Error(
          "Sample storage is full. Use smaller files or sign in to the real workspace.",
        );
      throw e;
    } finally {
      pending.current.delete(key);
      syncVersion.current++;
    }
  }

  async function createLead(data: ManualLeadInput): Promise<Lead> {
    const key = "new-manual-lead";
    if (pending.current.has(key))
      throw new Error("A lead is already being created. Please wait.");
    pending.current.add(key);
    syncVersion.current++;
    try {
      let contact: Contact;
      let lead: Lead;
      if (demo) {
        ({ contact, lead } = buildManualLeadRecords(
          data,
          crypto.randomUUID(),
          crypto.randomUUID(),
          new Date().toISOString(),
        ));
      } else {
        const response = await fetch("/api/leads/manual", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        });
        const result = await response.json();
        if (!response.ok)
          throw new Error(result.error || "Could not create this lead.");
        ({ contact, lead } = result as { contact: Contact; lead: Lead });
      }
      const current = workspaceRef.current;
      commit(
        {
          ...current,
          contacts: [contact, ...current.contacts],
          leads: [lead, ...current.leads],
        },
        true,
      );
      if (!demo)
        window.dispatchEvent(new Event("premium-remodel-audit-updated"));
      notify("Lead created");
      return lead;
    } finally {
      pending.current.delete(key);
      syncVersion.current++;
    }
  }

  async function reorderQuoteScope(
    quoteId: string,
    nextItems: ScopeItem[],
    movingId: string,
  ) {
    const key = `scope-order-${quoteId}`;
    if (pending.current.size)
      throw new Error("A save is in progress. Please wait and try again.");
    const current = workspaceRef.current;
    const quote = current.quotes?.find((entry) => entry.id === quoteId);
    const currentItems = current.scope.filter(
      (item) => item.projectId === quoteId,
    );
    if (!quote || quote.status === "Accepted")
      throw new Error("This quote can no longer be reordered.");
    if (
      currentItems.length !== nextItems.length ||
      !nextItems.every((item) =>
        currentItems.some((existing) => existing.id === item.id),
      )
    )
      throw new Error("Quote rows changed. Refresh and try again.");
    const moving = nextItems.find((item) => item.id === movingId);
    if (!moving) throw new Error("Choose a quote row to move.");

    pending.current.add(key);
    syncVersion.current++;
    try {
      let updated: ScopeItem[];
      if (demo) {
        const now = new Date().toISOString();
        updated = nextItems.map((item, position) => ({
          ...currentItems.find((existing) => existing.id === item.id)!,
          position,
          ...(item.id === movingId
            ? { sectionId: item.sectionId, sectionName: item.sectionName }
            : {}),
          updatedAt: now,
        }));
      } else {
        const response = await fetch("/api/workspace/scope-order", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            quoteId,
            items: nextItems.map((item) => ({
              id: item.id,
              updatedAt: item.updatedAt,
            })),
            movingId,
            sectionId: moving.sectionId || "",
            sectionName: moving.sectionName || "",
          }),
        });
        const result = await response.json();
        if (!response.ok)
          throw new Error(result.error || "Could not reorder quote rows.");
        if (!Array.isArray(result) || result.length !== nextItems.length)
          throw new Error("The reordered quote response was incomplete.");
        updated = result as ScopeItem[];
      }
      const byId = new Map(updated.map((item) => [item.id, item]));
      const latest = workspaceRef.current;
      commit(
        {
          ...latest,
          scope: latest.scope.map((item) => byId.get(item.id) || item),
        },
        true,
      );
      return updated;
    } finally {
      pending.current.delete(key);
      syncVersion.current++;
    }
  }
  async function priceQuoteScope(
    quoteId: string,
    selectedItems: ScopeItem[],
    subMultiplier: number,
    materialMultiplier: number,
  ) {
    const key = `scope-pricing-${quoteId}`;
    if (pending.current.size)
      throw new Error("A save is in progress. Please wait and try again.");
    const current = workspaceRef.current;
    const quote = current.quotes?.find((entry) => entry.id === quoteId);
    if (!quote || quote.status === "Accepted")
      throw new Error("This quote can no longer be priced.");
    if (
      !selectedItems.length ||
      selectedItems.some(
        (item) =>
          !current.scope.some(
            (existing) =>
              existing.id === item.id &&
              existing.projectId === quoteId &&
              existing.updatedAt === item.updatedAt,
          ),
      )
    )
      throw new Error("Quote rows changed. Refresh and try again.");

    pending.current.add(key);
    syncVersion.current++;
    try {
      let updated: ScopeItem[];
      if (demo) {
        const now = new Date().toISOString();
        updated = selectedItems.map((item) => ({
          ...item,
          estimate: calculatedQuotePrice(
            item,
            subMultiplier,
            materialMultiplier,
          ),
          updatedAt: now,
        }));
      } else {
        const response = await fetch("/api/workspace/scope-pricing", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            quoteId,
            items: selectedItems.map((item) => ({
              id: item.id,
              updatedAt: item.updatedAt,
            })),
            subMultiplier,
            materialMultiplier,
          }),
        });
        const result = await response.json();
        if (!response.ok)
          throw new Error(result.error || "Could not apply quote pricing.");
        if (!Array.isArray(result) || result.length !== selectedItems.length)
          throw new Error("The quote pricing response was incomplete.");
        updated = result as ScopeItem[];
      }
      const byId = new Map(updated.map((item) => [item.id, item]));
      const latest = workspaceRef.current;
      commit(
        {
          ...latest,
          scope: latest.scope.map((item) => byId.get(item.id) || item),
        },
        true,
      );
      notify(
        `Pricing updated for ${updated.length} item${updated.length === 1 ? "" : "s"}`,
      );
      return updated;
    } finally {
      pending.current.delete(key);
      syncVersion.current++;
    }
  }
  async function importQuotes(
    quotes: ImportedQuote[],
    options: { combine: boolean; combinedName: string },
  ) {
    const response = await fetch("/api/quotes/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ quotes, ...options }),
    });
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.error || "Could not import quotes.");
    const importedQuotes = result.quotes as Quote[];
    const importedScope = result.scope as ScopeItem[];
    if (!Array.isArray(importedQuotes) || !Array.isArray(importedScope))
      throw new Error(
        "The import response was incomplete. Refresh your workspace.",
      );
    const current = workspaceRef.current;
    commit(
      {
        ...current,
        quotes: [...importedQuotes, ...(current.quotes || [])],
        scope: [...importedScope, ...current.scope],
      },
      true,
    );
    window.dispatchEvent(new Event("premium-remodel-audit-updated"));
    notify(
      `${importedQuotes.length} ${importedQuotes.length === 1 ? "quote" : "quotes"} imported`,
    );
    navigate("Quotes", importedQuotes[0].id);
  }
  async function accept(quote: Quote) {
    if (pending.current.has(quote.id))
      throw new Error("A save is already in progress.");
    pending.current.add(quote.id);
    syncVersion.current++;
    try {
      const current = workspaceRef.current;
      if (demo) {
        if (quote.linkedProjectId) {
          navigate("Projects", quote.linkedProjectId);
          return;
        }
        const now = new Date().toISOString();
        const project: Project = {
          ...quote,
          id: crypto.randomUUID(),
          sourceQuoteId: quote.id,
          status: "Planning",
          createdAt: now,
          updatedAt: now,
        };
        commit(
          {
            ...current,
            quotes: (current.quotes || []).map((item) =>
              item.id === quote.id
                ? { ...item, linkedProjectId: project.id }
                : item,
            ),
            projects: [project, ...current.projects],
            scope: [
              ...current.scope,
              ...current.scope
                .filter((item) => item.projectId === quote.id)
                .map((item) => ({
                  ...item,
                  id: crypto.randomUUID(),
                  projectId: project.id,
                  createdAt: now,
                  updatedAt: now,
                })),
            ],
          },
          true,
        );
        navigate("Projects", project.id);
        notify("Project created · original quote retained");
        return;
      }
      const response = await fetch("/api/quotes/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: quote.id, updatedAt: quote.updatedAt }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      const project = result as Project;
      const refreshed = await fetch("/api/workspace", { cache: "no-store" });
      if (refreshed.ok) commit(await refreshed.json(), true);
      else
        commit(
          {
            ...current,
            quotes: (current.quotes || []).map((item) =>
              item.id === quote.id
                ? { ...item, linkedProjectId: project.id }
                : item,
            ),
            projects: [
              project,
              ...current.projects.filter((item) => item.id !== project.id),
            ],
          },
          true,
        );
      window.dispatchEvent(new Event("premium-remodel-audit-updated"));
      navigate("Projects", project.id);
      notify("Project created · original quote retained");
    } finally {
      pending.current.delete(quote.id);
      syncVersion.current++;
    }
  }
  async function saveDoorVisit(data: DoorVisitDraft) {
    const key = "new-door-visit";
    if (pending.current.has(key))
      throw new Error("A visit is already being saved. Please wait.");
    pending.current.add(key);
    syncVersion.current++;
    try {
      let visit: DoorVisit;
      let contact: Contact | null = null;
      let lead: Lead | null = null;
      if (demo) {
        const parsedVisit = schemas.door_visit.safeParse({
          address: data.address,
          latitude: data.latitude,
          longitude: data.longitude,
          visitedAt: data.visitedAt,
          outcome: data.outcome,
          notes: data.notes,
          canvasserId: user.id,
          canvasserName: user.name,
        });
        if (!parsedVisit.success)
          throw new Error(parsedVisit.error.issues[0].message);
        const now = new Date().toISOString();
        const leadId = data.createLead ? crypto.randomUUID() : undefined;
        visit = {
          ...parsedVisit.data,
          ...(leadId ? { leadId } : {}),
          id: crypto.randomUUID(),
          createdAt: now,
          updatedAt: now,
        };
        if (data.createLead) {
          const contactId = crypto.randomUUID();
          const name = `${data.firstName} ${data.lastName}`.trim();
          contact = {
            id: contactId,
            firstName: data.firstName,
            lastName: data.lastName,
            name,
            email: data.email,
            phone: data.phone,
            zip: data.zip,
            address: data.address,
            source: "Door knocking",
            createdAt: now,
            updatedAt: now,
          };
          lead = {
            id: leadId!,
            contactId,
            name,
            project: data.project,
            projectDescription: data.projectDescription,
            status: "New",
            disposition: "Active",
            approvalState: "none",
            source: "Door knocking",
            submittedAt: now,
            canvasserId: user.id,
            canvasserName: user.name,
            ...(data.scheduleQuote
              ? {
                  quoteDate: data.quoteDate,
                  quoteStartTime: data.quoteStartTime,
                  quoteEndTime: data.quoteEndTime,
                  quoteNotes: data.quoteNotes,
                }
              : {}),
            createdAt: now,
            updatedAt: now,
          };
        }
      } else {
        const response = await fetch("/api/door-knocking", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        visit = result.visit;
        contact = result.contact || null;
        lead = result.lead || null;
      }
      const current = workspaceRef.current;
      commit(
        {
          ...current,
          doorVisits: [visit, ...current.doorVisits],
          contacts: contact ? [contact, ...current.contacts] : current.contacts,
          leads: lead ? [lead, ...current.leads] : current.leads,
        },
        true,
      );
      if (!demo)
        window.dispatchEvent(new Event("premium-remodel-audit-updated"));
      notify(
        lead?.quoteDate
          ? "Visit, lead, and consultation saved"
          : lead
            ? "Visit and lead saved"
            : "House visit saved",
      );
    } finally {
      pending.current.delete(key);
      syncVersion.current++;
    }
  }
  async function upload(file: File, projectId: string): Promise<Attachment> {
    const fileInfo = await checkUploadFile(file);
    if (demo) {
      const path = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(new Blob([file], { type: fileInfo.mime }));
      });
      return (await save("attachment", {
        projectId,
        name: fileInfo.name,
        mime: fileInfo.mime,
        validationVersion: FILE_VALIDATION_VERSION,
        size: file.size,
        storage: "local",
        path,
        authorName: user.name,
      })) as Attachment;
    } else {
      pending.current.add("upload");
      syncVersion.current++;
      try {
        const form = new FormData();
        form.set("file", file);
        form.set("projectId", projectId);
        const response = await fetch("/api/files", {
          method: "POST",
          body: form,
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        const current = workspaceRef.current;
        commit({ ...current, attachments: [result, ...current.attachments] });
        window.dispatchEvent(new Event("premium-remodel-audit-updated"));
        notify("File uploaded");
        return result as Attachment;
      } finally {
        pending.current.delete("upload");
        syncVersion.current++;
      }
    }
  }
  async function removeRecord(
    target: { kind: EntityKind; entity: Entity },
    fromConfirmation = false,
  ) {
    const pendingKey = `delete-${target.entity.id}`;
    if (pending.current.has(pendingKey)) return;
    if (fromConfirmation) setDeleteBusy(true);
    pending.current.add(pendingKey);
    syncVersion.current++;
    try {
      if (!demo) {
        const response = await fetch(
          target.kind === "attachment" ? "/api/files" : "/api/workspace",
          {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              kind: target.kind,
              id: target.entity.id,
            }),
          },
        );
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
      }
      const current = workspaceRef.current;
      if (target.kind === "project") {
        const id = target.entity.id;
        commit({
          ...current,
          projects: current.projects.filter((item) => item.id !== id),
          tasks: current.tasks.filter((item) => item.projectId !== id),
          scope: current.scope.filter((item) => item.projectId !== id),
          comments: current.comments.filter((item) => item.projectId !== id),
          attachments: current.attachments.filter((item) => item.projectId !== id),
          activities: (current.activities || []).filter((item) => item.projectId !== id),
          quotes: (current.quotes || []).map((item) =>
            item.linkedProjectId === id ? { ...item, linkedProjectId: undefined } : item,
          ),
        }, true);
        navigate("Projects");
      } else {
        const key = kindKey[target.kind];
        commit(
          {
            ...current,
            [key]: (current[key] as Entity[]).filter(
              (item) => item.id !== target.entity.id,
            ),
          },
          true,
        );
      }
      if (!demo)
        window.dispatchEvent(new Event("premium-remodel-audit-updated"));
      if (fromConfirmation) setDeleting(null);
      notify(target.kind === "project" ? "Project deleted" : target.kind === "scope" ? "Scope row deleted" : "Record deleted");
    } catch (e) {
      notify(
        e instanceof Error ? e.message : "Could not delete. Please try again.",
        true,
      );
    } finally {
      if (fromConfirmation) setDeleteBusy(false);
      pending.current.delete(pendingKey);
      syncVersion.current++;
    }
  }
  async function remove() {
    if (deleting) await removeRecord(deleting, true);
  }
  const toggle = (task: Task) => {
    void save(
      "task",
      { ...task, status: task.status === "Done" ? "To do" : "Done" },
      task,
    ).catch((e) => notify(e.message, true));
  };
  const requestDelete = (kind: EntityKind, entity: Entity) => {
    if (kind === "scope") void removeRecord({ kind, entity });
    else {
      setDeleteConfirmationName("");
      setDeleting({ kind, entity });
    }
  };
  const selected = workspace.projects.find((p) => p.id === projectId);
  const selectedQuote = (workspace.quotes || []).find(
    (quote) => quote.id === projectId,
  );
  const openTasks = workspace.tasks.filter((t) => t.status !== "Done");
  const spamWindowStart = new Date();
  spamWindowStart.setDate(spamWindowStart.getDate() - 7);
  const quarantinedThisWeek = workspace.leads.filter(
    (lead) =>
      leadDisposition(lead) === "Spam" &&
      (lead.spamQuarantine?.quarantinedAt || "") >=
        spamWindowStart.toISOString(),
  ).length;
  const lateTasks = openTasks.filter((t) => overdue(t.dueDate, t.status));
  const activeProjects = workspace.projects.filter(
    (p) => p.status === "In progress",
  );
  const visibleProjects = workspace.projects
    .filter(
      (p) =>
        p.status === filter &&
        `${p.name} ${p.address} ${p.client} ${p.category}`
          .toLowerCase()
          .includes(search.toLowerCase()),
    )
    .sort((a, b) =>
      sort === "Name A–Z"
        ? a.name.localeCompare(b.name)
        : sort === "Scope value"
          ? scopeTotal(workspace.scope, b.id) -
            scopeTotal(workspace.scope, a.id)
          : b.updatedAt.localeCompare(a.updatedAt),
    );
  const services = Array.from(
    new Map(
      workspace.contractors.flatMap((contractor) =>
        contractorServices(contractor.trade).map(
          (service) =>
            [
              `service:${service.toLowerCase()}`,
              service || "Not specified",
            ] as const,
        ),
      ),
    ),
  ).sort((a, b) => a[1].localeCompare(b[1]));
  const visibleContractors = workspace.contractors
    .filter(
      (contractor) =>
        (serviceFilter === "all" ||
          contractorServices(contractor.trade).some(
            (service) => `service:${service.toLowerCase()}` === serviceFilter,
          )) &&
        `${contractor.name} ${contractor.company} ${contractorServices(contractor.trade).join(" ")}`
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
    )
    .sort((a, b) => {
      const serviceA = contractorServices(a.trade)[0];
      const serviceB = contractorServices(b.trade)[0];
      // Keep unclassified contacts at the end, then sort names within services.
      if (!!serviceA !== !!serviceB) return serviceA ? -1 : 1;
      const byService = serviceA.localeCompare(serviceB, "en", {
        sensitivity: "base",
      });
      if (byService) return byService;
      return a.name.localeCompare(b.name, "en", { sensitivity: "base" });
    });
  const baseMenus: {
    name: Page;
    icon: typeof LayoutDashboard;
    count?: number;
  }[] =
    user.group === "doorknocker"
      ? [
          { name: "Door knocking", icon: Footprints },
          { name: "Upcoming", icon: CalendarDays },
        ]
      : [
          { name: "Overview", icon: LayoutDashboard },
          { name: "Projects", icon: FolderKanban },
          { name: "Quotes", icon: FileText },
          { name: "Price book", icon: CircleDollarSign },
          {
            name: "Leads",
            icon: Inbox,
            count: workspace.leads.filter(isActiveFunnelLead).length,
          },
          { name: "Automation", icon: Workflow },
          { name: "Marketing", icon: Megaphone },
          { name: "Analytics", icon: ChartNoAxesCombined },
          { name: "Contacts", icon: Users },
          { name: "Door knocking", icon: Footprints },
          { name: "Upcoming", icon: CalendarDays, count: openTasks.length },
          { name: "Contractors", icon: HardHat },
          { name: "Media", icon: Newspaper },
          { name: "Generate", icon: WandSparkles },
        ];
  const menus = baseMenus
    .filter((item) => canOpenPage(item.name))
    .sort(
      (a, b) =>
        config.roleNavigation[user.group].indexOf(a.name as NavigationPage) -
        config.roleNavigation[user.group].indexOf(b.name as NavigationPage),
    );
  const companyMenuItems: { name: Page; icon: typeof Settings }[] = [
    { name: "Team map", icon: MapPinned },
    { name: "Team", icon: Users },
    { name: "Settings", icon: Settings },
  ];
  const companyMenus = companyMenuItems
    .filter((item) => canOpenWorkspaceTab(config, user.group, item.name))
    .sort(
      (a, b) =>
        config.roleNavigation[user.group].indexOf(a.name as NavigationPage) -
        config.roleNavigation[user.group].indexOf(b.name as NavigationPage),
    );
  function projectCard(project: Project) {
    const clock = contractClock(project, contractToday, date);
    const tasks = workspace.tasks.filter((t) => t.projectId === project.id);
    const done = tasks.filter((t) => t.status === "Done").length;
    const progress = tasks.length
      ? Math.round((done / tasks.length) * 100)
      : project.status === "Completed"
        ? 100
        : 0;
    const selectedPhoto = project.coverAttachmentId
      ? workspace.attachments.find(
          (file) =>
            file.id === project.coverAttachmentId &&
            file.projectId === project.id &&
            file.mime.startsWith("image/"),
        )
      : undefined;
    const photo =
      selectedPhoto ||
      workspace.attachments.find(
        (file) =>
          file.projectId === project.id && file.mime.startsWith("image/"),
      );
    const cover = photo
      ? demo
        ? photo.path
        : `/api/files?id=${photo.id}`
      : project.cover;
    return (
      <button
        className={`project-card ${view === "list" ? "project-list-card" : ""}`}
        key={project.id}
        disabled={!canOpenWorkspaceTab(config, user.group, "Projects")}
        onClick={() => navigate("Projects", project.id)}
      >
        {cover && (
          <div className="project-cover">
            <img src={cover} alt={`${project.name} project`} loading="lazy" />
            <span className="project-open-icon">
              <ArrowUpRight size={19} />
            </span>
          </div>
        )}
        <div className="project-card-body">
          <div className="project-card-top">
            <div className="project-card-badges">
              <span className="badge badge-category">
                {project.category || "Remodel"}
              </span>
              <Badge status={project.status} />
            </div>
            <span className="project-id">{projectReference(project.id)}</span>
          </div>
          <h3>{project.name}</h3>
          <p className="card-address">
            <MapPin size={12} />
            {project.address || "Address not added"}
          </p>
          <div className="card-finances">
            <div>
              <span>Scope total</span>
              <strong>{money(scopeTotal(workspace.scope, project.id))}</strong>
            </div>
            <div>
              <span>Target completion</span>
              <strong className="card-date">
                {project.endDate
                  ? date(project.endDate, { month: "short", day: "numeric" })
                  : "Not scheduled"}
              </strong>
            </div>
          </div>
          <div className="progress-caption">
            <span>Project work</span>
            <span>{progress}%</span>
          </div>
          <div className="progress-bar">
            <span style={{ width: `${progress}%` }} />
          </div>
          <div className="project-card-footer">
            <span
              className="card-start-date contract-clock-compact"
              title={clock.detail}
            >
              <Clock3 size={14} />
              {clock.label}
            </span>
            <span className="card-task-count">
              <CheckCheck size={14} />
              {done}/{tasks.length} complete
            </span>
          </div>
        </div>
      </button>
    );
  }
  const visiblePageName = workspacePageLabel(page);
  return (
    <RegionalFormatProvider value={config.regional}>
    <div className="app-shell">
      {sidebar && (
        <button
          className="sidebar-backdrop"
          onClick={() => setSidebar(false)}
          aria-label="Close navigation"
        />
      )}
      <aside className={`sidebar ${sidebar ? "is-open" : ""}`}>
        <Link href={demo ? "/demo" : "/"} className="brand">
          {config.profile.logoUrl ? (
            <>
              <img
                className={
                  config.profile.logoDarkUrl ? "brand-logo-default" : undefined
                }
                src={config.profile.logoUrl}
                alt={config.profile.name}
              />
              {config.profile.logoDarkUrl && (
                <img
                  className="brand-logo-dark"
                  src={config.profile.logoDarkUrl}
                  alt={config.profile.name}
                />
              )}
            </>
          ) : (
            <strong>{config.profile.name}</strong>
          )}
        </Link>
        <OrganizationSwitcher
          currentName={config.profile.name}
          logoMarkUrl={config.profile.logoMarkUrl}
          demo={demo}
        />
        <span className="nav-label">WORKSPACE</span>
        <nav aria-label="Main navigation">
          {menus.map((item) => (
            <button
              key={item.name}
              className={`nav-item ${page === item.name || (page === "Activity" && item.name === "Overview") ? "active" : ""}`}
              onClick={() => navigate(item.name)}
            >
              <item.icon size={18} />
              <span>
                {workspacePageLabel(item.name)}
              </span>
              {!!item.count && <span className="nav-count">{item.count}</span>}
            </button>
          ))}
        </nav>
        <span className="nav-label team-label">COMPANY</span>
        <nav aria-label="Company navigation">
          {companyMenus.map((item) => (
            <button
              key={item.name}
              className={`nav-item ${page === item.name ? "active" : ""}`}
              onClick={() => navigate(item.name)}
            >
              <item.icon size={18} />
              {item.name}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          {config.profile.website && (
            <a
              className="website-link"
              href={config.profile.website}
              target="_blank"
              rel="noreferrer"
            >
              <ExternalLink size={15} />
              Visit our website
              <ArrowUpRight size={14} />
            </a>
          )}
          {demo && (
            <div className="sample-sidebar">
              <span className="sample-indicator" />
              You’re in the sample workspace.
              <Link href="/login">
                Set up your workspace
                <ArrowRight size={13} />
              </Link>
            </div>
          )}
          <div className="profile">
            <Avatar name={user.name} />
            <button
              className="profile-info"
              onClick={() => navigate("Settings")}
            >
              <strong>{user.name}</strong>
              <span>
                {user.role === "admin"
                  ? "Administrator"
                  : user.group === "doorknocker"
                    ? "Door knocker"
                    : "Team member"}
              </span>
            </button>
            <button
              className="icon-button"
              aria-label={demo ? "Exit sample workspace" : "Sign out"}
              onClick={async () => {
                await locationSharing.stop();
                if (!demo) {
                  try {
                    const r = await fetch("/api/auth", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ action: "logout" }),
                    });
                    if (!r.ok)
                      throw new Error("Could not sign out. Try again.");
                  } catch (e) {
                    notify(
                      e instanceof Error ? e.message : "Could not sign out",
                      true,
                    );
                    return;
                  }
                }
                window.location.href = "/login";
              }}
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="mobile-menu icon-button"
              aria-label="Open navigation"
              onClick={() => setSidebar(true)}
            >
              <Menu size={20} />
            </button>
            <span>{config.profile.name}</span>
            <ChevronRight size={13} />
            <strong>
              {selectedQuote
                ? "Quotes"
                : projectId
                  ? "Projects"
                  : visiblePageName}
            </strong>
            {(selected || selectedQuote) && (
              <>
                <ChevronRight size={13} />
                <span className="breadcrumb-project">
                  {(selected || selectedQuote)?.name}
                </span>
              </>
            )}
          </div>
          <div className="topbar-right">
            {(locationSharing.sharing || locationSharing.pendingStop) && (
              <button
                className="icon-button location-indicator"
                aria-label={
                  locationSharing.pendingStop
                    ? "Location sharing stopped; removal pending"
                    : "Location sharing is on. Open sharing controls"
                }
                title={
                  locationSharing.pendingStop
                    ? "Location removal pending"
                    : "Sharing location"
                }
                onClick={() => navigate("Team map")}
              >
                <LocateFixed size={18} />
              </button>
            )}
            <ThemeToggle />
            {!projectId &&
              [
                "Overview",
                "Projects",
                "Quotes",
                "Leads",
                "Contractors",
              ].includes(page) && (
                <div className="global-search">
                  <Search size={16} />
                  <input
                    ref={searchInput}
                    aria-label={`Search ${page === "Overview" ? "projects" : visiblePageName.toLowerCase()}`}
                    placeholder={`Search ${page === "Overview" ? "projects" : visiblePageName.toLowerCase()}…`}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  {search ? (
                    <button
                      className="icon-button"
                      aria-label="Clear search"
                      onClick={() => setSearch("")}
                    >
                      <X size={13} />
                    </button>
                  ) : (
                    <kbd>⌘ K</kbd>
                  )}
                </div>
              )}
            <span className="topbar-separator" />
            <button
              className="topbar-avatar"
              aria-label="Account settings"
              onClick={() => navigate("Settings")}
            >
              <Avatar name={user.name} small />
            </button>
          </div>
        </header>
        <main className="main-content">
          {loadError && (
            <div className="alert load-error">
              <CircleAlert size={17} />
              {loadError}
              <button className="text-button" onClick={() => void refresh()}>
                <RefreshCw size={14} />
                Retry
              </button>
            </div>
          )}
          {!loaded ? (
            !loadError && <Loading />
          ) : selected ? (
            <ProjectDetail
              key={selected.id}
              project={selected}
              contractToday={contractToday}
              workspace={workspace}
              user={user}
              demo={demo}
              onBack={() => navigate("Projects")}
              canEditScope={canEditWorkspaceRecord(config, user.group, "scope")}
              initialScopeId={recordId}
              onEdit={setEditor}
              onLogActivity={(id) => logActivity(id)}
              onLogPayment={(id) => logActivity(id, "Payment received")}
              onSave={async (...args) => {
                await save(...args);
              }}
              onDelete={requestDelete}
              onUpload={upload}
              onToggle={toggle}
              notify={notify}
              tab={projectTab}
              onTabChange={changeProjectTab}
              upcomingView={upcomingView}
              onUpcomingViewChange={changeUpcomingView}
            />
          ) : selectedQuote ? (
            <QuoteDetail
              key={selectedQuote.id}
              quote={selectedQuote}
              workspace={workspace}
              user={user}
              config={config}
              demo={demo}
              onBack={() => navigate("Quotes")}
              onEdit={setEditor}
              onSave={save}
              onReorderScope={reorderQuoteScope}
              onPriceScope={priceQuoteScope}
              onAccept={accept}
              onDelete={requestDelete}
              onUpload={upload}
              onSent={refresh}
              onProjectReady={(id) => navigate("Projects", id)}
            />
          ) : projectId ? (
            <Empty
              title="Project not found"
              text="This project is no longer available."
              action={
                <button
                  className="button primary"
                  onClick={() => navigate("Projects")}
                >
                  Back to projects
                </button>
              }
            />
          ) : (
            <>
              {page === "Quotes" && (
                <QuotesPanel
                  workspace={workspace}
                  search={search}
                  onNew={() => setEditor({ kind: "quote" })}
                  onOpen={(id) => navigate("Quotes", id)}
                  onImport={importQuotes}
                  onSaveQuote={(data, quote) => save("quote", data, quote)}
                  onRefresh={refresh}
                  canEdit={canEditWorkspaceRecord(config, user.group, "quote")}
                  demo={demo}
                />
              )}
              {page === "Price book" && config.features.priceBook && (
                <PricebookPanel
                  contractors={workspace.contractors}
                  demo={demo}
                  canManage={
                    user.group === "owner" ||
                    config.rolePermissions[user.group].includes(
                      "pricebook.manage",
                    )
                  }
                />
              )}
              {page === "Door knocking" && (
                <DoorKnockingPanel
                  workspace={workspace}
                  onSave={saveDoorVisit}
                />
              )}
              {page === "Leads" && (
                <LeadsPanel
                  canQuote={canOpenWorkspaceTab(config, user.group, "Quotes")}
                  leads={workspace.leads}
                  contacts={workspace.contacts}
                  quotes={workspace.quotes || []}
                  search={search}
                  demo={demo}
                  initialLeadId={recordId}
                  onSaveLead={(data, lead) => save("lead", data, lead)}
                  onNotSpam={
                    demo
                      ? undefined
                      : async (lead) => {
                          const response = await fetch(
                            `/api/leads/${encodeURIComponent(lead.id)}/not-spam`,
                            { method: "POST" },
                          );
                          const body = await response
                            .json()
                            .catch(() => ({}));
                          if (!response.ok)
                            throw new Error(
                              body.error || "Could not restore this lead.",
                            );
                          await refresh();
                        }
                  }
                  onCreateLead={createLead}
                  onQuote={(lead, contact, quote) => {
                    if (quote) {
                      navigate("Quotes", quote.id);
                      return;
                    }
                    setEditor({
                      kind: "quote",
                      initialValues: quotePrefillFromLead(lead, contact),
                    });
                  }}
                />
              )}
              {page === "Automation" && (
                <AutomationPanel
                  leads={workspace.leads}
                  demo={demo}
                  businessName={config.profile.name}
                  website={config.profile.website}
                  smsPolicy={{
                    version: config.compliance.smsPolicyVersion,
                    privacyUrl: config.compliance.privacyUrl,
                    termsUrl: config.compliance.termsUrl,
                  }}
                  canManage={
                    user.group === "owner" ||
                    config.rolePermissions[user.group].includes(
                      "workflows.manage",
                    )
                  }
                />
              )}
              {page === "Marketing" && (
                <MarketingPanel
                  contacts={workspace.contacts}
                  demo={demo}
                  businessName={config.profile.name}
                  businessLogoUrl={config.profile.logoUrl}
                  businessWebsite={config.profile.website}
                  businessPhone={config.profile.phone}
                />
              )}
              {productVisibility.analytics && page === "Analytics" && (
                <AnalyticsPanel
                  demo={demo}
                  canManage={
                    user.group === "owner" ||
                    config.rolePermissions[user.group].includes(
                      "connections.manage",
                    )
                  }
                />
              )}
              {page === "Media" && (
                <MediaPanel
                  demo={demo}
                  businessName={config.profile.name}
                  website={config.profile.website}
                  serviceArea={config.regional.serviceArea}
                />
              )}
              {page === "Contacts" && (
                <CustomerContactsPanel
                  contacts={workspace.contacts}
                  leads={workspace.leads}
                  quotes={workspace.quotes || []}
                  search={search}
                  demo={demo}
                  businessName={config.profile.name}
                  initialContactId={recordId}
                  canQuote={canOpenWorkspaceTab(config, user.group, "Quotes")}
                  onAdd={() => setEditor({ kind: "contact" })}
                  onEdit={(contact) =>
                    setEditor({ kind: "contact", entity: contact })
                  }
                  onQuote={(contact, lead) =>
                    setEditor({
                      kind: "quote",
                      initialValues: lead
                        ? quotePrefillFromLead(lead, contact)
                        : {
                            client: contact.name,
                            clientEmail: contact.email,
                            clientPhone: contact.phone,
                            address: [contact.address, contact.zip]
                              .filter(Boolean)
                              .join(", "),
                            contactId: contact.id,
                          },
                    })
                  }
                />
              )}
              {(page === "Overview" || page === "Projects") && (
                <>
                  {(page === "Overview" || !canOpenPage("Overview")) && (
                    <AssignedPaperwork demo={demo} />
                  )}
                  {page === "Overview" && (
                    <OverviewAlerts
                      alerts={workspace.alerts || []}
                      user={user}
                      onRemove={
                        user.group === "owner" ||
                        config.rolePermissions[user.group].includes("alerts.manage")
                          ? (alert) => requestDelete("alert", alert)
                          : undefined
                      }
                    />
                  )}
                  {page === "Overview" &&
                    canOpenPage("Leads") &&
                    quarantinedThisWeek > 0 && (
                      <div className="overview-spam-note" role="status">
                        <ShieldAlert size={16} aria-hidden="true" />
                        <span>
                          {quarantinedThisWeek} website{" "}
                          {quarantinedThisWeek === 1
                            ? "submission was"
                            : "submissions were"}{" "}
                          held as spam in the last 7 days. Nobody was notified.
                        </span>
                        <button
                          type="button"
                          className="button secondary small-button"
                          onClick={() => navigate("Leads")}
                        >
                          Review
                        </button>
                      </div>
                    )}
                  <div className="page-heading">
                    <div>
                      <span className="eyebrow">
                        {page === "Overview"
                          ? "LET’S GET TO WORK"
                          : "THE BIG PICTURE"}
                      </span>
                      <h1>
                        {page === "Overview" ? "Project overview" : "Projects"}
                        <span className="heading-dot">.</span>
                      </h1>
                      <p>
                        Track your jobs, coordinate your team, and keep work
                        moving.
                      </p>
                    </div>
                    {canOpenWorkspaceTab(config, user.group, "Projects") && (
                      <button
                        className="button primary"
                        onClick={() => setEditor({ kind: "project" })}
                      >
                        <Plus size={17} />
                        New project
                      </button>
                    )}
                  </div>
                  {page === "Overview" && (
                    <div className="summary-strip">
                      <button
                        onClick={() => {
                          setFilter("In progress");
                        }}
                      >
                        <div>
                          <span>Active projects</span>
                          <FolderKanban size={17} />
                        </div>
                        <strong>
                          {activeProjects.length.toString().padStart(2, "0")}
                        </strong>
                        <small>
                          <span className="status-dot" />
                          {
                            workspace.projects.filter(
                              (p) => p.status === "Planning",
                            ).length
                          }{" "}
                          in planning
                        </small>
                      </button>
                      <button
                        onClick={() => {
                          navigate("Upcoming");
                        }}
                      >
                        <div>
                          <span>Open work</span>
                          <ListTodo size={18} />
                        </div>
                        <strong>
                          {openTasks.length.toString().padStart(2, "0")}
                        </strong>
                        <small>Across all your projects</small>
                      </button>
                      <button
                        onClick={() => {
                          navigate("Upcoming");
                        }}
                      >
                        <div>
                          <span>Needs attention</span>
                          <Clock3 size={17} />
                        </div>
                        <strong>
                          {lateTasks.length.toString().padStart(2, "0")}
                        </strong>
                        <small
                          className={lateTasks.length ? "attention-text" : ""}
                        >
                          {lateTasks.length
                            ? `${lateTasks.length} overdue items`
                            : "Everything is on track"}
                          <ArrowUpRight size={12} />
                        </small>
                      </button>
                      <button onClick={() => setFilter("In progress")}>
                        <div>
                          <span>Active scope value</span>
                          <CircleDollarSign size={18} />
                        </div>
                        <strong className="money-stat">
                          {money(
                            activeProjects.reduce(
                              (sum, p) =>
                                sum + scopeTotal(workspace.scope, p.id),
                              0,
                            ),
                          )}
                        </strong>
                        <small>Total for projects in progress</small>
                      </button>
                    </div>
                  )}
                  {page === "Overview" && (
                    <RecentActivity
                      workspace={workspace}
                      onProject={(id) => navigate("Projects", id, "Activity")}
                      onShowMore={() => navigate("Activity")}
                    />
                  )}
                  <div className="projects-section-heading">
                    <div>
                      <h2>
                        Your projects{" "}
                        <span className="count-pill">
                          {visibleProjects.length}
                        </span>
                      </h2>
                      {demo && (
                        <span className="sample-data-label">SAMPLE DATA</span>
                      )}
                    </div>
                    <div className="view-options">
                      <button
                        aria-label="Grid view"
                        aria-pressed={view === "grid"}
                        className={view === "grid" ? "active" : ""}
                        onClick={() => setView("grid")}
                      >
                        <Grid2X2 size={17} />
                      </button>
                      <button
                        aria-label="List view"
                        aria-pressed={view === "list"}
                        className={view === "list" ? "active" : ""}
                        onClick={() => setView("list")}
                      >
                        <List size={18} />
                      </button>
                    </div>
                  </div>
                  <div className="project-toolbar">
                    <div className="filter-tabs">
                      {(
                        [
                          "In progress",
                          "Planning",
                          "On hold",
                          "Completed",
                        ] as const
                      ).map((f) => (
                        <button
                          key={f}
                          className={filter === f ? "active" : ""}
                          aria-pressed={filter === f}
                          onClick={() => setFilter(f)}
                        >
                          {f}
                          {filter === f && (
                            <span>
                              {
                                workspace.projects.filter((p) => p.status === f)
                                  .length
                              }
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                    <label className="sort-select">
                      <SlidersHorizontal size={14} />
                      <select
                        aria-label="Sort projects"
                        value={sort}
                        onChange={(e) => setSort(e.target.value)}
                      >
                        {["Recently updated", "Name A–Z", "Scope value"].map(
                          (s) => (
                            <option key={s}>{s}</option>
                          ),
                        )}
                      </select>
                    </label>
                  </div>
                  {visibleProjects.length ? (
                    <div
                      className={`project-grid ${view === "list" ? "list-view" : ""}`}
                    >
                      {visibleProjects.map(projectCard)}
                    </div>
                  ) : (
                    <Empty
                      title={
                        !workspace.projects.length
                          ? "Your next project starts here"
                          : search
                            ? "No matching projects"
                            : filter === "In progress"
                              ? "No projects in progress"
                              : `No ${filter.toLowerCase()} projects`
                      }
                      text={
                        !workspace.projects.length
                          ? "Add a job, then build out the scope, costs, and next steps."
                          : search
                            ? "Try a different search or project status."
                            : "Choose another status to see its projects."
                      }
                      action={
                        !workspace.projects.length &&
                        canOpenWorkspaceTab(config, user.group, "Projects") ? (
                          <button
                            className="button primary"
                            onClick={() => setEditor({ kind: "project" })}
                          >
                            <Plus size={16} />
                            Create first project
                          </button>
                        ) : search ? (
                          <button
                            className="button primary"
                            onClick={() => setSearch("")}
                          >
                            Clear search
                          </button>
                        ) : undefined
                      }
                    />
                  )}
                  <div className="workspace-footer">
                    <span>
                      <span className="live-dot" />
                      {demo
                        ? "Sample changes are saved in this browser"
                        : "Shared with your company · refreshes every 30 seconds"}
                    </span>
                    <span>Made for the way you work.</span>
                  </div>
                </>
              )}
              {page === "Upcoming" && (
                <>
                  <div className="page-heading">
                    <div>
                      <span className="eyebrow">THE SCHEDULE</span>
                      <h1>
                        Calendar<span className="heading-dot">.</span>
                      </h1>
                      <p>
                        Items, inspections, deliveries, and visits across your
                        company.
                      </p>
                    </div>
                  </div>
                  <UpcomingPanel
                    includeGoogleEvents={!demo}
                    workspace={workspace}
                    initialItemId={recordId}
                    view={upcomingView}
                    onViewChange={changeUpcomingView}
                    onEditTask={(task) =>
                      setEditor({ kind: "task", entity: task })
                    }
                    onEditScope={(item) => { navigate("Projects", item.projectId, "Scope & costs"); setRecordId(item.id); }}
                    onEditProject={(project) =>
                      setEditor({ kind: "project", entity: project })
                    }
                    onOpenProject={(id) =>
                      navigate("Projects", id, "Upcoming", upcomingView)
                    }
                    onOpenLead={(id) => {
                      const lead = workspace.leads.find(
                        (item) => item.id === id,
                      );
                      navigate("Leads");
                      setSearch(lead?.name || "");
                    }}
                    onAddWork={(dueDate, projectId, workType) =>
                      setEditor({ kind: "task", projectId, dueDate, workType })
                    }
                    onToggleTask={toggle}
                    onDeleteTask={(task) => requestDelete("task", task)}
                  />
                </>
              )}
              {page === "Contractors" && (
                <>
                  <div className="page-heading">
                    <div>
                      <span className="eyebrow">
                        THE PEOPLE BEHIND THE WORK
                      </span>
                      <h1>
                        {tradeContactObject.pluralTitle}
                        <span className="heading-dot">.</span>
                      </h1>
                      <p>
                        Your trusted trades, contact details, and current
                        assignments.
                      </p>
                    </div>
                    <button
                      className="button primary"
                      onClick={() => setEditor({ kind: "contractor" })}
                    >
                      <Plus size={17} />
                      {tradeContactObject.actions.add}
                    </button>
                  </div>
                  <div className="section-intro">
                    <HardHat size={19} />
                    <h2>{tradeContactObject.pluralTitle}</h2>
                    <span className="count-pill">
                      {workspace.contractors.length}
                    </span>
                  </div>
                  <div className="contractor-toolbar">
                    <label>
                      Service
                      <select
                        aria-label="Filter contacts by service"
                        value={serviceFilter}
                        onChange={(event) =>
                          setServiceFilter(event.target.value)
                        }
                      >
                        <option value="all">All services</option>
                        {services.map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <span className="contractor-result-count" role="status">
                      {visibleContractors.length} of{" "}
                      {workspace.contractors.length} {tradeContactObject.plural}
                    </span>
                  </div>
                  <div className="contractor-list">
                    {visibleContractors.map((c) => {
                      const assignedTasks = workspace.tasks.filter(
                        (task) => task.contractorId === c.id,
                      );
                      return (
                        <article className="contractor-row" key={c.id}>
                          <Avatar name={c.name} photoUrl={contactPhotoUrl(c)} />
                          <div className="contractor-info">
                            <h3>{c.name}</h3>
                            <p>{c.company || "Independent contractor"}</p>
                            <div className="contractor-service-tags">
                              {contractorServices(c.trade).map((service) => (
                                <span className="trade-label" key={service}>
                                  {service || "Service not specified"}
                                </span>
                              ))}
                            </div>
                            {c.notes && (
                              <p className="contractor-note">{c.notes}</p>
                            )}
                          </div>
                          <div className="contractor-contact">
                            {c.email && (
                              <a href={`mailto:${c.email}`}>
                                <Mail size={14} />
                                {c.email}
                              </a>
                            )}
                            {c.phone && (
                              <span className="contractor-phone">
                                {c.phone}
                              </span>
                            )}
                            {/\d/.test(c.phone) ? (
                              <a
                                className="button secondary contractor-call"
                                href={`tel:${c.phone.replace(/[^+\d]/g, "")}`}
                                aria-label={`Call ${c.name}`}
                                title={`Call ${c.phone}`}
                              >
                                <Phone size={15} />
                                Call
                              </a>
                            ) : (
                              <span className="contractor-phone">
                                No phone number added
                              </span>
                            )}
                          </div>
                          <div className="contractor-assignments">
                            <span>
                              {assignedTasks.length} assigned{" "}
                              {assignedTasks.length === 1 ? "item" : "items"}
                            </span>
                            {assignedTasks.slice(0, 3).map((task) => (
                              <div
                                className="contractor-assignment"
                                key={task.id}
                              >
                                <button
                                  className="text-button"
                                  onClick={() =>
                                    setEditor({ kind: "task", entity: task })
                                  }
                                >
                                  {task.title}
                                  <ArrowUpRight size={12} />
                                </button>
                                <small>
                                  {
                                    workspace.projects.find(
                                      (p) => p.id === task.projectId,
                                    )?.name
                                  }
                                </small>
                              </div>
                            ))}
                            {assignedTasks.length > 3 && (
                              <small>+ {assignedTasks.length - 3} more</small>
                            )}
                          </div>
                          <button
                            className="icon-button"
                            aria-label={`Edit ${c.name}`}
                            onClick={() =>
                              setEditor({ kind: "contractor", entity: c })
                            }
                          >
                            <Pencil size={16} />
                          </button>
                        </article>
                      );
                    })}
                  </div>
                  {!visibleContractors.length && (
                    <Empty
                      title={
                        workspace.contractors.length
                          ? `No matching ${tradeContactObject.plural}`
                          : `No ${tradeContactObject.plural} yet`
                      }
                      text={
                        workspace.contractors.length
                          ? "Try a different service or search to find a trade contact."
                          : "Add your go-to trades and assign them to jobs."
                      }
                      action={
                        <button
                          className="button secondary"
                          onClick={() => {
                            if (workspace.contractors.length) {
                              setServiceFilter("all");
                              setSearch("");
                            } else setEditor({ kind: "contractor" });
                          }}
                        >
                          {workspace.contractors.length ? (
                            "Clear filters"
                          ) : (
                            <>
                              <Plus size={16} />
                              {tradeContactObject.actions.add}
                            </>
                          )}
                        </button>
                      }
                    />
                  )}
                  <p className="footnote">
                    {tradeContactObject.pluralTitle} do not automatically
                    receive app access. Invite employees from the Team page.
                  </p>
                </>
              )}
              {page === "Team" && (
                <TeamPanel
                  user={user}
                  demo={demo}
                  notify={notify}
                  twilioEnabled={config.features.twilio}
                  businessName={config.profile.name}
                  canManageTeam={
                    user.group === "owner" ||
                    config.rolePermissions[user.group].includes("team.manage")
                  }
                />
              )}
              {page === "Team map" && (
                <TeamMapPanel
                  user={user}
                  demo={demo}
                  sharing={locationSharing}
                  onInstall={() => navigate("Settings")}
                />
              )}
              {page === "Settings" && (
                <SettingsPanel
                  user={user}
                  config={config}
                  demo={demo}
                  alerts={workspace.alerts || []}
                  onSaveAlert={(data, alert) => save("alert", data, alert)}
                  onRemoveAlert={(alert) => requestDelete("alert", alert)}
                />
              )}
              {page === "Activity" && (
                <>
                  <button
                    className="back-link"
                    onClick={() => navigate("Overview")}
                  >
                    <ArrowLeft size={15} />
                    Back to overview
                  </button>
                  <JobActivity
                    workspace={workspace}
                    user={user}
                    demo={demo}
                    onLog={(id = "") => logActivity(id)}
                    onDelete={requestDelete}
                    onProject={(id) => navigate("Projects", id, "Activity")}
                    onTask={(task) => setEditor({ kind: "task", entity: task })}
                  />
                </>
              )}
            </>
          )}
          {loaded && (
            <div hidden={page !== "Generate" || Boolean(projectId)}>
              <GeneratePanel
                demo={demo}
                active={page === "Generate" && !projectId}
              />
            </div>
          )}
        </main>
      </div>
      {editor && (
        <EntityForm
          key={`${editor.kind}-${editor.entity?.id || editor.initialValues?.leadId || "new"}`}
          editor={editor}
          workspace={workspace}
          demo={demo}
          onSave={save}
          onContactPhotoChanged={(contact) => {
            syncVersion.current++;
            const current = workspaceRef.current;
            commit({
              ...current,
              contractors: current.contractors.map((item) =>
                item.id === contact.id ? contact : item,
              ),
            });
            setEditor((currentEditor) =>
              currentEditor?.kind === "contractor" &&
              currentEditor.entity?.id === contact.id
                ? { ...currentEditor, entity: contact }
                : currentEditor,
            );
          }}
          onClose={() => setEditor(null)}
        />
      )}
      {deleting && (
        <Modal
          title={deleting.kind === "project" ? `Delete ${(deleting.entity as Project).name}?` : `Delete this ${deleting.kind === "attachment" ? "file" : deleting.kind === "comment" ? "note" : deleting.kind === "activity" ? "activity" : deleting.kind === "alert" ? "alert" : "item"}?`}
          subtitle={deleting.kind === "project" ? "This permanently removes the project, its tasks, scope, notes, activity, and files for everyone. Linked quotes remain available. Projects with paperwork or payments cannot be deleted." : "This removes it for everyone in your workspace and cannot be undone."}
          onClose={() => {
            if (!deleteBusy) setDeleting(null);
          }}
        >
          {deleting.kind === "project" && (
            <label className="field">
              <span>Type the project name to confirm</span>
              <input
                autoFocus
                value={deleteConfirmationName}
                onChange={(event) => setDeleteConfirmationName(event.target.value)}
                placeholder={(deleting.entity as Project).name}
                disabled={deleteBusy}
              />
            </label>
          )}
          <div className="modal-footer">
            <button
              className="button secondary"
              disabled={deleteBusy}
              onClick={() => setDeleting(null)}
            >
              Cancel
            </button>
            <button
              className="button danger"
              disabled={deleteBusy || (deleting.kind === "project" && deleteConfirmationName.trim() !== (deleting.entity as Project).name)}
              onClick={() => void remove()}
            >
              {deleteBusy ? "Deleting…" : deleting.kind === "project" ? "Delete project" : "Delete"}
            </button>
          </div>
        </Modal>
      )}
      {toast && (
        <div
          className={`toast ${toast.error ? "toast-error" : ""}`}
          role={toast.error ? "alert" : "status"}
        >
          {toast.error ? <CircleAlert size={18} /> : <Check size={18} />}
          <span>{toast.message}</span>
          <button
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
          >
            <X size={16} />
          </button>
        </div>
      )}
      {activityProject !== null && (
        <ActivityLogForm
          workspace={workspace}
          user={user}
          demo={demo}
          projectId={activityProject}
          initialType={activityType}
          onClose={() => setActivityProject(null)}
          onUpload={upload}
          onSave={async (data, requestId) => {
            await save("activity", data, undefined, requestId);
          }}
        />
      )}
    </div>
    </RegionalFormatProvider>
  );
}
