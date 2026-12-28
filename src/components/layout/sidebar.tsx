"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  Activity,
  BarChart3,
  Bot,
  Cpu,
  CalendarDays,
  Check,
  ChevronsUpDown,
  FileBarChart,
  FileText,
  FolderGit2,
  LayoutDashboard,
  LayoutTemplate,
  LogOut,
  Menu,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  ScrollText,
  Users,
  Settings,
  Shield,
  X,
} from "lucide-react";
import { useAuth } from "@/providers/auth-provider";
import { usePersistentState } from "@/hooks/use-persistent-state";
import { Logo, LogoMark } from "@/components/brand/logo";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api/client";
import { cn } from "@/lib/utils";

const NAV = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "Daily Progress", href: "/progress", icon: CalendarDays },
  { label: "Ask AI", href: "/assistant", icon: Bot },
  { label: "Projects", href: "/projects", icon: FolderGit2 },
  { label: "Documents", href: "/documents", icon: FileText },
  { label: "Reports", href: "/reports", icon: FileBarChart },
  { label: "Notes", href: "/notes", icon: NotebookPen },
  { label: "Templates", href: "/templates", icon: LayoutTemplate },
  { label: "Settings", href: "/settings", icon: Settings },
];

/** The Super Admin's navigation: the console sections, plus their own account settings. */
const ADMIN_NAV = [
  { label: "Overview", href: "/admin", icon: LayoutDashboard, tab: "overview" },
  { label: "Users", href: "/admin?tab=users", icon: Users, tab: "users" },
  { label: "Activity", href: "/admin?tab=activity", icon: Activity, tab: "activity" },
  { label: "Traffic", href: "/admin?tab=traffic", icon: BarChart3, tab: "traffic" },
  { label: "AI usage", href: "/admin?tab=ai", icon: Cpu, tab: "ai" },
  { label: "Logs", href: "/admin?tab=logs", icon: ScrollText, tab: "logs" },
  { label: "Ops assistant", href: "/admin?tab=assistant", icon: Bot, tab: "assistant" },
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

/**
 * Sidebar body. On desktop the WorkVault logo toggles `collapsed` (icons only, labels as
 * tooltips); in the mobile drawer the logo links to the dashboard.
 */
function SidebarContent({ onNavigate, collapsed = false, onToggle }: { onNavigate?: () => void; collapsed?: boolean; onToggle?: () => void }) {
  const pathname = usePathname() ?? "";
  const tab = useSearchParams()?.get("tab") ?? "overview";
  const { user, logout } = useAuth();
  const isAdmin = user?.systemRole === "SUPER_ADMIN";
  const items: Array<{ label: string; href: string; icon: React.ComponentType<{ className?: string }>; tab?: string }> = isAdmin ? ADMIN_NAV : NAV;
  const isActive = (item: (typeof items)[number]) =>
    item.tab ? pathname === "/admin" && tab === item.tab : pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(item.href));

  return (
    <div className="flex h-full flex-col">
      <div className={cn("space-y-3 border-b border-border", collapsed ? "px-2 py-4" : "p-4")}>
        {onToggle ? (
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={!collapsed}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            data-tip={collapsed ? "Expand sidebar" : undefined}
            data-tip-right={collapsed ? "" : undefined}
            className={cn(
              "group flex w-full items-center gap-2.5 rounded-md p-1 text-left transition hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
              collapsed && "justify-center"
            )}
          >
            <LogoMark />
            {!collapsed && (
              <>
                <span className="flex-1 text-sm font-semibold tracking-tight text-foreground">WorkVault</span>
                <PanelLeftClose className="h-4 w-4 text-foreground-subtle opacity-0 transition group-hover:opacity-100" aria-hidden />
              </>
            )}
          </button>
        ) : (
          <Link href={isAdmin ? "/admin" : "/dashboard"} onClick={onNavigate}>
            <Logo />
          </Link>
        )}
        {!collapsed &&
          (isAdmin ? (
            <div className="flex items-center gap-2 rounded-md border border-primary/40 bg-primary/10 px-2.5 py-2 text-xs text-primary" data-testid="admin-area-badge">
              <Shield className="h-3.5 w-3.5" /> Super Admin console
            </div>
          ) : (
            <WorkspaceSwitcher />
          ))}
      </div>

      <nav className={cn("flex-1 space-y-0.5 p-3", collapsed ? "overflow-visible px-2" : "overflow-y-auto")} aria-label={isAdmin ? "Admin" : "Main"}>
        {items.map((item) => {
          const Icon = item.icon;
          const active = isActive(item);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              aria-label={collapsed ? item.label : undefined}
              data-tip={collapsed ? item.label : undefined}
              data-tip-right={collapsed ? "" : undefined}
              className={cn(
                "flex items-center gap-2.5 rounded-md border py-2 text-sm transition",
                collapsed ? "justify-center px-0" : "px-3",
                active
                  ? "border-border bg-surface-elevated text-foreground"
                  : "border-transparent text-foreground-muted hover:bg-surface-elevated/60 hover:text-foreground"
              )}
            >
              <Icon className={cn("h-4 w-4 shrink-0", active ? "text-primary" : "text-foreground-subtle")} />
              {!collapsed && item.label}
            </Link>
          );
        })}
      </nav>

      <div className={cn("border-t border-border", collapsed ? "p-2" : "p-3")}>
        {collapsed ? (
          <div className="flex flex-col items-center gap-2">
            <span
              className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary"
              data-tip={user?.email}
              data-tip-right=""
              aria-label={user?.name}
            >
              {user?.name?.slice(0, 1).toUpperCase()}
            </span>
            <button onClick={logout} aria-label="Log out" data-tip="Log out" data-tip-right="" className="rounded p-1.5 text-foreground-muted transition hover:bg-surface hover:text-danger">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        ) : (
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
        )}
        {onToggle && collapsed && (
          <button
            type="button"
            onClick={onToggle}
            aria-label="Expand sidebar"
            data-tip="Expand sidebar"
            data-tip-right=""
            className="mx-auto mt-2 flex rounded p-1.5 text-foreground-subtle hover:bg-surface hover:text-foreground"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}

/** Fixed sidebar on large screens; top bar with a slide-in drawer on small screens. */
export function Sidebar() {
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = usePersistentState("sidebar.collapsed", false);
  const pathname = usePathname();

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  // Ctrl/Cmd + B toggles the sidebar (desktop).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b" && !(e.target as HTMLElement)?.closest?.("[contenteditable='true'], input, textarea")) {
        e.preventDefault();
        setCollapsed(!collapsed);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [collapsed, setCollapsed]);

  return (
    <>
      <aside
        className={cn("hidden shrink-0 border-r border-border bg-surface transition-[width] duration-200 ease-out lg:block print:hidden", collapsed ? "w-16" : "w-60")}
        data-collapsed={collapsed}
        data-testid="sidebar"
      >
        <SidebarContent collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} />
      </aside>

      <header className="fixed inset-x-0 top-0 z-40 flex h-12 items-center justify-between border-b border-border bg-surface px-3 lg:hidden print:hidden">
        <button onClick={() => setOpen(true)} aria-label="Open navigation" className="rounded p-2 text-foreground-muted hover:text-foreground">
          <Menu className="h-5 w-5" />
        </button>
        <Link href="/dashboard" aria-label="WorkVault dashboard">
          <Logo markClassName="h-7 w-7" />
        </Link>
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
