"use client";

import React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, BookOpen, Cpu, FolderGit2, HardDrive, Plus, Clock } from "lucide-react";
import { useAuth } from "@/providers/auth-provider";
import { api, errorMessage } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type { DashboardStats } from "@/lib/api/types";
import { formatBytes, formatDate } from "@/lib/utils";
import { DOCUMENT_STATUS_TONE, PROJECT_STATUS_TONE, documentTypeLabel, projectStatusLabel } from "@/lib/documents/document-types";
import { Card, PageHeader, SectionTitle, StatCard } from "@/components/ui/layout";
import { Alert, Badge, EmptyState, Skeleton } from "@/components/ui/feedback";

const number = new Intl.NumberFormat("en-US");

export default function DashboardPage() {
  const { user, workspace, canWrite } = useAuth();
  const { data, isLoading, isError, error } = useQuery({
    queryKey: queryKeys.dashboard,
    queryFn: () => api<DashboardStats>("/api/v1/dashboard"),
  });

  return (
    <div className="space-y-8">
      <PageHeader
        title={`Welcome back, ${user?.name?.split(" ")[0] ?? ""}`}
        description={
          <>
            Workspace <span className="text-foreground">{workspace?.name}</span>
          </>
        }
        actions={
          canWrite && (
            <Link href="/projects?new=1" className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-white hover:bg-primary-hover">
              <Plus className="h-3.5 w-3.5" /> New project
            </Link>
          )
        }
      />

      {isError && (
        <Alert tone="danger" title="Could not load dashboard">
          {errorMessage(error)}
        </Alert>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {isLoading || !data ? (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[104px]" />)
        ) : (
          <>
            <StatCard label="Active projects" value={data.projects.active} icon={FolderGit2} hint={`${data.projects.total} total · ${data.projects.archived} archived`} />
            <StatCard label="Documents" value={data.documents.total} icon={BookOpen} hint={`${data.documents.published} published · ${data.documents.drafts} draft${data.documents.drafts === 1 ? "" : "s"}`} />
            <StatCard label="Updated this week" value={data.documents.updatedThisWeek} icon={Clock} hint={`${number.format(data.documents.words)} words written`} />
            <StatCard label="Stored files" value={data.storage.files} icon={HardDrive} hint={formatBytes(data.storage.bytes)} />
          </>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="space-y-3 lg:col-span-2">
          <SectionTitle
            icon={BookOpen}
            title="Recently edited"
            action={
              <Link href="/documents" className="flex items-center gap-1 text-xs text-primary hover:underline">
                All documents <ArrowRight className="h-3 w-3" />
              </Link>
            }
          />
          {isLoading ? (
            <Skeleton className="h-64" />
          ) : !data?.recentDocuments.length ? (
            <EmptyState icon={BookOpen} title="No documents yet" description="Create a project, then add your first document." />
          ) : (
            <Card className="divide-y divide-border">
              {data.recentDocuments.map((doc) => (
                <Link key={doc._id} href={`/documents/${doc._id}`} className="group block px-4 py-3 transition hover:bg-surface-elevated/50">
                  <div className="flex items-center justify-between gap-3">
                    <p className="truncate text-sm font-medium text-foreground group-hover:text-primary">{doc.title}</p>
                    <Badge tone={DOCUMENT_STATUS_TONE[doc.status]} className="capitalize">
                      {doc.status}
                    </Badge>
                  </div>
                  <p className="mt-0.5 line-clamp-1 text-xs text-foreground-muted">{doc.plainText || "No content yet."}</p>
                  <p className="mt-1 text-[11px] text-foreground-subtle">
                    {doc.projectId?.name} · {documentTypeLabel(doc.type)} · {formatDate(doc.updatedAt)}
                    {doc.updatedBy?.name ? ` by ${doc.updatedBy.name}` : ""}
                  </p>
                </Link>
              ))}
            </Card>
          )}
        </section>

        <div className="space-y-6">
          <section className="space-y-3">
            <SectionTitle icon={FolderGit2} title="Project activity" />
            {isLoading ? (
              <Skeleton className="h-40" />
            ) : !data?.projectActivity.length ? (
              <Card className="p-4 text-xs text-foreground-muted">No document activity yet.</Card>
            ) : (
              <Card className="divide-y divide-border">
                {data.projectActivity.map((p) => (
                  <Link key={p.id} href={`/projects/${p.id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 transition hover:bg-surface-elevated/50">
                    <span className="min-w-0">
                      <span className="block truncate text-sm text-foreground">{p.name}</span>
                      <span className="text-[11px] text-foreground-subtle">
                        {p.documents} document{p.documents === 1 ? "" : "s"} · {formatDate(p.lastUpdated)}
                      </span>
                    </span>
                    <Badge tone={PROJECT_STATUS_TONE[p.status]}>{projectStatusLabel(p.status)}</Badge>
                  </Link>
                ))}
              </Card>
            )}
          </section>

          <section className="space-y-3">
            <SectionTitle icon={Cpu} title="AI writing (last 24 h)" />
            {data && (
              <Card className="space-y-2 p-4 text-sm">
                {data.ai.activeKeys === 0 ? (
                  <p className="text-xs text-foreground-muted">
                    No Groq key configured.{" "}
                    <Link href="/settings?tab=ai" className="text-primary hover:underline">
                      Add one in Settings
                    </Link>{" "}
                    to use AI writing actions.
                  </p>
                ) : (
                  <>
                    <div className="flex justify-between text-xs">
                      <span className="text-foreground-muted">Requests</span>
                      <span className="tabular-nums text-foreground">{number.format(data.ai.requests24h)}</span>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="text-foreground-muted">Tokens (reported by Groq)</span>
                      <span className="tabular-nums text-foreground">{number.format(data.ai.tokens24h)}</span>
                    </div>
                    <Link href="/settings?tab=usage" className="inline-flex items-center gap-1 pt-1 text-xs text-primary hover:underline">
                      Usage details <ArrowRight className="h-3 w-3" />
                    </Link>
                  </>
                )}
              </Card>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
