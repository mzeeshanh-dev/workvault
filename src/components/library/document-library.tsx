"use client";

import React, { useState } from "react";
import { FileText, Search } from "lucide-react";
import { errorMessage } from "@/lib/api/client";
import { useAuth } from "@/providers/auth-provider";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useFiles } from "@/hooks/use-files";
import { Input, Select } from "@/components/ui/form";
import { Alert, EmptyState, Skeleton } from "@/components/ui/feedback";
import { Pager } from "@/components/ui/layout";
import { ProjectSelect } from "@/components/ui/project-select";
import { UploadPanel } from "@/components/library/upload-panel";
import { FileTable } from "@/components/library/file-table";

/**
 * Uploaded project documents. With `projectId` fixed (project page) it shows that project's
 * files; otherwise a project filter is offered and uploads need a project to be chosen.
 */
export function DocumentLibrary({ projectId: fixedProjectId, highlightId }: { projectId?: string; highlightId?: string }) {
  const { canWrite } = useAuth();
  const [projectFilter, setProjectFilter] = useState("");
  const [search, setSearch] = useState("");
  const [ingestion, setIngestion] = useState("");
  const [page, setPage] = useState(1);
  const debounced = useDebouncedValue(search.trim(), 300);
  const projectId = fixedProjectId ?? (projectFilter || undefined);
  const files = useFiles({ projectId, search: debounced || undefined, ingestion: ingestion || undefined, page });

  return (
    <div className="space-y-4">
      {canWrite &&
        (projectId ? (
          <UploadPanel projectId={projectId} />
        ) : (
          <p className="rounded-md border border-dashed border-border px-4 py-3 text-xs text-foreground-muted">Choose a project below to upload documents into it.</p>
        ))}

      <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-foreground-subtle" />
          <Input value={search} onChange={(e) => (setSearch(e.target.value), setPage(1))} placeholder="Search by file name…" className="pl-8" aria-label="Search files" />
        </div>
        {!fixedProjectId && <ProjectSelect value={projectFilter} onChange={(v) => (setProjectFilter(v), setPage(1))} allLabel="All projects" aria-label="Filter by project" />}
        <Select value={ingestion} onChange={(e) => (setIngestion(e.target.value), setPage(1))} aria-label="Filter by processing status">
          <option value="">Any status</option>
          <option value="completed">Indexed</option>
          <option value="processing">Processing</option>
          <option value="queued">Queued</option>
          <option value="failed">Failed</option>
          <option value="no_text">No readable text</option>
          <option value="duplicate">Duplicate</option>
        </Select>
      </div>

      {files.isError ? (
        <Alert tone="danger" title="Could not load documents">
          {errorMessage(files.error)}
        </Alert>
      ) : files.isLoading ? (
        <Skeleton className="h-48" />
      ) : !files.data?.data.length ? (
        <EmptyState icon={FileText} title="No documents" description="Upload design docs, API specs, spreadsheets or previous reports. WorkVault extracts their content for Ask AI." />
      ) : (
        <>
          <FileTable files={files.data.data} highlightId={highlightId} showProject={!projectId} />
          <Pager pagination={files.data.pagination} onPage={setPage} />
        </>
      )}
    </div>
  );
}
