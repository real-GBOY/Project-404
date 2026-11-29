import { useEffect, useState, type ReactNode } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import * as Menu from "@radix-ui/react-dropdown-menu";
import {
  Activity,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  ChevronsUpDown,
  ClipboardCheck,
  FileText,
  FolderTree,
  Image as ImageIcon,
  LayoutDashboard,
  LayoutTemplate,
  LogOut,
  Menu as MenuIcon,
  Settings,
  ShieldCheck,
  Tags,
  Users,
  X,
} from "lucide-react";
import { cn } from "@/lib/format";
import { useSession } from "@/lib/session";

interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  /** `action:resource` the item needs; hidden otherwise (the API still enforces it). */
  need?: [string, string];
  end?: boolean;
}

const NAV: { group: string; items: NavItem[] }[] = [
  { group: "Workspace", items: [{ to: "/", label: "Overview", icon: <LayoutDashboard />, need: ["read", "mfm_dashboard"], end: true }] },
  {
    group: "Content",
    items: [
      { to: "/articles", label: "Articles", icon: <FileText />, need: ["read", "mfm_article"], end: true },
      { to: "/pages", label: "Pages", icon: <LayoutTemplate />, need: ["read", "mfm_page"] },
      { to: "/categories", label: "Categories", icon: <FolderTree />, need: ["read", "mfm_article"] },
      { to: "/tags", label: "Tags", icon: <Tags />, need: ["read", "mfm_article"] },
      { to: "/media", label: "Media Library", icon: <ImageIcon />, need: ["read", "mfm_media"] },
    ],
  },
  {
    group: "Publishing",
    items: [
      { to: "/articles/review", label: "Editorial Review", icon: <ClipboardCheck />, need: ["read", "mfm_article"] },
      { to: "/articles/scheduled", label: "Scheduled", icon: <CalendarClock />, need: ["read", "mfm_article"] },
      { to: "/articles/published", label: "Published", icon: <CheckCircle2 />, need: ["read", "mfm_article"] },
    ],
  },
  {
    group: "Insights",
    items: [
      { to: "/analytics", label: "Analytics", icon: <BarChart3 />, need: ["read", "mfm_analytics"] },
      { to: "/activity", label: "Activity Log", icon: <Activity />, need: ["read", "mfm_analytics"] },
    ],
  },
  {
    group: "Administration",
    items: [
      { to: "/team", label: "Team & Members", icon: <Users />, need: ["read", "organization"] },
      { to: "/roles", label: "Roles & Permissions", icon: <ShieldCheck />, need: ["read", "mfm_dashboard"] },
      { to: "/settings", label: "Workspace Settings", icon: <Settings />, need: ["manage", "mfm_settings"] },
    ],
  },
];

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { can, session, signOut, switchOrganization } = useSession();
  const orgs = session?.organizations ?? [];
  const org = orgs.find((o) => o.organizationId === session?.organizationId);
  const name = session?.user?.displayName || session?.user?.email || "Account";
  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-topbar items-center gap-3 border-b border-border-sidebar px-5">
        <img src="/logo-light.svg" alt="MFM" className="h-6 w-auto" />
        <span className="font-display text-[13px] font-medium tracking-wide text-white/80">Workspace</span>
      </div>
      <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 py-4">
        {NAV.map((g) => {
          const items = g.items.filter((i) => !i.need || can(i.need[0], i.need[1]));
          if (!items.length) return null;
          return (
            <div key={g.group} className="mb-5">
              <div className="px-3 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-white/35">{g.group}</div>
              <ul className="flex flex-col gap-0.5">
                {items.map((i) => (
                  <li key={i.to}>
                    <NavLink
                      to={i.to}
                      end={i.end}
                      onClick={onNavigate}
                      className={({ isActive }) =>
                        cn(
                          "flex h-9 items-center gap-3 rounded-md px-3 text-[13px] transition-colors [&>svg]:h-4 [&>svg]:w-4 [&>svg]:shrink-0",
                          isActive ? "bg-surface-nav-hover font-medium text-white [&>svg]:text-[#7fd3c6]" : "hover:bg-surface-sidebar-subtle hover:text-white",
                        )
                      }
                    >
                      {i.icon}
                      {i.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </nav>
      <div className="border-t border-border-sidebar p-3">
        <Menu.Root>
          <Menu.Trigger className="flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-start hover:bg-surface-sidebar-subtle">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#2cc5c0]/20 font-display text-[12px] font-semibold text-[#9fd6cc]">{name.slice(0, 1).toUpperCase()}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12.5px] font-medium text-white">{name}</span>
              <span className="block truncate text-[11.5px] text-white/45">{org?.name ?? "MFM"}</span>
            </span>
            <ChevronsUpDown className="h-4 w-4 text-white/40" />
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Content side="top" align="start" sideOffset={8} className="z-50 min-w-[220px] rounded-lg border border-border bg-surface p-1.5 shadow-[var(--shadow-pop)]">
              {orgs.length > 1 ? (
                <>
                  <Menu.Label className="px-2.5 py-1.5 text-[11px] font-medium uppercase tracking-wider text-muted">Switch workspace</Menu.Label>
                  {orgs.map((o) => (
                    <Menu.Item key={o.organizationId} onSelect={() => void switchOrganization(o.organizationId)} className={cn("cursor-pointer rounded-md px-2.5 py-2 text-[13px] outline-none data-[highlighted]:bg-surface-hover", o.organizationId === session?.organizationId && "font-medium text-primary")}>
                      {o.name}
                    </Menu.Item>
                  ))}
                  <Menu.Separator className="my-1 h-px bg-border-row" />
                </>
              ) : null}
              <Menu.Item onSelect={() => void signOut()} className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-[13px] text-danger outline-none data-[highlighted]:bg-danger-surface">
                <LogOut className="h-4 w-4" /> Sign out
              </Menu.Item>
            </Menu.Content>
          </Menu.Portal>
        </Menu.Root>
      </div>
    </div>
  );
}

export function AppShell() {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[var(--spacing-sidebar)_1fr]">
      <a href="#content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-white">
        Skip to content
      </a>
      <aside className="sticky top-0 hidden h-screen lg:block">
        <Sidebar />
      </aside>
      {open ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button className="absolute inset-0 bg-black/40" aria-label="Close menu" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-[var(--spacing-sidebar)]">
            <Sidebar onNavigate={() => setOpen(false)} />
          </div>
        </div>
      ) : null}
      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex h-topbar items-center border-b border-border bg-canvas/85 px-4 backdrop-blur lg:hidden">
          <button className="rounded-md p-2 text-body hover:bg-surface-track" aria-label="Open menu" onClick={() => setOpen(true)}>
            {open ? <X className="h-5 w-5" /> : <MenuIcon className="h-5 w-5" />}
          </button>
          <img src="/logo.svg" alt="MFM" className="ms-2 h-5 w-auto" />
        </header>
        <main id="content" className="mx-auto w-full max-w-[1240px] px-5 py-8 lg:px-10 lg:py-10">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
