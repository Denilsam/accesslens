"use client";

import { Laptop, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  if (!mounted) return <div className="h-9 w-[108px] rounded-lg border border-border" aria-hidden="true" />;

  return (
    <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-card p-1" aria-label="Theme selection">
      <button onClick={() => setTheme("light")} className={`theme-button ${theme === "light" ? "theme-button-active" : ""}`} aria-label="Light theme" aria-pressed={theme === "light"}><Sun size={15} /></button>
      <button onClick={() => setTheme("dark")} className={`theme-button ${theme === "dark" ? "theme-button-active" : ""}`} aria-label="Dark theme" aria-pressed={theme === "dark"}><Moon size={15} /></button>
      <button onClick={() => setTheme("system")} className={`theme-button ${theme === "system" ? "theme-button-active" : ""}`} aria-label="Use system theme" aria-pressed={theme === "system"}><Laptop size={15} /></button>
    </div>
  );
}
