"use client";

import React, { useState } from "react";
import { bestAvailableModel, isWeakModel, sortModelsForDisplay } from "@/modules/groq/model-catalog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Plug, RefreshCw, Trash2 } from "lucide-react";
import { api, errorMessage } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type { ConnectionStatus, ConnectionTestResult, CredentialState, GroqCredentialView } from "@/lib/api/types";
import { formatDateTime } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form";
import { Alert, Badge, EmptyState, Skeleton } from "@/components/ui/feedback";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Card, SectionTitle } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";

export const STATE_META: Record<CredentialState, { label: string; tone: "success" | "warning" | "danger" | "neutral" }> = {
  ACTIVE: { label: "Active", tone: "success" },
  NEAR_LIMIT: { label: "Near limit (paused)", tone: "warning" },
  COOLDOWN: { label: "Cooling down", tone: "warning" },
  INVALID: { label: "Invalid key", tone: "danger" },
  DISABLED: { label: "Disabled", tone: "neutral" },
};

const CONNECTION_LABEL: Record<ConnectionStatus, string> = {
  UNTESTED: "Not tested",
  CONNECTED: "Connected",
  INVALID_API_KEY: "Invalid API key",
  MODEL_UNAVAILABLE: "Model unavailable",
  RATE_LIMITED: "Rate limited",
  NETWORK_ERROR: "Network error",
  CONFIGURATION_MISSING: "Configuration missing",
  PROVIDER_ERROR: "Provider error",
  FORBIDDEN: "Access denied (403)",
};

