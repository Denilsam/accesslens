import type { Metadata } from "next";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "AccessLens — Accessibility workspace",
    template: "%s | AccessLens",
  },
  description: "Monitor website accessibility and review actionable findings in the AccessLens workspace.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          <DashboardShell>{children}</DashboardShell>
        </ThemeProvider>
      </body>
    </html>
  );
}
