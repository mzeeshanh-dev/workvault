"use client";

import React, { useState } from "react";
import { createPortal } from "react-dom";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/api/query-keys";
import { useAuth } from "@/providers/auth-provider";
import { Select } from "@/components/ui/form";
import { useProjectOptions } from "@/hooks/use-project-options";
import { ProjectFormDialog } from "@/components/projects/project-form-dialog";

/** Option value that opens the "New project" dialog instead of selecting a project. */
const ADD_NEW = "__add_new_project__";

/**
 * Project dropdown fed from the workspace's projects. With `allLabel`, an empty value means
 * "all projects"; without it, the user must pick one.
 *
 * The last option, "+ Add new project…", opens the project form right here; the new project is
 * selected as soon as it is saved. It is shown to anyone who can write in the workspace (not to
 * viewers) and can be turned off with `allowCreate={false}`.
 */
export function ProjectSelect({
  id,
  value,
  onChange,
  allLabel,
  placeholder = "Choose a project…",
  className,
  disabled,
  allowCreate = true,
  "aria-label": ariaLabel,
}: {
  id?: string;
  value: string;
  onChange: (projectId: string) => void;
  allLabel?: string;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  allowCreate?: boolean;
  "aria-label"?: string;
}) {
  const { data: projects = [], isLoading } = useProjectOptions();
  const { canWrite } = useAuth();
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  const canCreate = allowCreate && canWrite;
  const empty = !isLoading && projects.length === 0;

  const firstOption = allLabel ?? (isLoading ? "Loading projects…" : empty ? (canCreate ? "No projects yet — add one below" : "No projects yet") : placeholder);

  return (
    <>
      <Select
        id={id}
        value={value}
        onChange={(e) => {
          // The "add" entry is an action, not a value: the select keeps showing the current choice.
          if (e.target.value === ADD_NEW) setCreating(true);
          else onChange(e.target.value);
        }}
        className={className}
        disabled={disabled || isLoading}
        aria-label={ariaLabel}
      >
        <option value="">{firstOption}</option>
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
        {canCreate && (
          <>
            {projects.length > 0 && (
              <option disabled value="__separator__">
                ──────────
              </option>
            )}
            <option value={ADD_NEW}>＋ Add new project…</option>
          </>
        )}
      </Select>
      {canCreate &&
        creating &&
        // Rendered at <body> and with submit events stopped: this select often sits inside another
        // form (e.g. "Record daily progress"), which must not be submitted by "Create project".
        createPortal(
          <div onSubmit={(e) => e.stopPropagation()}>
            <ProjectFormDialog
              open
              onClose={() => setCreating(false)}
              onSaved={(saved) => {
                // Select the new project once the list includes it.
                queryClient.invalidateQueries({ queryKey: queryKeys.projects.all }).finally(() => onChange(saved._id));
              }}
            />
          </div>,
          document.body
        )}
    </>
  );
}