function CredentialCard({ cred }: { cred: GroqCredentialView }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.groq.all });
    queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
  };

  const test = useMutation({
    mutationFn: () => api<ConnectionTestResult>(`/api/v1/groq/credentials/${cred.id}/test`, { method: "POST" }),
    onSuccess: (r) => {
      (r.status === "CONNECTED" ? toast.success : toast.error)(`${cred.label}: ${CONNECTION_LABEL[r.status]}`, r.latencyMs ? `${r.message} (${r.latencyMs} ms)` : r.message);
      invalidate();
    },
    onError: (err) => toast.error("Connection test failed", errorMessage(err)),
  });

  const update = useMutation({
    mutationFn: (body: Record<string, unknown>) => api(`/api/v1/groq/credentials/${cred.id}`, { method: "PATCH", body }),
    onSuccess: invalidate,
    onError: (err) => toast.error("Update failed", errorMessage(err)),
  });

  const models = useMutation({
    mutationFn: () => api<{ models: string[] }>(`/api/v1/groq/credentials/${cred.id}/models`, { method: "POST" }),
    onSuccess: (r) => {
      toast.success("Model list refreshed", `${r.models.length} chat models available to this key`);
      invalidate();
    },
    onError: (err) => toast.error("Could not load models", errorMessage(err)),
  });

  const remove = useMutation({
    mutationFn: () => api(`/api/v1/groq/credentials/${cred.id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Key deleted", cred.label);
      setConfirmDelete(false);
      invalidate();
    },
    onError: (err) => toast.error("Delete failed", errorMessage(err)),
  });

  const state = STATE_META[cred.state];
  const sorted = sortModelsForDisplay(cred.availableModels);
  const modelOptions = cred.availableModels.includes(cred.preferredModel) ? sorted : [cred.preferredModel, ...sorted];
  const recommended = bestAvailableModel(cred.availableModels);

  return (
    <Card className="p-4" data-testid="groq-credential">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-foreground">{cred.label}</span>
            <Badge tone={state.tone}>{state.label}</Badge>
            <Badge tone={cred.connectionStatus === "CONNECTED" ? "success" : cred.connectionStatus === "UNTESTED" ? "neutral" : "danger"}>
              {CONNECTION_LABEL[cred.connectionStatus]}
            </Badge>
          </div>
          <p className="font-mono text-xs text-foreground-muted">{cred.maskedKey}</p>
          <p className="text-xs text-foreground-subtle">
            Quota group: <span className="text-foreground-muted">{cred.quotaGroupName ?? cred.organizationName}</span>
            {cred.lastTestedAt && ` · tested ${formatDateTime(cred.lastTestedAt)}`}
            {cred.lastUsedAt && ` · last used ${formatDateTime(cred.lastUsedAt)}`}
          </p>
          {cred.connectionMessage && cred.connectionStatus !== "CONNECTED" && <p className="text-xs text-danger">{cred.connectionMessage}</p>}
          {cred.resumeAt && (
            <p className="text-xs text-warning">
              Skipped by rotation until {formatDateTime(cred.resumeAt)}
              {cred.cooldownReason ? ` — ${cred.cooldownReason}` : ""}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground-muted">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[#D97745]"
              checked={cred.isActive}
              onChange={(e) => update.mutate({ isActive: e.target.checked })}
              aria-label={`${cred.isActive ? "Disable" : "Enable"} ${cred.label}`}
            />
            Enabled
          </label>
          <Button onClick={() => test.mutate()} loading={test.isPending}>
            <Plug className="h-3.5 w-3.5" /> Test connection
          </Button>
          <Button variant="ghost" size="icon" aria-label={`Delete ${cred.label}`} onClick={() => setConfirmDelete(true)}>
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <div className="mt-3 flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:items-center">
        <label htmlFor={`model-${cred.id}`} className="text-xs text-foreground-muted sm:w-28">
          Model
        </label>
        <Select
          id={`model-${cred.id}`}
          value={cred.preferredModel}
          onChange={(e) => update.mutate({ preferredModel: e.target.value })}
          className="h-8 text-xs sm:max-w-xs"
          disabled={cred.availableModels.length === 0}
        >
          {modelOptions.map((m) => (
            <option key={m} value={m}>
              {m}
              {m === recommended ? " (recommended)" : isWeakModel(m) ? " (basic: AI structuring and tools use a stronger model)" : ""}
              {!cred.availableModels.includes(m) ? " (not available)" : ""}
            </option>
          ))}
        </Select>
        <Button size="sm" variant="ghost" onClick={() => models.mutate()} loading={models.isPending}>
          <RefreshCw className="h-3.5 w-3.5" /> Refresh models
        </Button>
        {cred.modelsFetchedAt && <span className="text-[11px] text-foreground-subtle">Fetched from Groq {formatDateTime(cred.modelsFetchedAt)}</span>}
      </div>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => remove.mutate()}
        loading={remove.isPending}
        title="Delete API key?"
        description={
          <>
            The encrypted key <span className="font-mono text-foreground">{cred.maskedKey}</span> will be permanently removed from WorkVault. It is not revoked at Groq.
          </>
        }
        confirmLabel="Delete key"
      />
    </Card>
  );
}

export function GroqCredentialsPanel() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({ label: "", organizationName: "", apiKey: "" });
  const [error, setError] = useState<string | null>(null);

  const credentials = useQuery({ queryKey: queryKeys.groq.credentials, queryFn: () => api<GroqCredentialView[]>("/api/v1/groq/credentials") });

  const add = useMutation({
    mutationFn: () => api<{ credential: GroqCredentialView; test: ConnectionTestResult }>("/api/v1/groq/credentials", { method: "POST", body: form }),
    onSuccess: ({ credential, test }) => {
      setForm({ label: "", organizationName: "", apiKey: "" });
      setError(null);
      (test.status === "CONNECTED" ? toast.success : toast.info)(`Key saved: ${credential.label}`, `${CONNECTION_LABEL[test.status]} — ${test.message}`);
      queryClient.invalidateQueries({ queryKey: queryKeys.groq.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    },
    onError: (err) => setError(errorMessage(err)),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^gsk_[A-Za-z0-9]{20,}$/.test(form.apiKey.trim())) {
      setError("Enter a Groq API key (starts with gsk_).");
      return;
    }
    add.mutate();
  };

  return (
    <div className="space-y-6">
      <Card className="p-5">
        <SectionTitle icon={KeyRound} title="Add a Groq API key" />
        <p className="mt-1 text-xs leading-relaxed text-foreground-muted">
          Keys are personal, encrypted with AES-256-GCM on the server and never shown again — only a masked form is displayed. Keys from the
          same Groq organization share one quota, so give them the same organization name; WorkVault then pauses them together.
        </p>
        <p className="mt-1 text-xs leading-relaxed text-foreground-muted">
          With several keys, WorkVault uses them <strong className="text-foreground">in turn (round-robin)</strong>: request 1 → key 1, request 2 → key 2, and so on. A key that is rate limited, near
          its quota, rejected or failing is skipped automatically and comes back after its cooldown.
        </p>
        <form onSubmit={submit} className="mt-4 grid gap-4 sm:grid-cols-2" autoComplete="off">
          {error && (
            <Alert tone="danger" className="sm:col-span-2">
              {error}
            </Alert>
          )}
          <Field label="Label" htmlFor="groq-label">
            <Input id="groq-label" maxLength={80} value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="e.g. Personal key" />
          </Field>
          <Field label="Groq organization (quota group)" htmlFor="groq-org" hint="Leave empty if this key is from its own Groq account. Keys with the same organization share one quota.">
            <Input id="groq-org" maxLength={80} value={form.organizationName} onChange={(e) => setForm({ ...form, organizationName: e.target.value })} placeholder="Optional — defaults to the label" />
          </Field>
          <Field label="API key" htmlFor="groq-key" required className="sm:col-span-2">
            <Input
              id="groq-key"
              type="password"
              autoComplete="new-password"
              spellCheck={false}
              value={form.apiKey}
              onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
              placeholder="gsk_…"
              className="font-mono"
            />
          </Field>
          <div className="flex justify-end sm:col-span-2">
            <Button type="submit" variant="primary" loading={add.isPending} disabled={!form.apiKey}>
              Save &amp; test connection
            </Button>
          </div>
        </form>
      </Card>

      <section className="space-y-3">
        <SectionTitle title="Configured keys" />
        {credentials.isError ? (
          <Alert tone="danger">{errorMessage(credentials.error)}</Alert>
        ) : credentials.isLoading ? (
          <Skeleton className="h-32" />
        ) : !credentials.data?.length ? (
          <EmptyState icon={KeyRound} title="No Groq keys yet" description="Add a key above to enable AI writing actions in the editor." />
        ) : (
          credentials.data.map((c) => <CredentialCard key={c.id} cred={c} />)
        )}
      </section>
    </div>
  );
}
