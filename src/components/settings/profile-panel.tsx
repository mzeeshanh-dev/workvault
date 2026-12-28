"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Globe } from "lucide-react";
import { api, errorMessage } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import { useAuth } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form";
import { Card, SectionTitle } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";

/** Name and time zone. The time zone decides each entry's work date and report day boundaries. */
export function ProfilePanel() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState(user?.name ?? "");
  const [timezone, setTimezone] = useState(user?.timezone ?? "UTC");
  const zones = useMemo(() => {
    const supported = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
    return Array.from(new Set(["UTC", user?.timezone ?? "UTC", ...supported]));
  }, [user?.timezone]);

  useEffect(() => {
    setName(user?.name ?? "");
    setTimezone(user?.timezone ?? "UTC");
  }, [user?.name, user?.timezone]);

  const save = useMutation({
    mutationFn: () => api("/api/v1/auth/me", { method: "PATCH", body: { name: name.trim(), timezone } }),
    onSuccess: async () => {
      // Dates everywhere (dashboard "today", progress defaults) depend on the zone.
      await queryClient.invalidateQueries({ queryKey: queryKeys.me });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      toast.success("Profile saved");
    },
    onError: (err) => toast.error("Could not save profile", errorMessage(err)),
  });

  const browserZone = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "UTC";

  return (
    <Card className="p-5">
      <SectionTitle icon={Globe} title="Profile & time zone" />
      <form
        className="mt-4 grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field label="Name" htmlFor="profile-name">
          <Input id="profile-name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Time zone" htmlFor="profile-tz" hint={`Used for "today", work dates and report ranges. This browser: ${browserZone}.`}>
          <Select id="profile-tz" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
            {zones.map((z) => (
              <option key={z} value={z}>
                {z}
              </option>
            ))}
          </Select>
        </Field>
        <div className="sm:col-span-2">
          <Button type="submit" variant="primary" loading={save.isPending} disabled={!name.trim()}>
            Save profile
          </Button>
        </div>
      </form>
    </Card>
  );
}
