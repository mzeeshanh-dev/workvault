"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { FolderGit2, Plus, Search } from "lucide-react";
import { apiPage, errorMessage, qs } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type { ProjectSummary } from "@/lib/api/types";
import { PROJECT_STATUS_OPTIONS, PROJECT_STATUS_TONE, projectStatusLabel } from "@/lib/documents/document-types";
import { formatDate } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { Alert, Badge, EmptyState, Skeleton } from "@/components/ui/feedback";
import { Card, PageHeader, Pager } from "@/components/ui/layout";
import { ProjectFormDialog } from "@/components/projects/project-form-dialog";

function ProjectsView() {
  const { canWrite } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("current");
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const debounced = useDebouncedValue(search.trim(), 300);

  useEffect(() => {
    if (searchParams.get("new") === "1" && canWrite) setCreating(true);
  }, [searchParams, canWrite]);

  const params = { status, search: debounced, page };
  const { data, isLoading, isError, error, isFetching } = useQuery({
    queryKey: queryKeys.projects.list(params),
    queryFn: () => apiPage<ProjectSummary>(`/api/v1/projects${qs({ ...params, limit: 24 })}`),
    placeholderData: keepPreviousData,
  });
  const projects = data?.data ?? [];
  const filtered = !!debounced || status !== "current";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Projects"
        description="Engineering initiatives and their documentation."
        actions={
          canWrite && (
            <Button variant="primary" onClick={() => setCreating(true)}>
              <Plus className="h-3.5 w-3.5" /> New project
            </Button>
          )
        }
      />

      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-foreground-subtle" />
          <Input aria-label="Search projects" placeholder="Search by name, description or technology…" value={search} onChange={(e) => (setSearch(e.target.value), setPage(1))} className="pl-8" />
        </div>
        <Select aria-label="Filter by status" value={status} onChange={(e) => (setStatus(e.target.value), setPage(1))} className="sm:w-48">
          <option value="current">All current</option>
          {PROJECT_STATUS_OPTIONS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
          <option value="all">Everything (incl. archived)</option>
        </Select>
      </div>

      {isError ? (
        <Alert tone="danger" title="Could not load projects">
          {errorMessage(error)}
        </Alert>
      ) : isLoading ? (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-40" />
          ))}
        </div>
      ) : projects.length === 0 ? (
        <EmptyState
          icon={FolderGit2}
          title={filtered ? "No matching projects" : "No projects yet"}
          description={filtered ? "Try a different search or status." : "Create a project to organize its documentation and files."}
          action={
            !filtered && canWrite ? (
              <Button variant="primary" onClick={() => setCreating(true)}>
                <Plus className="h-3.5 w-3.5" /> Create project
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className={`grid gap-3 md:grid-cols-2 lg:grid-cols-3 ${isFetching ? "opacity-70" : ""}`}>
          {projects.map((p) => (
            <Link key={p._id} href={`/projects/${p._id}`} className="group rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">
              <Card className="flex h-full flex-col p-4 transition group-hover:border-border-light">
                <div className="mb-3 flex items-start justify-between gap-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded border border-border bg-surface-elevated text-primary">
                    <FolderGit2 className="h-4 w-4" />
                  </span>
                  <Badge tone={PROJECT_STATUS_TONE[p.status]}>{projectStatusLabel(p.status)}</Badge>
                </div>
                <h3 className="line-clamp-1 text-sm font-semibold text-foreground group-hover:text-primary">{p.name}</h3>
                <p className="mt-1 line-clamp-2 flex-1 text-xs leading-relaxed text-foreground-muted">{p.description || "No description."}</p>
                {p.technologies.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1">
                    {p.technologies.slice(0, 4).map((t) => (
                      <Badge key={t}>{t}</Badge>
                    ))}
                  </div>
                )}
                <div className="mt-3 flex justify-between border-t border-border/70 pt-3 text-[11px] text-foreground-subtle">
                  <span>
                    {p.documentCount ?? 0} document{p.documentCount === 1 ? "" : "s"}
                  </span>
                  <span>Updated {formatDate(p.updatedAt)}</span>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}

      <Pager pagination={data?.pagination} onPage={setPage} />

      <ProjectFormDialog
        open={creating}
        onClose={() => {
          setCreating(false);
          if (searchParams.get("new")) router.replace("/projects");
        }}
        onSaved={(p) => router.push(`/projects/${p._id}`)}
      />
    </div>
  );
}

export default function ProjectsPage() {
  return (
    <Suspense>
      <ProjectsView />
    </Suspense>
  );
}
