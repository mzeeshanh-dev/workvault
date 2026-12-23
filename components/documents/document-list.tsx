"use client";

import React, { useState } from "react";
import Link from "next/link";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, BookOpen, Clock, Search } from "lucide-react";
import { apiPage, api, errorMessage, qs } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type { DocumentSummary } from "@/lib/api/types";
import { DOCUMENT_STATUS_TONE, DOCUMENT_TYPE_OPTIONS, documentTypeLabel } from "@/lib/documents/document-types";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useAuth } from "@/providers/auth-provider";
import { formatDate } from "@/lib/utils";
import { Badge, EmptyState, Skeleton, Alert } from "@/components/ui/feedback";
import { Input, Select } from "@/components/ui/form";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Card, Pager } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";

/** Searchable, filterable, paginated list of documents (workspace-wide or for one project). */
export function DocumentList({ projectId, category, emptyAction }: { projectId?: string; category?: "documentation" | "stakeholders"; emptyAction?: React.ReactNode }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { canWrite } = useAuth();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("active");
  const [type, setType] = useState("");
  const [page, setPage] = useState(1);
  const [pendingArchive, setPendingArchive] = useState<DocumentSummary | null>(null);
  const debouncedSearch = useDebouncedValue(search.trim(), 300);

  const params = { projectId, category, status, type, search: debouncedSearch, page, limit: 12 };
  const { data, isLoading, isError, error, isFetching } = useQuery({
    queryKey: queryKeys.documents.list(params),
    queryFn: () =>
      apiPage<DocumentSummary>(
        projectId
          ? `/api/v1/projects/${projectId}/documents${qs({ category, status, type, search: debouncedSearch, page, limit: 12 })}`
          : `/api/v1/documents${qs({ category, status, type, search: debouncedSearch, page, limit: 12 })}`
      ),
    placeholderData: keepPreviousData,
  });

  const statusMutation = useMutation({
    mutationFn: async ({ doc, archive }: { doc: DocumentSummary; archive: boolean }) =>
      archive
        ? api(`/api/v1/documents/${doc._id}`, { method: "DELETE" })
        : api(`/api/v1/documents/${doc._id}`, { method: "PATCH", body: { expectedRevision: doc.revision, status: "draft" } }),
    onSuccess: (_d, { archive, doc }) => {
      toast.success(archive ? "Document archived" : "Document restored", doc.title);
      setPendingArchive(null);
      queryClient.invalidateQueries({ queryKey: queryKeys.documents.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.projects.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    },
    onError: (err) => toast.error("Action failed", errorMessage(err)),
  });

  const documents = data?.data ?? [];
  const filtered = !!debouncedSearch || status !== "active" || !!type;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-foreground-subtle" />
          <Input
            aria-label="Search documents"
            placeholder="Search title or content…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="pl-8"
          />
        </div>
        <div className="flex gap-2">
          <Select aria-label="Filter by status" value={status} onChange={(e) => (setStatus(e.target.value), setPage(1))} className="sm:w-40">
            <option value="active">Draft &amp; published</option>
            <option value="draft">Drafts</option>
            <option value="published">Published</option>
            <option value="archived">Archived</option>
            <option value="all">All statuses</option>
          </Select>
          <Select aria-label="Filter by type" value={type} onChange={(e) => (setType(e.target.value), setPage(1))} className="sm:w-44">
            <option value="">All types</option>
            {DOCUMENT_TYPE_OPTIONS.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {isError ? (
        <Alert tone="danger" title="Could not load documents">
          {errorMessage(error)}
        </Alert>
      ) : isLoading ? (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-36" />
          ))}
        </div>
      ) : documents.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title={filtered ? "No matching documents" : "No documents yet"}
          description={filtered ? "Try a different search or filter." : "Create a document to start writing project documentation."}
          action={filtered ? undefined : emptyAction}
        />
      ) : (
        <div className={`grid gap-3 md:grid-cols-2 lg:grid-cols-3 ${isFetching ? "opacity-70" : ""}`}>
          {documents.map((doc) => (
            <Card key={doc._id} className="group flex flex-col p-4 transition hover:border-border-light">
              <div className="mb-2 flex items-center justify-between gap-2">
                <Badge tone="primary" className="font-mono uppercase tracking-wide">
                  {documentTypeLabel(doc.type)}
                </Badge>
                <Badge tone={DOCUMENT_STATUS_TONE[doc.status]} className="capitalize">
                  {doc.status}
                </Badge>
              </div>
              <Link href={`/documents/${doc._id}`} className="rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">
                <h3 className="line-clamp-1 text-sm font-semibold text-foreground group-hover:text-primary">{doc.title}</h3>
                <p className="mt-1 line-clamp-2 min-h-[2.5rem] text-xs leading-relaxed text-foreground-muted">{doc.plainText || "No content yet."}</p>
              </Link>
              <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/70 pt-3 text-[11px] text-foreground-subtle">
                <span className="flex min-w-0 items-center gap-1.5">
                  <Clock className="h-3 w-3 shrink-0" />
                  <span className="truncate">
                    {formatDate(doc.updatedAt)}
                    {!projectId && doc.projectId?.name ? ` · ${doc.projectId.name}` : ""}
                  </span>
                </span>
                {canWrite &&
                  (doc.status === "archived" ? (
                    <Button variant="ghost" size="icon" aria-label={`Restore ${doc.title}`} title="Restore" onClick={() => statusMutation.mutate({ doc, archive: false })}>
                      <ArchiveRestore className="h-3.5 w-3.5" />
                    </Button>
                  ) : (
                    <Button variant="ghost" size="icon" aria-label={`Archive ${doc.title}`} title="Archive" onClick={() => setPendingArchive(doc)}>
                      <Archive className="h-3.5 w-3.5" />
                    </Button>
                  ))}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Pager pagination={data?.pagination} onPage={setPage} />

      <ConfirmDialog
        open={!!pendingArchive}
        onClose={() => setPendingArchive(null)}
        onConfirm={() => pendingArchive && statusMutation.mutate({ doc: pendingArchive, archive: true })}
        loading={statusMutation.isPending}
        title="Archive document?"
        description={
          <>
            <span className="text-foreground">{pendingArchive?.title}</span> will be hidden from lists. You can restore it from the
            Archived filter at any time; content and history are kept.
          </>
        }
        confirmLabel="Archive"
      />
    </div>
  );
}
