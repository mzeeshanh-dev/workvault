"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, BookOpen, FileText, LayoutTemplate, Users } from "lucide-react";
import { api, errorMessage, qs } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type { DocumentDetail, ProjectDetail } from "@/lib/api/types";
import type { TemplateDefinition } from "@/lib/documents/templates";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { Alert, Badge, Skeleton } from "@/components/ui/feedback";
import { Card } from "@/components/ui/layout";
import { cn } from "@/lib/utils";

type Category = "documentation" | "stakeholders";

const CATEGORIES: Array<{ id: Category; label: string; description: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "documentation", label: "Project documentation", description: "Overview, architecture, decisions, modules…", icon: BookOpen },
  { id: "stakeholders", label: "Stakeholders", description: "Stakeholder register and communication plan", icon: Users },
];

function NewDocumentView() {
  const projectId = useParams<{ id: string }>()?.id ?? "";
  const router = useRouter();
  const queryClient = useQueryClient();
  const initial = useSearchParams().get("category") === "stakeholders" ? "stakeholders" : "documentation";
  const [category, setCategory] = useState<Category>(initial);
  const [templateId, setTemplateId] = useState<string>("");
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const { data: project } = useQuery({
    queryKey: queryKeys.projects.detail(projectId),
    queryFn: () => api<ProjectDetail>(`/api/v1/projects/${projectId}`),
    enabled: !!projectId,
  });

  const templates = useQuery({
    queryKey: ["templates", category],
    queryFn: () => api<TemplateDefinition[]>(`/api/v1/templates${qs({ category })}`),
  });

  // Preselect the first (built-in) template of the category.
  useEffect(() => {
    if (templates.data) setTemplateId(templates.data[0]?.id ?? "");
  }, [templates.data]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError("Document title is required");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const doc = await api<DocumentDetail>("/api/v1/documents", {
        method: "POST",
        body: { projectId, title: title.trim(), category, templateId: templateId || undefined },
      });
      queryClient.invalidateQueries({ queryKey: queryKeys.documents.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.projects.detail(projectId) });
      router.push(`/documents/${doc._id}`);
    } catch (err) {
      setError(errorMessage(err, "Failed to create document"));
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5 pt-2">
      <Link href={`/projects/${projectId}`} className="inline-flex items-center gap-1.5 text-xs text-foreground-muted hover:text-foreground">
        <ArrowLeft className="h-3.5 w-3.5" /> {project?.name ?? "Project"}
      </Link>

      <Card className="p-6 sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-md border border-border bg-surface-elevated text-primary">
            <FileText className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-lg font-semibold text-foreground">New document</h1>
            <p className="text-xs text-foreground-muted">in {project?.name ?? "this project"}</p>
          </div>
        </div>

        <form onSubmit={handleCreate} className="space-y-6">
          {error && <Alert tone="danger">{error}</Alert>}
          <Field label="Title" htmlFor="doc-title" required hint="Becomes the centered title (Heading 1) at the top of the page.">
            <Input id="doc-title" autoFocus maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Crop Monitoring — System Documentation" />
          </Field>

          <fieldset>
            <legend className="mb-2 text-xs font-medium text-foreground-muted">Category</legend>
            <div className="grid gap-2 sm:grid-cols-2" role="radiogroup">
              {CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="radio"
                  aria-checked={category === c.id}
                  onClick={() => setCategory(c.id)}
                  className={cn(
                    "flex items-start gap-3 rounded-lg border p-3 text-left transition",
                    category === c.id ? "border-primary bg-primary/10" : "border-border hover:border-border-light"
                  )}
                >
                  <c.icon className="mt-0.5 h-4 w-4 text-primary" />
                  <span>
                    <span className="block text-sm font-medium text-foreground">{c.label}</span>
                    <span className="block text-xs text-foreground-muted">{c.description}</span>
                  </span>
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-foreground-subtle">Daily/weekly progress is kept separately under the project&apos;s Progress tab.</p>
          </fieldset>

          <fieldset>
            <legend className="mb-2 flex items-center gap-1.5 text-xs font-medium text-foreground-muted">
              <LayoutTemplate className="h-3.5 w-3.5" /> Template
            </legend>
            {templates.isLoading ? (
              <Skeleton className="h-32" />
            ) : (
              <div className="grid gap-2 sm:grid-cols-2" role="radiogroup">
                {[...(templates.data ?? []), { id: "", name: "Blank page", description: "Only the title. Add sections yourself or let the AI Documenter organize your notes.", sections: [], mode: "suggested" } as unknown as TemplateDefinition].map((t) => (
                  <button
                    key={t.id || "blank"}
                    type="button"
                    role="radio"
                    aria-checked={templateId === t.id}
                    onClick={() => setTemplateId(t.id)}
                    className={cn("rounded-lg border p-3 text-left transition", templateId === t.id ? "border-primary bg-primary/10" : "border-border hover:border-border-light")}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-foreground">{t.name}</span>
                      {t.id && <Badge tone={t.builtin ? "secondary" : "primary"}>{t.builtin ? "Built-in" : "Custom"}</Badge>}
                    </span>
                    <span className="mt-1 line-clamp-2 block text-xs text-foreground-muted">{t.description}</span>
                    {t.sections.length > 0 && <span className="mt-1.5 block text-[11px] text-foreground-subtle">{t.sections.length} sections · {t.mode === "strict" ? "strict" : "suggested"}</span>}
                  </button>
                ))}
              </div>
            )}
            <p className="mt-2 text-xs text-foreground-subtle">
              Manage or upload your own in{" "}
              <Link href="/templates" className="text-primary hover:underline">
                Templates
              </Link>
              .
            </p>
          </fieldset>

          <div className="flex justify-end gap-2">
            <Link href={`/projects/${projectId}`} className="inline-flex h-9 items-center rounded-md border border-border px-4 text-sm text-foreground-muted hover:text-foreground">
              Cancel
            </Link>
            <Button type="submit" variant="primary" size="md" loading={submitting}>
              Create &amp; start writing {!submitting && <ArrowRight className="h-4 w-4" />}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}

export default function NewDocumentPage() {
  return (
    <Suspense>
      <NewDocumentView />
    </Suspense>
  );
}
