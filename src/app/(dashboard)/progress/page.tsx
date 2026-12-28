"use client";

import React, { useState } from "react";
import { Search } from "lucide-react";
import { useAuth } from "@/providers/auth-provider";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { Input } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/layout";
import { ProjectSelect } from "@/components/ui/project-select";
import { EntryComposer } from "@/components/progress/entry-composer";
import { EntryTimeline } from "@/components/progress/entry-timeline";
import { DatePicker } from "@/components/ui/date-picker";

/** Daily Progress: quick capture on top, searchable timeline below. */
export default function ProgressPage() {
  const { canWrite } = useAuth();
  const [projectId, setProjectId] = useState("");
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const q = useDebouncedValue(search.trim(), 300);

  const filters = { projectId: projectId || undefined, q: q || undefined, from: from || undefined, to: to || undefined, page };
  const resetPage = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Daily Progress" description="Write what you worked on. WorkVault keeps your words, structures them with AI, and makes them searchable." />

      {canWrite && <EntryComposer defaultProjectId={projectId || undefined} />}

      <section className="space-y-4">
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto_auto]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-foreground-subtle" />
            <Input value={search} onChange={(e) => resetPage(setSearch)(e.target.value)} placeholder="Search your progress…" className="pl-8" aria-label="Search progress" />
          </div>
          <ProjectSelect value={projectId} onChange={resetPage(setProjectId)} allLabel="All projects" aria-label="Filter by project" />
          <DatePicker value={from} onChange={resetPage(setFrom)} max={to || undefined} placeholder="From" clearable aria-label="From date" className="sm:w-48" />
          <DatePicker value={to} onChange={resetPage(setTo)} min={from || undefined} placeholder="To" clearable aria-label="To date" className="sm:w-48" />
        </div>
        <EntryTimeline filters={filters} onPage={setPage} showProject={!projectId} />
      </section>
    </div>
  );
}
