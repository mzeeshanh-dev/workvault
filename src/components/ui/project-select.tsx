"use client";

import React from "react";
import { Select } from "@/components/ui/form";
import { useProjectOptions } from "@/hooks/use-project-options";

/**
 * Project dropdown fed from the workspace's projects. With `allLabel`, an empty value means
 * "all projects"; without it, the user must pick one.
 */
export function ProjectSelect({
  id,
  value,
  onChange,
  allLabel,
  placeholder = "Choose a project…",
  className,
  disabled,
  "aria-label": ariaLabel,
}: {
  id?: string;
  value: string;
  onChange: (projectId: string) => void;
  allLabel?: string;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  "aria-label"?: string;
}) {
  const { data: projects = [], isLoading } = useProjectOptions();
  return (
    <Select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={className} disabled={disabled || isLoading} aria-label={ariaLabel}>
      {allLabel ? <option value="">{allLabel}</option> : <option value="">{isLoading ? "Loading projects…" : placeholder}</option>}
      {projects.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </Select>
  );
}
