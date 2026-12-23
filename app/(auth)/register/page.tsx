"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { useAuth } from "@/providers/auth-provider";
import { api, errorMessage } from "@/lib/api/client";
import { AuthShell } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { Alert } from "@/components/ui/feedback";

export default function RegisterPage() {
  const [form, setForm] = useState({ name: "", email: "", password: "", workspaceName: "" });
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const { onAuthenticated } = useAuth();
  const router = useRouter();

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const passwordTooShort = form.password.length > 0 && form.password.length < 8;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await api("/api/v1/auth/register", {
        method: "POST",
        body: { ...form, workspaceName: form.workspaceName.trim() || undefined, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone },
      });
      await onAuthenticated();
      router.replace("/dashboard");
    } catch (err) {
      setError(errorMessage(err, "Registration failed"));
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title="Create your account"
      subtitle="A personal workspace is created for you automatically."
      footer={
        <>
          Already have an account?{" "}
          <Link href="/login" className="font-medium text-primary hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {error && <Alert tone="danger">{error}</Alert>}
        <Field label="Full name" htmlFor="name" required>
          <Input id="name" autoComplete="name" required maxLength={80} value={form.name} onChange={set("name")} />
        </Field>
        <Field label="Email" htmlFor="email" required>
          <Input id="email" type="email" autoComplete="email" required value={form.email} onChange={set("email")} />
        </Field>
        <Field label="Password" htmlFor="password" required hint="At least 8 characters." error={passwordTooShort ? "At least 8 characters." : null}>
          <Input id="password" type="password" autoComplete="new-password" required value={form.password} onChange={set("password")} />
        </Field>
        <Field label="Workspace name" htmlFor="workspaceName" hint="Optional — defaults to “Your name's Workspace”.">
          <Input id="workspaceName" maxLength={80} value={form.workspaceName} onChange={set("workspaceName")} />
        </Field>
        <Button type="submit" variant="primary" size="md" className="w-full justify-center" loading={submitting} disabled={!form.name || !form.email || !form.password}>
          Create account {!submitting && <ArrowRight className="h-4 w-4" />}
        </Button>
      </form>
    </AuthShell>
  );
}
