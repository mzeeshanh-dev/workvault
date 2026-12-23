"use client";

import React, { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, LayoutTemplate, Pencil, Plus, Trash2, Upload, X } from "lucide-react";
import { api, errorMessage } from "@/lib/api/client";
import { LAYOUT_LABELS, SECTION_LAYOUTS, SectionLayout, TemplateDefinition, TemplateSection } from "@/lib/documents/templates";
import { useAuth } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Alert, Badge, Skeleton } from "@/components/ui/feedback";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Card, PageHeader } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";

type Draft = Omit<TemplateDefinition, "id" | "builtin"> & { id?: string; uploadedFrom?: string };

const EMPTY: Draft = { name: "", description: "", category: "documentation", mode: "suggested", sections: [{ title: "Project Overview", level: 2, layout: "paragraph" }] };

function TemplateEditor({ draft, onClose }: { draft: Draft | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [d, setD] = useState<Draft>(EMPTY);
  React.useEffect(() => {
    if (draft) setD(JSON.parse(JSON.stringify(draft)));
  }, [draft]);

  const save = useMutation({
    mutationFn: () => {
      const body = { name: d.name, description: d.description, category: d.category, mode: d.mode, sections: d.sections.map((s) => ({ ...s, columns: s.layout === "table" ? s.columns : undefined })) };
      return d.id ? api(`/api/v1/templates/${d.id}`, { method: "PATCH", body }) : api("/api/v1/templates", { method: "POST", body });
    },
    onSuccess: () => {
      toast.success("Template saved", d.name);
      queryClient.invalidateQueries({ queryKey: ["templates"] });
      onClose();
    },
    onError: (err) => toast.error("Could not save template", errorMessage(err)),
  });

  const setSection = (i: number, patch: Partial<TemplateSection>) => setD((x) => ({ ...x, sections: x.sections.map((s, j) => (j === i ? { ...s, ...patch } : s)) }));

  return (
    <Dialog
      open={!!draft}
      onClose={onClose}
      size="xl"
      title={d.id ? "Edit template" : d.uploadedFrom ? `Template from ${d.uploadedFrom}` : "New template"}
      description="Sections become headings in new documents. Strict templates must be followed by the AI Documenter; suggested ones are hints."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => save.mutate()} loading={save.isPending} disabled={!d.name.trim() || d.sections.length === 0 || d.sections.some((s) => !s.title.trim())}>
            Save template
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Name" htmlFor="tpl-name" className="sm:col-span-3">
            <Input id="tpl-name" data-autofocus value={d.name} maxLength={100} onChange={(e) => setD({ ...d, name: e.target.value })} />
          </Field>
          <Field label="Category" htmlFor="tpl-category">
            <Select id="tpl-category" value={d.category} onChange={(e) => setD({ ...d, category: e.target.value as Draft["category"] })}>
              <option value="documentation">Project documentation</option>
              <option value="stakeholders">Stakeholders</option>
            </Select>
          </Field>
          <Field label="Mode" htmlFor="tpl-mode">
            <Select id="tpl-mode" value={d.mode} onChange={(e) => setD({ ...d, mode: e.target.value as Draft["mode"] })}>
              <option value="suggested">Suggested (hints)</option>
              <option value="strict">Strict (follow exactly)</option>
            </Select>
          </Field>
          <Field label="Description" htmlFor="tpl-desc" className="sm:col-span-3">
            <Textarea id="tpl-desc" rows={2} value={d.description} maxLength={500} onChange={(e) => setD({ ...d, description: e.target.value })} />
          </Field>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-foreground-muted">Sections</p>
          {d.sections.map((s, i) => (
            <div key={i} className="grid grid-cols-[1fr_auto] gap-2 rounded-md border border-border p-2 sm:grid-cols-[1.4fr_110px_120px_1.2fr_auto]">
              <Input aria-label="Section heading" value={s.title} maxLength={120} onChange={(e) => setSection(i, { title: e.target.value })} placeholder="Heading" />
              <Select aria-label="Heading level" value={s.level} onChange={(e) => setSection(i, { level: Number(e.target.value) as 1 | 2 | 3 })}>
                <option value={1}>H1</option>
                <option value={2}>H2</option>
                <option value={3}>H3</option>
              </Select>
              <Select aria-label="Layout" value={s.layout} onChange={(e) => setSection(i, { layout: e.target.value as SectionLayout })}>
                {SECTION_LAYOUTS.map((l) => (
                  <option key={l} value={l}>
                    {LAYOUT_LABELS[l]}
                  </option>
                ))}
              </Select>
              {s.layout === "table" ? (
                <Input
                  aria-label="Table columns"
                  value={(s.columns ?? []).join(", ")}
                  onChange={(e) => setSection(i, { columns: e.target.value.split(",").map((c) => c.trim()).filter(Boolean).slice(0, 10) })}
                  placeholder="Columns, comma separated"
                />
              ) : (
                <Input aria-label="Guidance" value={s.guidance ?? ""} maxLength={300} onChange={(e) => setSection(i, { guidance: e.target.value })} placeholder="Guidance (optional)" />
              )}
              <Button size="icon" variant="ghost" aria-label="Remove section" onClick={() => setD((x) => ({ ...x, sections: x.sections.filter((_, j) => j !== i) }))}>
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
          <Button onClick={() => setD((x) => ({ ...x, sections: [...x.sections, { title: "", level: 2, layout: "paragraph" }] }))} disabled={d.sections.length >= 40}>
            <Plus className="h-3.5 w-3.5" /> Add section
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

export default function TemplatesPage() {
  const { canWrite } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [deleting, setDeleting] = useState<TemplateDefinition | null>(null);
  const [uploading, setUploading] = useState(false);

  const templates = useQuery({ queryKey: ["templates", "all"], queryFn: () => api<TemplateDefinition[]>("/api/v1/templates") });

  const remove = useMutation({
    mutationFn: (t: TemplateDefinition) => api(`/api/v1/templates/${t.id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Template deleted");
      setDeleting(null);
      queryClient.invalidateQueries({ queryKey: ["templates"] });
    },
    onError: (err) => toast.error("Delete failed", errorMessage(err)),
  });

  /** Upload → headings extracted on the server → reviewed in the editor → saved. */
  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/v1/templates/parse", { method: "POST", body: form, credentials: "same-origin" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message ?? "Upload failed");
      setDraft({ ...EMPTY, name: file.name.replace(/\.[^.]+$/, ""), sections: json.data.sections, uploadedFrom: file.name });
    } catch (err) {
      toast.error("Could not read template", errorMessage(err));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Templates"
        description="Document structures for new documents. Upload a Word/Markdown file to reuse its headings, or build your own."
        actions={
          canWrite && (
            <>
              <Button onClick={() => fileRef.current?.click()} loading={uploading} data-tip=".docx, .md or .txt — headings become sections">
                <Upload className="h-3.5 w-3.5" /> Upload template
              </Button>
              <input ref={fileRef} type="file" hidden accept=".docx,.md,.markdown,.txt" aria-label="Template file" onChange={(e) => upload(e.target.files?.[0])} />
              <Button variant="primary" onClick={() => setDraft({ ...EMPTY })}>
                <Plus className="h-3.5 w-3.5" /> New template
              </Button>
            </>
          )
        }
      />

      {templates.isError ? (
        <Alert tone="danger">{errorMessage(templates.error)}</Alert>
      ) : templates.isLoading ? (
        <Skeleton className="h-64" />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {templates.data?.map((t) => (
            <Card key={t.id} className="flex flex-col gap-3 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <LayoutTemplate className="h-4 w-4 shrink-0 text-primary" /> {t.name}
                  </p>
                  <p className="mt-1 text-xs text-foreground-muted">{t.description}</p>
                </div>
                <div className="flex shrink-0 gap-1">
                  <Badge tone={t.builtin ? "secondary" : "primary"}>{t.builtin ? "Built-in" : "Custom"}</Badge>
                  <Badge>{t.mode}</Badge>
                </div>
              </div>
              <ol className="list-inside list-decimal space-y-0.5 text-xs text-foreground-muted">
                {t.sections.slice(0, 8).map((s, i) => (
                  <li key={i}>
                    {s.title.replace(/^\d+\.\s*/, "")} <span className="text-foreground-subtle">· {LAYOUT_LABELS[s.layout]}</span>
                  </li>
                ))}
                {t.sections.length > 8 && <li className="list-none text-foreground-subtle">+{t.sections.length - 8} more</li>}
              </ol>
              {canWrite && (
                <div className="mt-auto flex justify-end gap-1">
                  <Button size="sm" variant="ghost" onClick={() => setDraft({ ...t, id: undefined, name: `${t.name} (copy)` })}>
                    <Copy className="h-3.5 w-3.5" /> Duplicate
                  </Button>
                  {!t.builtin && (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => setDraft({ ...t })}>
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </Button>
                      <Button size="icon" variant="ghost" aria-label={`Delete ${t.name}`} onClick={() => setDeleting(t)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </>
                  )}
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      <TemplateEditor draft={draft} onClose={() => setDraft(null)} />
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && remove.mutate(deleting)}
        loading={remove.isPending}
        title="Delete template?"
        description="Existing documents keep their content; only the template is removed."
        confirmLabel="Delete"
      />
    </div>
  );
}
