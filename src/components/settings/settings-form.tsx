"use client";

import { AlertCircle, CheckCircle2, Monitor, Moon, Sun } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { useTheme } from "next-themes";
import { PageHeading } from "@/components/ui/page-heading";
import { preferencesStorageKey } from "@/lib/preferences";
import { MAX_CRAWL_DEPTH, MAX_CRAWL_PAGES } from "@/lib/server/crawler/crawl-limits";

type ThemePreference = "light" | "dark" | "system";
type Preferences = {
  maxPages: number;
  crawlDepth: number;
  scanComplete: boolean;
  issueDigest: boolean;
  workspaceName: string;
};

const defaults: Preferences = {
  maxPages: MAX_CRAWL_PAGES,
  crawlDepth: 3,
  scanComplete: true,
  issueDigest: false,
  workspaceName: "Acme Studio",
};

function isTheme(value: unknown): value is ThemePreference {
  return value === "light" || value === "dark" || value === "system";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function Toggle({ id, checked, onChange, label, description }: {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description: string;
}) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-center justify-between gap-4 py-3.5">
      <span>
        <span className="block text-xs font-semibold">{label}</span>
        <span className="mt-1 block text-[11px] leading-5 text-muted">{description}</span>
      </span>
      <span className="relative inline-flex shrink-0">
        <input id={id} type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="peer sr-only" />
        <span aria-hidden="true" className="h-[22px] w-10 rounded-full bg-slate-300 transition peer-checked:bg-indigo-600 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-indigo-500 dark:bg-slate-700" />
        <span aria-hidden="true" className="absolute left-[3px] top-[3px] h-4 w-4 rounded-full bg-white shadow-sm transition peer-checked:translate-x-[18px]" />
      </span>
    </label>
  );
}

