"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  Bell, BarChart3, ClipboardList, LayoutDashboard, LogOut, Map as MapIcon,
  Menu, Package, Route, Search, ShieldCheck, Truck, UserCircle, Users, Wrench, X,
} from "lucide-react";
import { signOut } from "@/lib/auth-client";
import type { MeUser, Role } from "@/lib/types";
import { cn, fmtAgo } from "@/lib/utils";
import { api, postJson } from "./api";
import { Logo, ThemeToggle } from "./Logo";

interface NavItem { href: string; label: string; icon: typeof LayoutDashboard; roles: Role[] }

const NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, roles: ["ADMIN", "DISPATCHER", "FLEET_MANAGER", "DRIVER", "CUSTOMER"] },
  { href: "/dispatch", label: "Dispatch Board", icon: ClipboardList, roles: ["ADMIN", "DISPATCHER"] },
  { href: "/shipments", label: "Shipments", icon: Package, roles: ["ADMIN", "DISPATCHER", "FLEET_MANAGER", "CUSTOMER"] },
  { href: "/trips", label: "Trips", icon: Route, roles: ["ADMIN", "DISPATCHER", "FLEET_MANAGER"] },
  { href: "/driver", label: "My Trips", icon: Truck, roles: ["DRIVER"] },
  { href: "/live-map", label: "Live Fleet Map", icon: MapIcon, roles: ["ADMIN", "DISPATCHER", "FLEET_MANAGER"] },
  { href: "/fleet/vehicles", label: "Vehicles", icon: Truck, roles: ["ADMIN", "FLEET_MANAGER", "DISPATCHER"] },
  { href: "/fleet/drivers", label: "Drivers", icon: Users, roles: ["ADMIN", "FLEET_MANAGER", "DISPATCHER"] },
  { href: "/maintenance", label: "Maintenance", icon: Wrench, roles: ["ADMIN", "FLEET_MANAGER", "DISPATCHER"] },
  { href: "/reports", label: "Reports", icon: BarChart3, roles: ["ADMIN", "DISPATCHER", "FLEET_MANAGER"] },
  { href: "/admin/users", label: "Users & Roles", icon: ShieldCheck, roles: ["ADMIN"] },
  { href: "/admin/audit", label: "Audit Log", icon: ClipboardList, roles: ["ADMIN"] },
  { href: "/notifications", label: "Notifications", icon: Bell, roles: ["ADMIN", "DISPATCHER", "FLEET_MANAGER", "DRIVER", "CUSTOMER"] },
  { href: "/profile", label: "Profile", icon: UserCircle, roles: ["ADMIN", "DISPATCHER", "FLEET_MANAGER", "DRIVER", "CUSTOMER"] },
];

interface NotificationDTO {
  id: string; title: string; body: string; link: string | null;
  readAt: string | null; createdAt: string;
}

