"use client";

import { Bell, ChevronRight, Menu, Search, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import type { RefObject } from "react";
import { ThemeToggle } from "@/components/theme/theme-toggle";

const pageNames: Record<string, string> = {
  "/": "Overview",
  "/scans": "Scans",
  "/scans/new": "New website scan",
  "/reports": "Reports",
  "/settings": "Settings",
};

export function DashboardHeader({ onMenuClick, menuButtonRef, mobileNavigationOpen }: {
  onMenuClick: () => void;
  mobileNavigationOpen: boolean;
  menuButtonRef: RefObject<HTMLButtonElement | null>;
}) {
  const pathname = usePathname();
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const currentPage = pageNames[pathname] ?? (pathname.startsWith("/scans/") ? "Scan report" : "Workspace");
  const isNestedPage = pathname.startsWith("/scans/");

  return (
    <header className="flex min-h-[72px] items-center justify-between gap-3 border-b border-border bg-card/95 px-4 sm:px-7 lg:px-10">
      <div className="flex min-w-0 items-center gap-3">
        <button
          ref={menuButtonRef}
          type="button"
          onClick={onMenuClick}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border text-muted transition hover:bg-app hover:text-app lg:hidden"
          aria-label="Open navigation menu"
          aria-expanded={mobileNavigationOpen}
          aria-controls={mobileNavigationOpen ? "mobile-navigation" : undefined}
        >
          <Menu size={18} />
        </button>
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-[13px]">
          <span className="hidden text-muted sm:inline">Workspace</span>
          {isNestedPage ? <ChevronRight size={14} className="hidden text-muted sm:block" /> : null}
          <span className="truncate font-semibold">{currentPage}</span>
        </nav>
      </div>

      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        <form action="/scans" method="get" role="search" className="relative hidden w-[min(28vw,260px)] sm:block">
          <label htmlFor="global-search" className="sr-only">Search websites and scans</label>
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            id="global-search"
            name="search"
            type="search"
            placeholder="Search websites..."
            className="h-9 w-full rounded-lg border border-border bg-app pl-9 pr-3 text-xs outline-none transition placeholder:text-muted focus:border-indigo-500/60 focus:ring-2 focus:ring-indigo-500/10"
          />
        </form>

        <div className="hidden h-6 w-px bg-[rgb(var(--border))] sm:block" />
        <ThemeToggle />
        <div className="relative">
          <button
            type="button"
            className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-muted transition hover:bg-app hover:text-app"
            aria-label="Notifications"
            aria-expanded={notificationsOpen}
            aria-controls={notificationsOpen ? "notification-popover" : undefined}
            onClick={() => setNotificationsOpen((open) => !open)}
          >
            <Bell size={17} />
            <span className="absolute right-[7px] top-[7px] h-1.5 w-1.5 rounded-full bg-indigo-500" />
          </button>
          {notificationsOpen ? (
            <div id="notification-popover" className="absolute right-0 top-12 z-40 w-[min(320px,calc(100vw-32px))] rounded-xl border border-border bg-card p-4 shadow-xl">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold">Recent activity</p>
                  <p className="mt-1 text-xs text-muted">Local workspace notifications</p>
                </div>
                <button
                  type="button"
                  className="flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-app"
                  aria-label="Close notifications"
                  onClick={() => setNotificationsOpen(false)}
                >
                  <X size={15} />
                </button>
              </div>
              <div className="my-3 border-t border-border" />
              <p className="text-xs leading-5 text-muted">Notification delivery is not connected. Review saved scan results in scan history.</p>
              <Link href="/scans" onClick={() => setNotificationsOpen(false)} className="mt-3 inline-flex text-xs font-semibold text-accent hover:underline">
                View scan history
              </Link>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
