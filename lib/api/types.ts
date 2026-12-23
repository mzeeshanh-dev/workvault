/** Shapes returned by the API, as consumed by the UI. */

export type DocumentStatus = "draft" | "published" | "archived";
export type ProjectStatus = "planning" | "active" | "on_hold" | "completed" | "archived";
export type WorkspaceRole = "WORKSPACE_OWNER" | "WORKSPACE_ADMIN" | "MEMBER" | "VIEWER";

export interface Ref {
  _id: string;
  name: string;
}

export interface ProjectSummary {
  _id: string;
  name: string;
  slug: string;
  description: string;
  status: ProjectStatus;
  technologies: string[];
  documentCount?: number;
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

export interface FileItem {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  format?: string;
  projectId: Ref | string;
  folderId?: string;
  owner: Ref | string;
  createdAt: string;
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
  | "PROVIDER_ERROR";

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
  }>;
}

export interface DashboardStats {
  projects: { active: number; total: number; archived: number };
  documents: { total: number; drafts: number; published: number; updatedThisWeek: number; words: number };
  storage: { files: number; bytes: number };
  ai: { activeKeys: number; requests24h: number; tokens24h: number };
  recentDocuments: DocumentSummary[];
  projectActivity: Array<{ id: string; name: string; status: ProjectStatus; documents: number; lastUpdated: string }>;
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
}

export interface ProgressColumn {
  key: string;
  label: string;
  kind: "select" | "text" | "longtext";
  options: string[];
  aiSummarize: boolean;
}

export interface ProgressReportView {
  _id: string;
  projectId: string | Ref;
  title: string;
  cadence: "daily" | "weekly" | "monthly";
  columns: ProgressColumn[];
  entries?: number;
  lastDate?: string | null;
  updatedAt: string;
}

export type ProgressStatus = "completed" | "in_progress" | "blocked" | "planned";

export interface ProgressEntryView {
  _id: string;
  date: string;
  values: Record<string, string>;
  originalValues: Record<string, string>;
  details?: { activity?: string; outcome?: string; status?: ProgressStatus; blockers?: string[]; nextSteps?: string[] };
  createdBy?: Ref | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProgressSummaryResult {
  summary: string;
  activity: string;
  outcome: string;
  status: ProgressStatus;
  blockers: string[];
  nextSteps: string[];
  original: string;
  model: string;
  usage: { promptTokens: number; completionTokens: number; totalTokens: number };
}
