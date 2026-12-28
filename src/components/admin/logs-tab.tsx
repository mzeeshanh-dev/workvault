"use client";

import React, { useState } from "react";
import { AlertOctagon, AlertTriangle, Search } from "lucide-react";
import { errorMessage } from "@/lib/api/client";
import { formatDateTime } from "@/lib/utils";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useAdminLogs } from "@/hooks/use-admin";
import { Segmented } from "@/components/ui/choice";
import { Input } from "@/components/ui/form";
import { Alert, Skeleton } from "@/components/ui/feedback";
import { Card, Pager } from "@/components/ui/layout";

/** Server warnings and errors (secrets redacted, kept 30 days). Click a row for details. */
export function LogsTab() {
  const [level, setLevel] = useState<"" | "warn" | "error">("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const q = useDebouncedValue(search.trim(), 300);
  const logs = useAdminLogs({ level: level || undefined, q: q || undefined, page });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          aria-label="Level"
          value={level || "all"}
          onChange={(v) => {
            setLevel(v === "all" ? "" : (v as "warn" | "error"));
            setPage(1);
          }}
          options={[
            { value: "all", label: "All" },
            { value: "error", label: `Errors${logs.data ? ` · ${logs.data.summary.errors24h} today` : ""}` },
            { value: "warn", label: `Warnings${logs.data ? ` · ${logs.data.summary.warnings24h} today` : ""}` },
          ]}
        />
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-foreground-subtle" />
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search message, path or code…"
            className="pl-8"
            aria-label="Search logs"
          />
        </div>
      </div>
      {logs.isError && <Alert tone="danger">{errorMessage(logs.error)}</Alert>}
      {logs.isLoading ? (
        <Skeleton className="h-64" />
      ) : (
        <Card>
          <ul className="divide-y divide-border font-mono text-xs">
            {logs.data?.data.length === 0 && <li className="px-4 py-8 text-center font-sans text-foreground-subtle">No log entries. 🎉</li>}
            {logs.data?.data.map((l) => (
              <li key={l.id}>
                <button type="button" onClick={() => setOpen(open === l.id ? null : l.id)} className="flex w-full items-start gap-2 px-4 py-2 text-left hover:bg-surface-elevated/60" aria-expanded={open === l.id}>
                  {l.level === "error" ? <AlertOctagon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger" /> : <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />}
                  <span className="shrink-0 text-foreground-subtle">{formatDateTime(l.createdAt)}</span>
                  <span className="min-w-0 flex-1 truncate text-foreground">
                    {l.message}
                    {l.errorMessage && <span className="text-foreground-muted"> — {l.errorMessage}</span>}
                  </span>
                  {l.path && <span className="shrink-0 text-foreground-subtle">{l.path}</span>}
                </button>
                {open === l.id && (
                  <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-1 bg-surface-subtle px-10 py-3">
                    {(
                      [
                        ["Level", l.level],
                        ["Message", l.message],
                        ["Error", [l.errorName, l.errorMessage].filter(Boolean).join(": ") || "—"],
                        ["Code", l.errorCode ?? "—"],
                        ["Path", l.path ?? "—"],
                        ["Request ID", l.requestId ?? "—"],
                      ] as const
                    ).map(([k, v]) => (
                      <React.Fragment key={k}>
                        <dt className="text-foreground-subtle">{k}</dt>
                        <dd className="break-all text-foreground">{v}</dd>
                      </React.Fragment>
                    ))}
                  </dl>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Pager pagination={logs.data?.pagination} onPage={setPage} />
    </div>
  );
}
