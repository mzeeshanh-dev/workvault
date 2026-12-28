"use client";

import { useQuery } from "@tanstack/react-query";
import { apiPage } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type { ProjectModule, ProjectSummary } from "@/lib/api/types";

export interface ProjectOption {
  id: string;
  name: string;
  modules: ProjectModule[];
  reportColumns: string[];
}

/** Current (non-archived) projects of the workspace, for project selectors. */
export function useProjectOptions() {
  const params = { status: "current", limit: 100, options: true };
  return useQuery({
    queryKey: queryKeys.projects.list(params),
    queryFn: () => apiPage<ProjectSummary>("/api/v1/projects?status=current&limit=100"),
    select: (page): ProjectOption[] => page.data.map((p) => ({ id: p._id, name: p.name, modules: p.modules ?? [], reportColumns: p.reportColumns ?? [] })),
    staleTime: 60_000,
  });
}

/** The modules of one project (empty while loading or when it has none). */
export function useProjectModules(projectId: string): ProjectModule[] {
  const { data } = useProjectOptions();
  return data?.find((p) => p.id === projectId)?.modules ?? [];
}