export function SettingsForm() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [values, setValues] = useState<Preferences>(defaults);
  const [maxPagesInput, setMaxPagesInput] = useState(String(defaults.maxPages));
  const [depthInput, setDepthInput] = useState(String(defaults.crawlDepth));
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const activeTheme: ThemePreference = mounted && isTheme(theme) ? theme : "system";

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(preferencesStorageKey);
      if (!saved) return;

      const parsed: unknown = JSON.parse(saved);
      if (!isRecord(parsed)) throw new Error("Saved preferences are not in the expected format.");

      const savedLimitsExceedSafetyBounds =
        (typeof parsed.maxPages === "number" && parsed.maxPages > MAX_CRAWL_PAGES) ||
        (typeof parsed.crawlDepth === "number" && parsed.crawlDepth > MAX_CRAWL_DEPTH);
      const loaded: Preferences = {
        maxPages: typeof parsed.maxPages === "number" && Number.isInteger(parsed.maxPages) && parsed.maxPages >= 1 && parsed.maxPages <= MAX_CRAWL_PAGES ? parsed.maxPages : defaults.maxPages,
        crawlDepth: typeof parsed.crawlDepth === "number" && Number.isInteger(parsed.crawlDepth) && parsed.crawlDepth >= 1 && parsed.crawlDepth <= MAX_CRAWL_DEPTH ? parsed.crawlDepth : defaults.crawlDepth,
        scanComplete: typeof parsed.scanComplete === "boolean" ? parsed.scanComplete : defaults.scanComplete,
        issueDigest: typeof parsed.issueDigest === "boolean" ? parsed.issueDigest : defaults.issueDigest,
        workspaceName: typeof parsed.workspaceName === "string" ? parsed.workspaceName : defaults.workspaceName,
      };
      setValues(loaded);
      setMaxPagesInput(String(loaded.maxPages));
      setDepthInput(String(loaded.crawlDepth));
      if (savedLimitsExceedSafetyBounds) {
        setError("Saved crawl defaults exceeded the current safety limits. Review the updated values before saving.");
      }
    } catch {
      setError("Could not load saved preferences from this browser. You can still update settings and try saving again.");
    }
  }, []);

  function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setError("");

    const maxPages = Number(maxPagesInput);
    const crawlDepth = Number(depthInput);
    if (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > MAX_CRAWL_PAGES) {
      setError(`Default maximum pages must be a whole number between 1 and ${MAX_CRAWL_PAGES}.`);
      return;
    }
    if (!Number.isInteger(crawlDepth) || crawlDepth < 1 || crawlDepth > MAX_CRAWL_DEPTH) {
      setError(`Default crawl depth must be a whole number between 1 and ${MAX_CRAWL_DEPTH}.`);
      return;
    }
    if (!values.workspaceName.trim()) {
      setError("Enter a workspace name.");
      return;
    }

    const nextValues = { ...values, maxPages, crawlDepth, workspaceName: values.workspaceName.trim() };
    try {
      window.localStorage.setItem(preferencesStorageKey, JSON.stringify(nextValues));
      setValues(nextValues);
      setMessage("Preferences saved in this browser.");
    } catch {
      setError("Preferences could not be saved in this browser. Check storage permissions and try again.");
    }
  }

  const textInputClass = "h-10 w-full rounded-lg border border-border bg-app px-3 text-xs outline-none transition focus:border-indigo-500/60 focus:ring-2 focus:ring-indigo-500/10";
  const numberInputClass = `${textInputClass} sm:max-w-[180px]`;
  const themeOptions: { value: ThemePreference; label: string; icon: typeof Sun; detail: string }[] = [
    { value: "light", label: "Light", icon: Sun, detail: "Always light" },
    { value: "dark", label: "Dark", icon: Moon, detail: "Always dark" },
    { value: "system", label: "System", icon: Monitor, detail: "Match device" },
  ];

  return (
    <>
      <PageHeading title="Settings" description="Manage workspace defaults, appearance, and notification preferences." />
      <form onSubmit={handleSave} noValidate className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(270px,0.8fr)]">
        <div className="space-y-5">
          <section className="rounded-xl border border-border bg-card p-4 shadow-[0_1px_2px_rgba(16,24,40,0.03)] sm:p-5" aria-labelledby="appearance-heading">
            <div className="border-b border-border pb-4">
              <h2 id="appearance-heading" className="text-sm font-semibold">Appearance</h2>
              <p className="mt-1 text-xs text-muted">Choose how AccessLens looks on this device.</p>
            </div>
            <fieldset className="mt-4">
              <legend className="mb-2 text-xs font-semibold">Theme preference</legend>
              <div className="grid grid-cols-3 gap-2">
                {themeOptions.map(({ value, label, icon: Icon, detail }) => (
                  <label key={value} className={`relative flex cursor-pointer flex-col items-center gap-2 rounded-lg border px-2 py-3 text-center transition ${
                    activeTheme === value ? "border-indigo-500/50 bg-accent-soft text-accent" : "border-border hover:bg-app"
                  }`}>
                    <input
                      type="radio"
                      name="theme"
                      value={value}
                      checked={activeTheme === value}
                      onChange={() => { setTheme(value); setMessage(""); }}
                      className="absolute right-2 top-2 h-4 w-4 accent-indigo-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
                    />
                    <Icon size={17} />
                    <span className="text-xs font-semibold">{label}</span>
                    <span className="text-[10px] text-muted">{detail}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </section>

          <section className="rounded-xl border border-border bg-card p-4 shadow-[0_1px_2px_rgba(16,24,40,0.03)] sm:p-5" aria-labelledby="scan-defaults-heading">
            <div className="border-b border-border pb-4">
              <h2 id="scan-defaults-heading" className="text-sm font-semibold">Scan defaults</h2>
              <p className="mt-1 text-xs text-muted">Used to prefill crawl settings. Safety limits cap each crawl at {MAX_CRAWL_PAGES} pages and depth {MAX_CRAWL_DEPTH}.</p>
            </div>
            <div className="flex flex-col gap-4 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <label htmlFor="default-pages" className="text-xs font-semibold">Maximum pages</label>
                <p className="mt-1 text-[11px] text-muted">Choose a value between 1 and {MAX_CRAWL_PAGES}.</p>
              </div>
              <input id="default-pages" type="number" min="1" max={MAX_CRAWL_PAGES} step="1" value={maxPagesInput} onChange={(event) => { setMaxPagesInput(event.target.value); setMessage(""); }} className={numberInputClass} />
            </div>
            <div className="flex flex-col gap-4 border-t border-border py-4 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <label htmlFor="default-depth" className="text-xs font-semibold">Crawl depth</label>
                <p className="mt-1 text-[11px] text-muted">Choose a value between 1 and {MAX_CRAWL_DEPTH}.</p>
              </div>
              <input id="default-depth" type="number" min="1" max={MAX_CRAWL_DEPTH} step="1" value={depthInput} onChange={(event) => { setDepthInput(event.target.value); setMessage(""); }} className={numberInputClass} />
            </div>
          </section>

          <section className="rounded-xl border border-border bg-card px-4 shadow-[0_1px_2px_rgba(16,24,40,0.03)] sm:px-5" aria-labelledby="notifications-heading">
            <div className="border-b border-border py-4">
              <h2 id="notifications-heading" className="text-sm font-semibold">Notifications</h2>
              <p className="mt-1 text-xs text-muted">Choose which updates you want to receive.</p>
            </div>
            <div className="divide-y divide-[rgb(var(--border))]">
              <Toggle
                id="scan-complete"
                label="Scan completion"
                description="Get notified when a scan finishes or needs attention."
                checked={values.scanComplete}
                onChange={(scanComplete) => setValues((current) => ({ ...current, scanComplete }))}
              />
              <Toggle
                id="issue-digest"
                label="Weekly accessibility digest"
                description="Receive a summary of notable accessibility issues."
                checked={values.issueDigest}
                onChange={(issueDigest) => setValues((current) => ({ ...current, issueDigest }))}
              />
            </div>
            <p className="border-t border-border py-3 text-[10px] text-muted">Notification delivery is not connected in this phase.</p>
          </section>
        </div>

        <aside className="rounded-xl border border-border bg-card p-4 shadow-[0_1px_2px_rgba(16,24,40,0.03)] sm:p-5" aria-labelledby="workspace-heading">
          <div className="border-b border-border pb-4">
            <h2 id="workspace-heading" className="text-sm font-semibold">Workspace</h2>
            <p className="mt-1 text-xs text-muted">Basic workspace details.</p>
          </div>
          <div className="mt-4">
            <label htmlFor="workspace-name" className="mb-2 block text-xs font-semibold">Workspace name</label>
            <input id="workspace-name" type="text" maxLength={60} value={values.workspaceName} onChange={(event) => { setValues((current) => ({ ...current, workspaceName: event.target.value })); setMessage(""); }} className={textInputClass} />
            <p className="mt-1.5 text-[10px] text-muted">Names are saved locally in this browser.</p>
          </div>
          <div className="mt-5 rounded-lg bg-app p-3.5">
            <p className="text-xs font-semibold">Phase 2 preview</p>
            <p className="mt-1 text-[11px] leading-5 text-muted">Settings and sample scan data stay in this browser. There is no account, backend, or notification delivery.</p>
          </div>
          {error ? <p role="alert" className="mt-4 flex items-start gap-2 text-xs leading-5 text-danger"><AlertCircle size={15} className="mt-0.5 shrink-0" />{error}</p> : null}
          {message ? <p role="status" className="mt-4 flex items-start gap-2 text-xs leading-5 text-success"><CheckCircle2 size={15} className="mt-0.5 shrink-0" />{message}</p> : null}
          <button type="submit" className="mt-5 inline-flex h-10 w-full items-center justify-center rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white transition hover:bg-indigo-500">
            Save preferences
          </button>
        </aside>
      </form>
    </>
  );
}
