"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, SESSION_EXPIRED_EVENT, api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type { WorkspaceRole } from "@/lib/api/types";
import { isPublicPath } from "@/lib/auth/areas";
import { rememberSession } from "@/lib/auth/session-hint";

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  systemRole: "SUPER_ADMIN" | "USER";
  timezone: string;
  activeWorkspaceId: string;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  role: WorkspaceRole;
  isPersonal?: boolean;
}

interface MeResponse {
  user: UserProfile;
  workspace: WorkspaceSummary | null;
  workspaces: WorkspaceSummary[];
}

interface AuthContextType {
  user: UserProfile | null;
  workspace: WorkspaceSummary | null;
  workspaces: WorkspaceSummary[];
  isLoading: boolean;
  canWrite: boolean;
  isWorkspaceAdmin: boolean;
  switchWorkspace: (workspaceId: string) => Promise<void>;
  logout: () => Promise<void>;
  /** Call after login/register: drops any cached data, then loads the new identity. */
  onAuthenticated: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: queryKeys.me,
    queryFn: async () => {
      // On public pages, a visitor with no session cookie is simply signed out: skip /me and its 401.
      if (isPublicPath(window.location.pathname)) {
        const hint = await fetch("/api/v1/auth/session", { credentials: "same-origin", cache: "no-store" })
          .then((r) => (r.ok ? (r.json() as Promise<{ data?: { present?: boolean } }>) : null))
          .catch(() => null);
        if (hint?.data?.present === false) return null;
      }
      try {
        return await api<MeResponse>("/api/v1/auth/me");
      } catch (err) {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) return null;
        throw err;
      }
    },
    staleTime: 60_000,
    retry: false,
  });

  // Keep the display hint in step with the real answer (`undefined` means "not known yet").
  useEffect(() => {
    if (data === undefined) return;
    rememberSession(data ? (data.user.systemRole === "SUPER_ADMIN" ? "admin" : "user") : null);
  }, [data]);

  // Session ended (refresh failed): forget everything cached and go to login.
  useEffect(() => {
    const onExpired = () => {
      queryClient.clear();
      queryClient.setQueryData(queryKeys.me, null);
      // Public pages (the landing page, login, register) stay put; only app pages go to login.
      if (!isPublicPath(pathname)) {
        router.replace(`/login?next=${encodeURIComponent(pathname || "/dashboard")}`);
      }
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, [queryClient, router, pathname]);

  const onAuthenticated = useCallback(async () => {
    queryClient.clear();
    await queryClient.fetchQuery({ queryKey: queryKeys.me, queryFn: () => api<MeResponse>("/api/v1/auth/me") });
  }, [queryClient]);

  const switchWorkspace = useCallback(
    async (workspaceId: string) => {
      await api("/api/v1/workspaces/switch", { method: "POST", body: { workspaceId } });
      // Workspace-scoped data must not leak between workspaces.
      queryClient.clear();
      await queryClient.fetchQuery({ queryKey: queryKeys.me, queryFn: () => api<MeResponse>("/api/v1/auth/me") });
      router.push("/dashboard");
    },
    [queryClient, router]
  );

  const logout = useCallback(async () => {
    try {
      await fetch("/api/v1/auth/logout", { method: "POST", credentials: "same-origin" });
    } finally {
      queryClient.clear();
      queryClient.setQueryData(queryKeys.me, null);
      router.replace("/login");
    }
  }, [queryClient, router]);

  const value = useMemo<AuthContextType>(() => {
    const role = data?.workspace?.role;
    return {
      user: data?.user ?? null,
      workspace: data?.workspace ?? null,
      workspaces: data?.workspaces ?? [],
      isLoading,
      canWrite: !!role && role !== "VIEWER",
      isWorkspaceAdmin: role === "WORKSPACE_OWNER" || role === "WORKSPACE_ADMIN",
      switchWorkspace,
      logout,
      onAuthenticated,
    };
  }, [data, isLoading, switchWorkspace, logout, onAuthenticated]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
