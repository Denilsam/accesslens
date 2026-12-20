export type ScanStatus = "Completed" | "In progress" | "Failed";

export type WebsiteScan = {
  id: string;
  name: string;
  url: string;
  pages: number;
  issues: number;
  score: number;
  status: ScanStatus;
  lastScan: string;
};

export type IssueSeverity = "Critical" | "Serious" | "Moderate" | "Minor";

export type AccessibilityFinding = {
  id: string;
  title: string;
  severity: IssueSeverity;
  description: string;
  wcag: string;
  affectedPages: number;
};
