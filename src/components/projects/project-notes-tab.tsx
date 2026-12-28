"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { NoteList } from "@/components/notes/note-list";

type Category = "documentation" | "stakeholders";

/** The project's rich-text notes, split into documentation and stakeholder registers. */
export function ProjectNotesTab({ projectId, canWrite }: { projectId: string; canWrite: boolean }) {
  const [category, setCategory] = useState<Category>("documentation");
  const newLink = (label: string) =>
    canWrite && (
      <Link href={`/projects/${projectId}/notes/new?category=${category}`} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-white hover:bg-primary-hover">
        <Plus className="h-3.5 w-3.5" /> {label}
      </Link>
    );
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex rounded-md border border-border p-0.5 text-xs">
          {(["documentation", "stakeholders"] as const).map((c) => (
            <button key={c} onClick={() => setCategory(c)} className={cn("rounded px-2.5 py-1 capitalize", category === c ? "bg-surface-elevated text-foreground" : "text-foreground-muted")}>
              {c}
            </button>
          ))}
        </div>
        {newLink(category === "stakeholders" ? "New stakeholder register" : "New note")}
      </div>
      <NoteList key={category} projectId={projectId} category={category} emptyAction={newLink(category === "stakeholders" ? "Create stakeholder register" : "Create note")} />
    </div>
  );
}
