"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, ArrowLeft, FolderGit2, Pencil, Trash2 } from "lucide-react";
import { api, errorMessage } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type { ProjectDetail } from "@/lib/api/types";
import { PROJECT_STATUS_TONE, projectStatusLabel } from "@/lib/documents/document-types";
import { useAuth } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { Alert, Badge, Skeleton } from "@/components/ui/feedback";
import { ConfirmDialog } from "@/components/ui/dialog";
import { PageHeader } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { ProjectFormDialog } from "@/components/projects/project-form-dialog";
import { ProjectProfile } from "@/components/projects/project-profile";
import { ProjectNotesTab } from "@/components/projects/project-notes-tab";
import { EntryComposer } from "@/components/progress/entry-composer";
import { EntryTimeline } from "@/components/progress/entry-timeline";
import { DocumentLibrary } from "@/components/library/document-library";
import { cn } from "@/lib/utils";

type Tab = "progress" | "documents" | "notes";
const TABS: Array<{ id: Tab; label: string }> = [
  { id: "progress", label: "Progress timeline" },
  { id: "documents", label: "Documents" },
  { id: "notes", label: "Notes" },
];

export default function ProjectDetailsPage() {
  const projectId = useParams<{ id: string }>()?.id ?? "";
  const router = useRouter();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { canWrite, isWorkspaceAdmin } = useAuth();
  const [tab, setTab] = useState<Tab>("progress");
  const [page, setPage] = useState(1);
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
            </>
          )
        }
      />

      {archived && <Alert tone="warning">This project is archived. It is hidden from the project list but its records are kept.</Alert>}

      {project ? <ProjectProfile project={project} /> : <Skeleton className="h-28" />}

      <div className="border-b border-border" role="tablist" aria-label="Project sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn("-mb-px border-b-2 px-4 py-2 text-sm transition", tab === t.id ? "border-primary text-foreground" : "border-transparent text-foreground-muted hover:text-foreground")}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" className="space-y-4">
        {tab === "progress" && (
          <>
            {canWrite && !archived && <EntryComposer defaultProjectId={projectId} />}
            <EntryTimeline filters={{ projectId, page }} onPage={setPage} showProject={false} />
          </>
        )}
        {tab === "documents" && <DocumentLibrary projectId={projectId} />}
        {tab === "notes" && <ProjectNotesTab projectId={projectId} canWrite={canWrite} />}
      </div>

      {project && <ProjectFormDialog open={editing} onClose={() => setEditing(false)} project={project} />}

      <ConfirmDialog
        open={confirmArchive}
        onClose={() => setConfirmArchive(false)}
        onConfirm={() => archiveMutation.mutate(true)}
        loading={archiveMutation.isPending}
        title="Archive project?"
        description="The project will be hidden from the project list. Progress, documents and notes are kept and the project can be restored."
        confirmLabel="Archive"
        tone="primary"
      />

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => deleteMutation.mutate()}
        loading={deleteMutation.isPending}
        title="Delete project permanently?"
        description="All progress entries, notes, version history, folders and uploaded documents (including their Cloudinary files and extracted knowledge) of this project will be deleted. This cannot be undone."
        confirmLabel="Delete project"
        confirmText={project?.name}
      />
    </div>
  );
}
