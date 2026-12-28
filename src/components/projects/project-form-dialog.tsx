"use client";

import React, { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, errorMessage } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type { ProjectModule, ProjectStatus, ProjectSummary } from "@/lib/api/types";
import { DEFAULT_REPORT_COLUMNS, ReportColumnKey, normaliseReportColumns } from "@/lib/reports/report-columns";
import { PROJECT_STATUS_OPTIONS } from "@/lib/documents/document-types";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Alert } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { ModulesEditor, ReportColumnsPicker } from "@/components/projects/project-structure-fields";

/** Create (no `project`) or edit (with `project`) a project. */
export function ProjectFormDialog({
  open,
  onClose,
  project,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  project?: ProjectSummary;
  onSaved?: (project: ProjectSummary) => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<ProjectStatus>("active");
  const [technologies, setTechnologies] = useState("");
  const [repositoryUrl, setRepositoryUrl] = useState("");
  const [deploymentUrl, setDeploymentUrl] = useState("");
  const [modules, setModules] = useState<ProjectModule[]>([]);
  const [reportColumns, setReportColumns] = useState<ReportColumnKey[]>(DEFAULT_REPORT_COLUMNS);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(project?.name ?? "");
    setDescription(project?.description ?? "");
    setStatus(project?.status ?? "active");
    setTechnologies(project?.technologies?.join(", ") ?? "");
    setRepositoryUrl(project?.repositoryUrl ?? "");
    setDeploymentUrl(project?.deploymentUrl ?? "");
    setModules(project?.modules?.map((m) => ({ name: m.name, description: m.description })) ?? []);
    setReportColumns(normaliseReportColumns(project?.reportColumns));
    setError(null);
  }, [open, project]);

  const mutation = useMutation({
    mutationFn: () => {
      const body = {
        name: name.trim(),
        description: description.trim(),
        status,
        technologies: technologies
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
        repositoryUrl: repositoryUrl.trim(),
        deploymentUrl: deploymentUrl.trim(),
        modules: modules.map((m) => ({ name: m.name, ...(m.description ? { description: m.description } : {}) })),
        reportColumns: reportColumns.filter((c) => c !== "project"),
      };
      return project
        ? api<ProjectSummary>(`/api/v1/projects/${project._id}`, { method: "PATCH", body })
        : api<ProjectSummary>("/api/v1/projects", { method: "POST", body });
    },
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.projects.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      toast.success(project ? "Project updated" : "Project created", saved.name);
      onSaved?.(saved);
      onClose();
    },
    onError: (err) => setError(errorMessage(err)),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Project name is required");
      return;
    }
    mutation.mutate();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={project ? "Edit project" : "New project"}
      size="lg"
      footer={
        <>
          <Button onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="project-form" loading={mutation.isPending}>
            {project ? "Save changes" : "Create project"}
          </Button>
        </>
      }
    >
      <form id="project-form" onSubmit={submit} className="space-y-4">
        {error && <Alert tone="danger">{error}</Alert>}
        <Field label="Name" htmlFor="project-name" required>
          <Input id="project-name" data-autofocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="e.g. Crop Monitoring Platform" />
        </Field>
        <Field label="Description" htmlFor="project-description">
          <Textarea id="project-description" rows={3} maxLength={5000} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Goals, scope and context" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Status" htmlFor="project-status">
            <Select id="project-status" value={status} onChange={(e) => setStatus(e.target.value as ProjectStatus)}>
              {PROJECT_STATUS_OPTIONS.filter((s) => project || s.value !== "archived").map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Technologies" htmlFor="project-tech" hint="Comma separated">
            <Input id="project-tech" value={technologies} onChange={(e) => setTechnologies(e.target.value)} placeholder="Next.js, MongoDB" />
          </Field>
        </div>
        <Field label="Modules" htmlFor="project-modules" hint="Parts of the project you record progress against. You'll pick one when adding progress.">
          <ModulesEditor modules={modules} onChange={setModules} />
        </Field>
        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-foreground-muted">Progress report columns</span>
          <ReportColumnsPicker value={reportColumns} onChange={setReportColumns} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Repository URL" htmlFor="project-repo" hint="Optional">
            <Input id="project-repo" type="url" value={repositoryUrl} onChange={(e) => setRepositoryUrl(e.target.value)} placeholder="https://github.com/…" />
          </Field>
          <Field label="Deployment URL" htmlFor="project-deploy" hint="Optional">
            <Input id="project-deploy" type="url" value={deploymentUrl} onChange={(e) => setDeploymentUrl(e.target.value)} placeholder="https://…" />
          </Field>
        </div>
      </form>
    </Dialog>
  );
}