export default function AppShell({ user, children }: { user: MeUser; children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [bellOpen, setBellOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationDTO[]>([]);
  const [unread, setUnread] = useState(0);

  const loadBell = async () => {
    try {
      const data = await api<{ items: NotificationDTO[]; unread: number }>(
        "/api/notifications?pageSize=8",
      );
      setNotifications(data.items);
      setUnread(data.unread);
    } catch {
      /* bell is best-effort */
    }
  };
  useEffect(() => {
    void loadBell();
    const t = setInterval(() => void loadBell(), 30000);
    return () => clearInterval(t);
  }, []);

  const doSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = search.trim();
    if (!code) return;
    try {
      const data = await api<{ shipment: { id: string } }>(
        `/api/search?q=${encodeURIComponent(code)}`,
      );
      setSearch("");
      router.push(`/shipments/${data.shipment.id}`);
    } catch {
      // Fall back to the public tracking page for codes that are not "ours".
      router.push(`/track/${encodeURIComponent(code.toUpperCase())}`);
    }
  };

  const logout = async () => {
    await signOut();
    toast.success("Signed out");
    router.push("/login");
    router.refresh();
  };

  const nav = (
    <nav className="flex flex-col gap-1" aria-label="Main">
      {NAV.filter((item) => item.roles.includes(user.role)).map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={() => setMobileOpen(false)}
            className={cn("sidebar-link", active && "sidebar-link-active")}
          >
            <Icon className="h-4.5 w-4.5 shrink-0" />
            {item.label}
            {item.href === "/notifications" && unread > 0 && (
              <span className="ml-auto rounded-full bg-signal-500 px-2 py-0.5 text-[11px] font-bold text-white">
                {unread}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen lg:flex">
      {/* Sidebar (desktop) */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col bg-graphite-950 p-4 text-white lg:flex">
        <Link href="/dashboard" className="mb-6 px-1 pt-1"><Logo dark /></Link>
        <div className="flex-1 overflow-y-auto">{nav}</div>
        <div className="mt-4 rounded-2xl bg-white/5 p-3">
          <p className="truncate text-sm font-bold">{user.name}</p>
          <p className="truncate text-xs text-graphite-400">{user.email}</p>
          <span className="badge mt-2 bg-signal-500/20 text-signal-300">{user.role.replaceAll("_", " ")}</span>
          <button onClick={logout} className="mt-3 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-graphite-300 hover:bg-white/10 hover:text-white">
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 lg:hidden" onClick={() => setMobileOpen(false)}>
          <aside className="h-full w-72 bg-graphite-950 p-4 text-white" onClick={(e) => e.stopPropagation()}>
            <div className="mb-6 flex items-center justify-between">
              <Logo dark />
              <button onClick={() => setMobileOpen(false)} aria-label="Close menu" className="rounded-lg p-1.5 hover:bg-white/10">
                <X className="h-5 w-5" />
              </button>
            </div>
            {nav}
            <button onClick={logout} className="sidebar-link mt-4 w-full">
              <LogOut className="h-4 w-4" /> Sign out ({user.name})
            </button>
          </aside>
        </div>
      )}

      <div className="min-w-0 flex-1">
        {/* Topbar */}
        <header className="sticky top-0 z-40 flex items-center gap-3 border-b border-graphite-200 bg-white/85 px-4 py-3 backdrop-blur dark:border-graphite-800 dark:bg-graphite-950/85 sm:px-6">
          <button className="btn-ghost btn-sm lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <Menu className="h-4 w-4" />
          </button>
          <span className="lg:hidden"><Logo compact /></span>
          <form onSubmit={doSearch} className="relative mx-auto w-full max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-graphite-400" />
            <input
              className="input pl-9"
              placeholder="Search tracking code, e.g. FO-251224-7K2P"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search tracking code"
            />
          </form>
          <ThemeToggle />
          <div className="relative">
            <button
              className="btn-ghost btn-sm relative"
              aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
              onClick={() => {
                setBellOpen((o) => !o);
                void loadBell();
              }}
            >
              <Bell className="h-4 w-4" />
              {unread > 0 && (
                <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-signal-500 px-1 text-[10px] font-bold text-white">
                  {unread}
                </span>
              )}
            </button>
            {bellOpen && (
              <div className="absolute right-0 top-12 w-80 max-w-[86vw] rounded-2xl border border-graphite-200 bg-white p-2 shadow-xl dark:border-graphite-800 dark:bg-graphite-900">
                <div className="flex items-center justify-between px-2 py-1">
                  <p className="text-sm font-bold">Notifications</p>
                  <button
                    className="text-xs font-semibold text-signal-600 hover:underline"
                    onClick={async () => {
                      await postJson("/api/notifications", { all: true });
                      void loadBell();
                    }}
                  >
                    Mark all read
                  </button>
                </div>
                {notifications.length === 0 && (
                  <p className="px-2 py-6 text-center text-sm text-graphite-500">Nothing yet.</p>
                )}
                {notifications.map((n) => (
                  <button
                    key={n.id}
                    className={cn(
                      "block w-full rounded-xl px-3 py-2 text-left hover:bg-graphite-100 dark:hover:bg-graphite-800",
                      !n.readAt && "bg-signal-50 dark:bg-signal-500/10",
                    )}
                    onClick={async () => {
                      await postJson("/api/notifications", { id: n.id });
                      setBellOpen(false);
                      void loadBell();
                      if (n.link) router.push(n.link);
                    }}
                  >
                    <p className="text-sm font-semibold">{n.title}</p>
                    <p className="line-clamp-2 text-xs text-graphite-500">{n.body}</p>
                    <p className="mt-0.5 text-[11px] text-graphite-400">{fmtAgo(n.createdAt)}</p>
                  </button>
                ))}
                <Link href="/notifications" className="block px-3 py-2 text-center text-xs font-semibold text-signal-600 hover:underline" onClick={() => setBellOpen(false)}>
                  View all
                </Link>
              </div>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6">{children}</main>
        <footer className="px-6 pb-8 text-center text-xs text-graphite-400">
          Fleet Orbit · Vehicle &amp; Delivery Management · Capacity is checked on the server for every assignment.
        </footer>
      </div>
    </div>
  );
}
