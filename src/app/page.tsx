"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/providers/auth-provider";
import { homePathFor } from "@/lib/auth/areas";
import { Spinner } from "@/components/ui/feedback";

export default function HomePage() {
  const { user, isLoading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!isLoading) router.replace(user ? homePathFor(user.systemRole) : "/login");
  }, [user, isLoading, router]);

  return (
    <div className="flex h-screen items-center justify-center gap-3 bg-background text-sm text-foreground-muted">
      <Spinner className="text-primary" />
      Loading WorkVault…
    </div>
  );
}
