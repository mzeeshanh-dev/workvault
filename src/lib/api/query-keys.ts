/**
 * Central TanStack Query keys. Every key is rooted so whole areas can be invalidated together.
 * The entire cache is cleared on login, logout and workspace switch, so cached records from one
 * user or workspace can never be shown to another.
 */
export const queryKeys = {
  me: ["me"] as const,
  dashboard: ["dashboard"] as const,
  projects: {
    all: ["projects"] as const,
    list: (params: Record<string, unknown>) => ["projects", "list", params] as const,
    detail: (id: string) => ["projects", "detail", id] as const,
  },
  documents: {
    all: ["documents"] as const,
    list: (params: Record<string, unknown>) => ["documents", "list", params] as const,
    detail: (id: string) => ["documents", "detail", id] as const,
    versions: (id: string) => ["documents", "versions", id] as const,
    version: (id: string, n: number) => ["documents", "version", id, n] as const,
  },
  files: {
    all: ["files"] as const,
    list: (params: Record<string, unknown>) => ["files", "list", params] as const,
    folders: (projectId: string) => ["files", "folders", projectId] as const,
    status: ["files", "status"] as const,
  },
  progress: {
    all: ["progress"] as const,
    list: (params: Record<string, unknown>) => ["progress", "list", params] as const,
    detail: (id: string) => ["progress", "detail", id] as const,
    versions: (id: string) => ["progress", "versions", id] as const,
    sameDay: (projectId: string, workDate: string, moduleName: string) => ["progress", "same-day", projectId, workDate, moduleName] as const,
  },
  assistant: {
    all: ["assistant"] as const,
    conversations: ["assistant", "conversations"] as const,
    conversation: (id: string) => ["assistant", "conversation", id] as const,
  },
  reports: {
    preview: (params: Record<string, unknown>) => ["reports", "preview", params] as const,
  },
  groq: {
    all: ["groq"] as const,
    credentials: ["groq", "credentials"] as const,
    usage: ["groq", "usage"] as const,
  },
  sessions: ["sessions"] as const,
  admin: {
    all: ["admin"] as const,
    users: (params: Record<string, unknown>) => ["admin", "users", params] as const,
    user: (id: string) => ["admin", "user", id] as const,
    overview: (days: number) => ["admin", "overview", days] as const,
    traffic: (days: number) => ["admin", "traffic", days] as const,
    aiUsage: (days: number) => ["admin", "ai-usage", days] as const,
    activity: (params: Record<string, unknown>) => ["admin", "activity", params] as const,
    logs: (params: Record<string, unknown>) => ["admin", "logs", params] as const,
  },
};
