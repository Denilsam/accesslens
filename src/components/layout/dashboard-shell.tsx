"use client";

import {
  BookOpen,
  ChevronDown,
  ExternalLink,
  FileText,
  Github,
  LayoutDashboard,
  Plus,
  ScanSearch,
  Settings,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { DashboardHeader } from "@/components/layout/dashboard-header";

const primaryNavigation = [
  { label: "Overview", href: "/", icon: LayoutDashboard },
  { label: "Scans", href: "/scans", icon: ScanSearch },
  { label: "Reports", href: "/reports", icon: FileText },
  { label: "Settings", href: "/settings", icon: Settings },
];

type DashboardShellProps = {
  children: React.ReactNode;
};

function Sidebar({ onNavigate, firstNavigationRef }: {
  onNavigate?: () => void;
  firstNavigationRef?: RefObject<HTMLAnchorElement | null>;
}) {
  const pathname = usePathname();

  return (
    <aside className="flex h-full w-[256px] shrink-0 flex-col border-r border-border bg-card" aria-label="Workspace navigation">
      <div className="flex h-[72px] items-center gap-3 border-b border-border px-6">
        <span className="flex h-9 w-9 items-center justify-center rounded-[11px] bg-indigo-600 text-white shadow-sm shadow-indigo-600/20">
          <ScanSearch size={19} strokeWidth={2.2} />
        </span>
        <div className="min-w-0">
          <p className="text-[16px] font-semibold tracking-[-0.04em]">Access<span className="text-indigo-500">Lens</span></p>
          <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-muted">Accessibility workspace</p>
        </div>
      </div>

      <div className="mx-4 mt-5 flex items-center justify-between rounded-xl border border-border bg-app px-3 py-2.5 text-left">
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-xs font-semibold text-accent">A</span>
          <span className="min-w-0">
            <span className="block truncate text-xs font-semibold">Acme Studio</span>
            <span className="block text-[11px] text-muted">Free workspace</span>
          </span>
        </span>
        <ChevronDown size={15} className="shrink-0 text-muted" />
      </div>

      <div className="px-4 pt-7">
        <p className="mb-2 px-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">Workspace</p>
        <nav className="space-y-1" aria-label="Main navigation">
          {primaryNavigation.map(({ label, href, icon: Icon }) => {
            const active = href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                ref={href === "/" ? firstNavigationRef : undefined}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={`group flex h-10 items-center gap-3 rounded-lg px-3 text-[13px] font-medium transition ${
                  active
                    ? "bg-accent-soft text-accent"
                    : "text-muted hover:bg-app hover:text-app"
                }`}
              >
                <Icon size={17} strokeWidth={1.9} />
                <span>{label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="mt-7 px-4">
        <Link
          href="/scans/new"
          onClick={onNavigate}
          className="flex h-10 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3 text-[13px] font-semibold text-white shadow-sm transition hover:bg-indigo-500 active:translate-y-px"
        >
          <Plus size={16} strokeWidth={2.2} />
          New website scan
        </Link>
      </div>

      <div className="mt-auto border-t border-border p-4">
        <p className="mb-2 px-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">Resources</p>
        <a
          href="https://www.w3.org/WAI/"
          target="_blank"
          rel="noreferrer"
          className="flex h-9 items-center gap-3 rounded-lg px-2 text-xs font-medium text-muted transition hover:bg-app hover:text-app"
        >
          <BookOpen size={16} />
          Documentation
          <ExternalLink size={12} className="ml-auto" />
        </a>
        <a
          href="https://github.com"
          target="_blank"
          rel="noreferrer"
          className="flex h-9 items-center gap-3 rounded-lg px-2 text-xs font-medium text-muted transition hover:bg-app hover:text-app"
        >
          <Github size={16} />
          GitHub repository
          <ExternalLink size={12} className="ml-auto" />
        </a>
        <div className="mt-4 flex items-center gap-2.5 border-t border-border pt-4">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#e7e5df] text-[11px] font-semibold text-[#49473f]">JD</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold">Jordan Davis</p>
            <p className="truncate text-[11px] text-muted">jordan@acme.studio</p>
          </div>
          <ChevronDown size={15} className="text-muted" />
        </div>
      </div>
    </aside>
  );
}

export function DashboardShell({ children }: DashboardShellProps) {
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);
  const firstNavigationRef = useRef<HTMLAnchorElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const wasMobileNavigationOpen = useRef(false);

  useEffect(() => {
    if (mobileNavigationOpen) {
      firstNavigationRef.current?.focus();
      wasMobileNavigationOpen.current = true;
    } else if (wasMobileNavigationOpen.current) {
      menuButtonRef.current?.focus();
      wasMobileNavigationOpen.current = false;
    }
  }, [mobileNavigationOpen]);

  return (
    <div className="min-h-screen bg-app">
      <div className="mx-auto flex min-h-screen max-w-[1680px]">
        <div className="sticky top-0 hidden h-screen shrink-0 lg:block">
          <Sidebar />
        </div>
        {mobileNavigationOpen ? (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <button
              type="button"
              className="absolute inset-0 bg-slate-950/45"
              aria-label="Close navigation menu"
              onClick={() => setMobileNavigationOpen(false)}
            />
            <div
              id="mobile-navigation"
              role="dialog"
              aria-modal="true"
              aria-label="Mobile navigation"
              className="relative z-10 h-full shadow-2xl"
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setMobileNavigationOpen(false);
                  return;
                }
                if (event.key !== "Tab") return;
                const focusable = event.currentTarget.querySelectorAll<HTMLElement>("a[href], button:not([disabled])");
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (event.shiftKey && document.activeElement === first) {
                  event.preventDefault();
                  last?.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                  event.preventDefault();
                  first?.focus();
                }
              }}
            >
              <Sidebar onNavigate={() => setMobileNavigationOpen(false)} firstNavigationRef={firstNavigationRef} />
              <button
                type="button"
                className="absolute right-3 top-5 flex h-8 w-8 items-center justify-center rounded-lg bg-app text-muted"
                onClick={() => setMobileNavigationOpen(false)}
                aria-label="Close navigation"
              >
                <X size={17} />
              </button>
            </div>
          </div>
        ) : null}
        <div className="flex min-h-screen min-w-0 flex-1 flex-col">
          <DashboardHeader
            mobileNavigationOpen={mobileNavigationOpen}
            menuButtonRef={menuButtonRef}
            onMenuClick={() => setMobileNavigationOpen(true)}
          />
          <main className="w-full flex-1 px-4 pb-10 pt-7 sm:px-7 lg:px-10 lg:pt-9">
            <div className="mx-auto w-full max-w-[1240px]">{children}</div>
          </main>
          <footer className="border-t border-border px-4 py-4 text-center text-[11px] text-muted sm:px-7 lg:px-10">
            AccessLens helps teams find common barriers. Automated checks are not a substitute for human evaluation.
          </footer>
        </div>
      </div>
    </div>
  );
}
