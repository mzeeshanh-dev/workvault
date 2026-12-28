/** Shapes returned by the API, as consumed by the UI. */
import type { ReportColumnKey, ReportRowData } from "@/lib/reports/report-columns";

export type DocumentStatus = "draft" | "published" | "archived";
export type ProjectStatus = "planning" | "active" | "on_hold" | "completed" | "archived";
export type WorkspaceRole = "WORKSPACE_OWNER" | "WORKSPACE_ADMIN" | "MEMBER" | "VIEWER";

export interface Ref {
  _id: string;
  name: string;
}

export interface ProjectModule {
  name: string;
  description?: string;
  status?: string;
}

export interface ProjectSummary {
  _id: string;
  name: string;
  slug: string;
  description: string;
  status: ProjectStatus;
  technologies: string[];
  repositoryUrl?: string;
  deploymentUrl?: string;
  modules?: ProjectModule[];
  reportColumns?: string[];
  documentCount?: number;
  entryCount?: number;
  fileCount?: number;
  lastWorkDate?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectDetail extends ProjectSummary {
  objectives: string[];
  statistics: {
    documents: number;
    drafts: number;
    published: number;
    archived: number;
    words: number;
    files: number;
    storageBytes: number;
    progressEntries: number;
    firstWorkDate: string | null;
    lastWorkDate: string | null;
  };
}

export interface DocumentSummary {
  _id: string;
  title: string;
  type?: string;
  status: DocumentStatus;
  plainText?: string;
  wordCount?: number;
  revision: number;
  projectId: Ref | null;
  createdBy?: Ref | null;
  updatedBy?: Ref | null;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentDetail extends DocumentSummary {
  content: Record<string, unknown>;
  versionCount: number;
  lastVersionAt?: string;
}

export interface DocumentSaveResult {
  _id: string;
  title: string;
  type?: string;
  status: DocumentStatus;
  revision: number;
  wordCount: number;
  versionCount: number;
  updatedAt: string;
}

export type VersionReason = "created" | "checkpoint" | "manual" | "restore" | "before_restore";

export interface VersionSummary {
  _id: string;
  versionNumber: number;
  revision: number;
  title: string;
  preview: string;
  wordCount: number;
  reason: VersionReason;
  savedBy: Ref | null;
  createdAt: string;
}

export interface VersionDetail extends VersionSummary {
  content: Record<string, unknown>;
}

export type IngestionStatus = "not_applicable" | "queued" | "processing" | "completed" | "no_text" | "duplicate" | "failed";
export type FileLifecycle = "active" | "deletion_pending" | "storage_deleted" | "deleted";

export interface FileItem {
  id: string;
  filename: string;
  extension: string;
  mimeType: string;
  size: number;
  projectId: string;
  projectName?: string;
  folderId?: string;
  ownerId: string;
  ownerName?: string;
  lifecycle: FileLifecycle;
  ingestion: {
    status: IngestionStatus;
    knowledgeStatus?: "pending" | "completed" | "failed" | "skipped";
    error?: string;
    errorCode?: string;
    attempts: number;
    pageCount?: number;
    chunkCount?: number;
    knowledgeCount?: number;
    truncated?: boolean;
    completedAt?: string;
  };
  createdAt: string;
}

export interface DeletionResult {
  fileId: string;
  state: FileLifecycle;
  completed: boolean;
  storageRemoved: boolean;
  error?: string;
}

export type CredentialState = "ACTIVE" | "NEAR_LIMIT" | "COOLDOWN" | "INVALID" | "DISABLED";
export type ConnectionStatus =
  | "UNTESTED"
  | "CONNECTED"
  | "INVALID_API_KEY"
  | "MODEL_UNAVAILABLE"
  | "RATE_LIMITED"
  | "NETWORK_ERROR"
  | "CONFIGURATION_MISSING"
  | "PROVIDER_ERROR"
  | "FORBIDDEN";

export interface GroqCredentialView {
  id: string;
  label: string;
  maskedKey: string;
  organizationName: string;
  quotaGroupId: string;
  quotaGroupName?: string;
  preferredModel: string;
  availableModels: string[];
  modelsFetchedAt?: string;
  isActive: boolean;
  isValid: boolean;
  connectionStatus: ConnectionStatus;
  connectionMessage?: string;
  lastTestedAt?: string;
  lastUsedAt?: string;
  state: CredentialState;
  resumeAt?: string;
  cooldownReason?: string;
  createdAt: string;
}

export interface ConnectionTestResult {
  status: ConnectionStatus;
  message: string;
  model?: string;
  modelsAvailable: number;
  latencyMs?: number;
}

export interface DimensionUsage {
  dimension: "requestsPerDay" | "tokensPerMinute" | "requestsPerMinute" | "tokensPerDay";
  used: number;
  limit: number;
  ratio: number;
  remaining: number;
  source: "provider" | "estimated";
  resetAt?: string;
}

export interface Limits {
  requestsPerMinute: number;
  requestsPerDay: number;
  tokensPerMinute: number;
  tokensPerDay: number;
}

export interface UsageKey extends GroqCredentialView {
  index: number;
  usable: boolean;
  groupName: string;
  sharedWith: number;
  limits: Limits;
  limitsSource: Record<keyof Limits, "configured" | "default">;
  dimensions: DimensionUsage[];
  statusReason?: string;
  providerSnapshot: { observedAt: string; requestsPerDayLimit?: number; tokensPerMinuteLimit?: number } | null;
  requestsAllTime: number;
}

export interface UsageOverview {
  generatedAt: string;
  timeZone: string;
  dayResetsAt: string;
  cutoffPercent: number;
  overview: {
    configured: number;
    healthy: number;
    nearLimit: number;
    cooldown: number;
    invalid: number;
    disabled: number;
    requestsLeftToday: number;
    tokensLeftToday: number;
    requestsLeftThisMinute: number;
  };
  today: { requests: number; failed: number; promptTokens: number; completionTokens: number; totalTokens: number };
  keys: UsageKey[];
  history: Array<{ date: string; requests: number; failed: number; promptTokens: number; completionTokens: number }>;
  recentEvents: Array<{
    id: string;
    timestamp: string;
    model: string;
    purpose: string;
    credentialLabel: string;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    durationMs: number;
    statusCode: number;
    outcome: string;
    errorCode?: string;
    attempt: number;
  }>;
}

export interface SessionInfo {
  id: string;
  userAgent?: string;
  ipAddress?: string;
  createdAt: string;
  lastUsedAt: string;
  current: boolean;
}

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  systemRole: "SUPER_ADMIN" | "USER";
  status: "active" | "suspended";
  lastLoginAt?: string;
  createdAt: string;
  projects: number;
  entries: number;
  lastEntryAt: string | null;
}

export interface DailyPoint {
  date: string;
  value: number;
}

export interface CountItem {
  key: string;
  count: number;
}

export interface AdminOverview {
  days: number;
  totals: {
    users: number;
    suspended: number;
    superAdmins: number;
    signups7: number;
    signups30: number;
    active7: number;
    active30: number;
    workspaces: number;
    projects: number;
    entries: number;
    notes: number;
    files: number;
    storageBytes: number;
    groqKeys: number;
    aiCalls: number;
    aiTokens: number;
    aiFailures: number;
    pageViews: number;
    visitors: number;
    errors24h: number;
  };
  series: { signups: DailyPoint[]; entries: DailyPoint[]; pageViews: DailyPoint[]; aiCalls: DailyPoint[] };
  recentSignups: Array<{ id: string; name: string; email: string; createdAt: string; systemRole: string; status: string }>;
}

export interface AdminTraffic {
  days: number;
  totals: { views: number; visitors: number; signedInShare: number; viewsPerVisit: number };
  series: { views: DailyPoint[]; visitors: DailyPoint[] };
  topPages: CountItem[];
  referrers: CountItem[];
  devices: CountItem[];
  browsers: CountItem[];
  countries: CountItem[];
}

export interface AdminAiUsage {
  days: number;
  totals: { calls: number; tokens: number; failures: number; avgLatencyMs: number };
  series: { calls: DailyPoint[]; tokens: DailyPoint[]; failures: DailyPoint[] };
  byPurpose: CountItem[];
  byModel: CountItem[];
  byOutcome: CountItem[];
  topUsers: Array<{ id: string; name: string; email: string; calls: number; tokens: number }>;
}

export interface AdminActivityEvent {
  id: string;
  action: string;
  targetType: string;
  actorId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  ipAddress: string | null;
  metadata: Record<string, string | number | boolean>;
  createdAt: string;
}

export interface AdminLogEntry {
  id: string;
  level: "warn" | "error";
  message: string;
  requestId: string | null;
  path: string | null;
  errorName: string | null;
  errorMessage: string | null;
  errorCode: string | null;
  createdAt: string;
}

export interface AdminUserDetail {
  user: {
    id: string;
    name: string;
    email: string;
    systemRole: "SUPER_ADMIN" | "USER";
    status: "active" | "suspended";
    timezone: string;
    lastLoginAt: string | null;
    lastEntryAt: string | null;
    createdAt: string;
    lockedUntil: string | null;
  };
  workspaces: Array<{ id: string; name: string; role: string; personal: boolean }>;
  counts: { projects: number; entries: number; notes: number; files: number; storageBytes: number; groqKeys: number };
  groqKeys: Array<{ label: string; isActive: boolean; isValid: boolean; status: string; model: string; lastUsedAt: string | null }>;
  ai30d: { calls: number; tokens: number; failures: number };
  sessions: Array<{ id: string; userAgent: string | null; ipAddress: string | null; lastUsedAt: string; createdAt: string }>;
  activity: Array<{ id: string; action: string; targetType: string; metadata: Record<string, string | number | boolean>; createdAt: string }>;
  entrySeries: DailyPoint[];
}

// ─────────────────────────────── Progress ───────────────────────────────

export type EnrichmentStatus = "pending" | "processing" | "completed" | "failed" | "skipped";
export type WorkItemStatus = "implemented" | "in_progress" | "investigated" | "planned" | "unresolved";

export interface ProgressInsights {
  summary: string;
  description: string;
  workItems: Array<{ text: string; status: WorkItemStatus }>;
  accomplishments: string[];
  featuresImplemented: string[];
  bugsFixed: string[];
  problemsInvestigated: string[];
  solutionsApplied: string[];
  modulesAffected: string[];
  apisAffected: string[];
  technologies: string[];
  databaseChanges: string[];
  decisions: string[];
  blockers: string[];
  pendingWork: string[];
  followUps: string[];
  keywords: string[];
}

export interface ProgressEntry {
  id: string;
  projectId: string;
  projectName?: string;
  createdBy: string;
  authorName?: string;
  originalInput: string;
  workDate: string;
  timezone: string;
  occurredAt: string;
  tags: string[];
  moduleName: string | null;
  insights: ProgressInsights | null;
  enrichment: {
    status: EnrichmentStatus;
    attempts: number;
    error?: string;
    errorCode?: string;
    model?: string;
    completedAt?: string;
    stale: boolean;
  };
  revision: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProgressEntryVersion {
  revision: number;
  originalInput: string;
  workDate: string;
  tags: string[];
  summary?: string;
  editedBy: string;
  createdAt: string;
}

// ─────────────────────────────── Dashboard ───────────────────────────────

export interface DashboardStats {
  today: string;
  timeZone: string;
  projects: { total: number; active: number; archived: number };
  progress: { today: number; thisWeek: number; thisMonth: number; total: number; pendingEnrichment: number };
  timeline: Array<{ date: string; entries: number; itemsDone: number; aiCalls: number }>;
  /** Entries per day for the (up to three) busiest projects of the last 30 days. */
  projectTimeline: Array<{ projectId: string; name: string; points: DailyPoint[] }>;
  recentActivity: ProgressEntry[];
  recentAccomplishments: Array<{ text: string; workDate: string; projectName: string; entryId: string }>;
  followUps: Array<{ kind: "blocker" | "pending" | "follow_up"; text: string; workDate: string; projectName: string; entryId: string }>;
  documents: { recent: FileItem[]; pendingProcessing: number };
  notes: { total: number };
  ai: { activeKeys: number; requests24h: number; tokens24h: number };
}

// ─────────────────────────────── Assistant ───────────────────────────────

export type AssistantMode = "records" | "interview";
export type ChatSourceKind = "progress" | "knowledge" | "document_chunk" | "file" | "note" | "project";

export interface ChatSource {
  ref: string;
  kind: ChatSourceKind;
  title: string;
  projectId: string;
  projectName: string;
  date?: string;
  timestamp?: string;
  recordId?: string;
  fileName?: string;
  location?: string;
  verification?: string;
  href: string;
  excerpt: string;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  sources: ChatSource[];
  insufficient?: boolean;
  grounding?: "records" | "none-found" | "retrieval-failed" | "uncited";
  searched?: Array<{ source: string; status: "ok" | "failed"; count: number }>;
  toolsUsed?: string[];
  mode?: AssistantMode;
  createdAt: string;
}

export interface ConversationSummary {
  id: string;
  title: string;
  projectIds: string[];
  updatedAt: string;
}

export interface ConversationDetail extends ConversationSummary {
  messages: ChatMessage[];
}

// ─────────────────────────────── Reports ───────────────────────────────

export type ReportGrouping = "daily" | "weekly" | "monthly";
export type ReportFormat = "pdf" | "docx" | "csv" | "md";

export type ReportRow = ReportRowData;
export type ReportOrientation = "landscape" | "portrait";

export interface ReportPreview {
  title: string;
  projectNames: string[];
  columns: ReportColumnKey[];
  orientation: ReportOrientation;
  moduleName: string | null;
  preparedBy: { name: string; email: string };
  preparedFor: string | null;
  workspaceName: string;
  coverLetter: boolean;
  highlights: {
    itemsDone: number;
    itemsInProgress: number;
    itemsPlanned: number;
    bugsFixed: number;
    features: number;
    modules: Array<{ name: string; entries: number }>;
    topAccomplishments: string[];
    technologies: string[];
  };
  from: string;
  to: string;
  grouping: ReportGrouping;
  timeZone: string;
  generatedOn: string;
  groups: Array<{ key: string; label: string; rows: ReportRow[] }>;
  totals: { entries: number; activeDays: number };
  openItems: Array<{ date: string; project: string; text: string }>;
  documents: Array<{ filename: string; project: string; uploaded: string }>;
}
