"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, ArrowLeft, BookOpen, FileText, FolderGit2, HardDrive, Pencil, Plus, Trash2 } from "lucide-react";
import { api, errorMessage } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type { ProjectDetail } from "@/lib/api/types";
import { PROJECT_STATUS_TONE, projectStatusLabel } from "@/lib/documents/document-types";
import { formatBytes } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { Alert, Badge, Skeleton } from "@/components/ui/feedback";
import { ConfirmDialog } from "@/components/ui/dialog";
import { PageHeader, StatCard } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { ProjectFormDialog } from "@/components/projects/project-form-dialog";
import { DocumentList } from "@/components/documents/document-list";
import { FilesPanel } from "@/components/files/files-panel";
import { ProgressPanel } from "@/components/progress/progress-panel";
import { cn } from "@/lib/utils";

type Tab = "documentation" | "progress" | "stakeholders" | "files";
const TABS: Tab[] = ["documentation", "progress", "stakeholders", "files"];

export default function ProjectDetailsPage() {
  const projectId = useParams<{ id: string }>()?.id ?? "";
  const router = useRouter();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { canWrite, isWorkspaceAdmin } = useAuth();
  const [tab, setTab] = useState<Tab>("documentation");
  const [editing, setEditing] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const { data: project, isLoading, isError, error } = useQuery({
    queryKey: queryKeys.projects.detail(projectId),
    queryFn: () => api<ProjectDetail>(`/api/v1/projects/${projectId}`),
    enabled: !!projectId,
  });

  const archiveMutation = useMutation({
    mutationFn: (archive: boolean) => api(`/api/v1/projects/${projectId}`, { method: "PATCH", body: { status: archive ? "archived" : "active" } }),
    onSuccess: (_d, archive) => {
      toast.success(archive ? "Project archived" : "Project restored");
      setConfirmArchive(false);
      queryClient.invalidateQueries({ queryKey: queryKeys.projects.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    },
    onError: (err) => toast.error("Action failed", errorMessage(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: () => api<{ filesPendingCleanup: number }>(`/api/v1/projects/${projectId}`, { method: "DELETE" }),
    onSuccess: (res) => {
      toast.success("Project deleted", res.filesPendingCleanup ? `${res.filesPendingCleanup} file(s) will be removed from storage on retry.` : undefined);
      queryClient.clear();
      router.replace("/projects");
    },
    onError: (err) => toast.error("Delete failed", errorMessage(err)),
  });

  if (isError) {
    return (
      <div className="space-y-4">
        <Link href="/projects" className="inline-flex items-center gap-1.5 text-xs text-foreground-muted hover:text-foreground">
          <ArrowLeft className="h-3.5 w-3.5" /> Projects
        </Link>
        <Alert tone="danger" title="Project unavailable">
          {errorMessage(error, "This project does not exist in the current workspace.")}
        </Alert>
      </div>
    );
  }

  const archived = project?.status === "archived";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={
          <Link href="/projects" className="inline-flex items-center gap-1.5 text-xs text-foreground-muted hover:text-foreground">
            <ArrowLeft className="h-3.5 w-3.5" /> Projects
          </Link>
        }
        title={
          isLoading || !project ? (
            <Skeleton className="h-7 w-64" />
          ) : (
            <span className="flex items-center gap-3">
              <FolderGit2 className="h-6 w-6 shrink-0 text-primary" />
              <span className="truncate">{project.name}</span>
              <Badge tone={PROJECT_STATUS_TONE[project.status]}>{projectStatusLabel(project.status)}</Badge>
            </span>
          )
        }
        description={project?.description || (project ? "No description." : undefined)}
        actions={
          project &&
          canWrite && (
            <>
              <Button onClick={() => setEditing(true)}>
                <Pencil className="h-3.5 w-3.5" /> Edit
              </Button>
              {archived ? (
                <Button onClick={() => archiveMutation.mutate(false)} loading={archiveMutation.isPending}>
                  <ArchiveRestore className="h-3.5 w-3.5" /> Restore
                </Button>
              ) : (
                <Button onClick={() => setConfirmArchive(true)}>
                  <Archive className="h-3.5 w-3.5" /> Archive
                </Button>
              )}
              {isWorkspaceAdmin && (
                <Button variant="danger" onClick={() => setConfirmDelete(true)} aria-label="Delete project permanently">
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              )}
              <Link href={`/projects/${projectId}/documents/new`} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-white hover:bg-primary-hover">
                <Plus className="h-3.5 w-3.5" /> New document
              </Link>
            </>
          )
        }
      />

      {archived && <Alert tone="warning">This project is archived. It is hidden from the project list but its documents and files are kept.</Alert>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {!project ? (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[104px]" />)
        ) : (
          <>
            <StatCard label="Documents" value={project.statistics.documents} icon={BookOpen} hint={`${project.statistics.published} published · ${project.statistics.drafts} drafts`} />
            <StatCard label="Words" value={project.statistics.words.toLocaleString("en-US")} icon={FileText} hint="Across current documents" />
            <StatCard label="Files" value={project.statistics.files} icon={HardDrive} hint={formatBytes(project.statistics.storageBytes)} />
            <StatCard label="Archived documents" value={project.statistics.archived} icon={Archive} />
          </>
        )}
      </div>

      <div className="border-b border-border" role="tablist" aria-label="Project sections">
        {TABS.map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={cn(
              "-mb-px border-b-2 px-4 py-2 text-sm capitalize transition",
              tab === t ? "border-primary text-foreground" : "border-transparent text-foreground-muted hover:text-foreground"
            )}
          >
            {t}
          </button>
        ))}
      </div>

      <div role="tabpanel">
        {(tab === "documentation" || tab === "stakeholders") && (
          <DocumentList
            key={tab}
            projectId={projectId}
            category={tab}
            emptyAction={
              canWrite && (
                <Link href={`/projects/${projectId}/documents/new?category=${tab}`} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-white hover:bg-primary-hover">
                  <Plus className="h-3.5 w-3.5" /> {tab === "stakeholders" ? "Create stakeholder register" : "Create document"}
                </Link>
              )
            }
          />
        )}
        {tab === "progress" && <ProgressPanel projectId={projectId} />}
        {tab === "files" && <FilesPanel projectId={projectId} />}
      </div>

      {project && <ProjectFormDialog open={editing} onClose={() => setEditing(false)} project={project} />}

      <ConfirmDialog
        open={confirmArchive}
        onClose={() => setConfirmArchive(false)}
        onConfirm={() => archiveMutation.mutate(true)}
        loading={archiveMutation.isPending}
        title="Archive project?"
        description="The project will be hidden from the project list. Documents and files are kept and the project can be restored."
        confirmLabel="Archive"
        tone="primary"
      />

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => deleteMutation.mutate()}
        loading={deleteMutation.isPending}
        title="Delete project permanently?"
        description="All documents, version history, folders and stored files of this project will be deleted. This cannot be undone."
        confirmLabel="Delete project"
        confirmText={project?.name}
      />
    </div>
  );
}
