"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpen,
  Check,
  ChevronsUpDown,
  FolderGit2,
  LayoutDashboard,
  LogOut,
  Menu,
  Archive,
  LayoutTemplate,
  Bot,
  Settings,
  Shield,
  Terminal,
  X,
} from "lucide-react";
import { useAuth } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api/client";
import { cn } from "@/lib/utils";

const NAV = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "Ask AI", href: "/assistant", icon: Bot },
  { label: "Projects", href: "/projects", icon: FolderGit2 },
  { label: "Documents", href: "/documents", icon: BookOpen },
  { label: "Templates", href: "/templates", icon: LayoutTemplate },
  { label: "Vault", href: "/vault", icon: Archive },
  { label: "Settings", href: "/settings", icon: Settings },
];

function WorkspaceSwitcher() {
  const { workspace, workspaces, switchWorkspace } = useAuth();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 rounded-md border border-border bg-surface-elevated px-2.5 py-2 text-left text-xs text-foreground transition hover:border-border-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
      >
        <span className="min-w-0">
          <span className="block text-[10px] uppercase tracking-wide text-foreground-subtle">Workspace</span>
          <span className="block truncate font-medium">{workspace?.name ?? "Select workspace"}</span>
        </span>
        <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-foreground-subtle" />
      </button>
      {open && (
        <ul role="listbox" className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-auto rounded-md border border-border bg-surface-elevated p-1 shadow-2xl">
          {workspaces.map((ws) => (
            <li key={ws.id}>
              <button
                role="option"
                aria-selected={workspace?.id === ws.id}
                onClick={async () => {
                  setOpen(false);
                  if (ws.id === workspace?.id) return;
                  try {
                    await switchWorkspace(ws.id);
                  } catch (err) {
                    toast.error("Could not switch workspace", errorMessage(err));
                  }
                }}
                className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs text-foreground hover:bg-surface"
              >
                <span className="truncate">{ws.name}</span>
                {workspace?.id === ws.id && <Check className="h-3 w-3 text-primary" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname() ?? "";
  const { user, logout } = useAuth();
  const items = user?.systemRole === "SUPER_ADMIN" ? [...NAV, { label: "Admin", href: "/admin", icon: Shield }] : NAV;

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-3 border-b border-border p-4">
        <Link href="/dashboard" onClick={onNavigate} className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded border border-border bg-surface-elevated text-primary">
            <Terminal className="h-4 w-4" />
          </span>
          <span className="text-sm font-semibold tracking-tight text-foreground">WorkVault</span>
        </Link>
        <WorkspaceSwitcher />
      </div>

      <nav className="flex-1 space-y-0.5 overflow-y-auto p-3" aria-label="Main">
        {items.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(item.href));
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-2.5 rounded-md border px-3 py-2 text-sm transition",
                active
                  ? "border-border bg-surface-elevated text-foreground"
                  : "border-transparent text-foreground-muted hover:bg-surface-elevated/60 hover:text-foreground"
              )}
            >
              <Icon className={cn("h-4 w-4", active ? "text-primary" : "text-foreground-subtle")} />
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-border p-3">
        <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-surface-elevated p-2">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 truncate text-xs font-medium text-foreground">
              {user?.name}
              {user?.systemRole === "SUPER_ADMIN" && <Shield className="h-3 w-3 shrink-0 text-primary" aria-label="Super Admin" />}
            </p>
            <p className="truncate text-[11px] text-foreground-subtle">{user?.email}</p>
          </div>
          <button onClick={logout} aria-label="Log out" title="Log out" className="rounded p-1.5 text-foreground-muted transition hover:bg-surface hover:text-danger">
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

/** Fixed sidebar on large screens; top bar with a slide-in drawer on small screens. */
export function Sidebar() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  useEffect(() => setOpen(false), [pathname]);

  return (
    <>
      <aside className="hidden w-60 shrink-0 border-r border-border bg-surface lg:block print:hidden">
        <SidebarContent />
      </aside>

      <header className="fixed inset-x-0 top-0 z-40 flex h-12 items-center justify-between border-b border-border bg-surface px-3 lg:hidden print:hidden">
        <button onClick={() => setOpen(true)} aria-label="Open navigation" className="rounded p-2 text-foreground-muted hover:text-foreground">
          <Menu className="h-5 w-5" />
        </button>
        <span className="flex items-center gap-2 text-sm font-semibold">
          <Terminal className="h-4 w-4 text-primary" /> WorkVault
        </span>
        <span className="w-9" />
      </header>

      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="absolute inset-0 bg-black/60" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw] border-r border-border bg-surface shadow-2xl">
            <button onClick={() => setOpen(false)} aria-label="Close navigation" className="absolute right-2 top-3 rounded p-1.5 text-foreground-muted hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
            <SidebarContent onNavigate={() => setOpen(false)} />
          </div>
        </div>
      )}
    </>
  );
}
