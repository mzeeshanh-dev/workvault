"use client";

import React, { useState } from "react";
import { Search } from "lucide-react";
import { errorMessage } from "@/lib/api/client";
import { formatDateTime } from "@/lib/utils";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useAdminActivity } from "@/hooks/use-admin";
import { Input, Select } from "@/components/ui/form";
import { Alert, Badge, Skeleton } from "@/components/ui/feedback";
import { Card, Pager } from "@/components/ui/layout";
import { actionLabel, actionTone } from "@/components/admin/admin-shared";

/** Live audit trail (refreshes every 30 s): sign-ins, sign-ups, failed logins, record changes, admin actions. */
export function ActivityTab({ onOpenUser }: { onOpenUser: (id: string) => void }) {
  const [action, setAction] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const q = useDebouncedValue(search.trim(), 300);
  const activity = useAdminActivity({ action: action || undefined, q: q || undefined, page });

  return (
    <div className="space-y-4">
      <div className="grid gap-2 sm:grid-cols-[1fr_240px]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-foreground-subtle" />
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Filter by email or action…"
            className="pl-8"
            aria-label="Filter activity"
          />
        </div>
        <Select
          value={action}
          onChange={(e) => {
            setAction(e.target.value);
            setPage(1);
          }}
          aria-label="Action"
        >
          <option value="">All actions</option>
          {activity.data?.actions.map((a) => (
            <option key={a} value={a}>
              {actionLabel(a)}
            </option>
          ))}
        </Select>
      </div>
      {activity.isError && <Alert tone="danger">{errorMessage(activity.error)}</Alert>}
      {activity.isLoading ? (
        <Skeleton className="h-64" />
      ) : (
        <Card>
          <ul className="divide-y divide-border" data-testid="admin-activity">
            {activity.data?.data.length === 0 && <li className="px-4 py-8 text-center text-xs text-foreground-subtle">No activity matches.</li>}
            {activity.data?.data.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
                <Badge tone={actionTone(e.action)}>{actionLabel(e.action)}</Badge>
                {e.actorId ? (
                  <button type="button" onClick={() => onOpenUser(e.actorId!)} className="truncate hover:text-primary">
                    {e.actorName ?? e.actorEmail ?? "Unknown"}
                    {e.actorEmail && e.actorName && <span className="ml-1 text-xs text-foreground-subtle">{e.actorEmail}</span>}
                  </button>
                ) : (
                  <span className="text-foreground-subtle">System</span>
                )}
                <span className="truncate text-xs text-foreground-muted">
                  {e.targetType.toLowerCase().replace(/_/g, " ")}
                  {Object.keys(e.metadata).length > 0 && ` · ${Object.entries(e.metadata).map(([k, v]) => `${k}: ${v}`).join(" · ")}`}
                </span>
                <span className="ml-auto shrink-0 text-xs text-foreground-subtle">
                  {e.ipAddress && <span className="mr-2">{e.ipAddress}</span>}
                  {formatDateTime(e.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Pager pagination={activity.data?.pagination} onPage={setPage} />
    </div>
  );
}
