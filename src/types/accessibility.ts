import type { CrawlResult } from "../lib/server/crawler/crawl-types";
import type { IssueSeverity } from "./dashboard";

export type AxeImpact = "critical" | "serious" | "moderate" | "minor" | null;

export type AccessibilityNode = {
  selectors: string[];
  html: string;
  failureSummary: string | null;
};

export type RawAxeRule = {
  id: string;
  description: string;
  help: string;
  helpUrl: string;
  impact: AxeImpact;
  tags: string[];
  affectedElementCount: number;
  nodes: AccessibilityNode[];
  nodesTruncated: boolean;
};

export type RawAxeGroup = {
  count: number;
  affectedElementCount: number;
  rules: RawAxeRule[];
  truncated: boolean;
};

export type RawAxeResults = {
  violations: RawAxeGroup & { severityCounts: Record<IssueSeverity, number> };
  incomplete: RawAxeGroup;
  passes: RawAxeGroup;
};

export type AccessibilityRuleCheck = {
  ruleId: string;
  description: string;
  help: string;
  helpUrl: string;
  impact: AxeImpact;
  wcagTags: string[];
  tags: string[];
  affectedElementCount: number;
  nodes: AccessibilityNode[];
  nodesTruncated: boolean;
};

export type AccessibilityFinding = AccessibilityRuleCheck & {
  id: string;
  pageUrl: string;
  severity: IssueSeverity;
  analyzedAt: string;
  recommendation: string;
};

export type AccessibilityPageAnalysis = {
  pageUrl: string;
  title: string | null;
  status: "analyzed" | "failed";
  analyzedAt: string;
  message?: string;
  violations: AccessibilityFinding[];
  incomplete: AccessibilityRuleCheck[];
  passes: AccessibilityRuleCheck[];
  violationCount: number;
  severityCounts: Record<IssueSeverity, number>;
  incompleteCount: number;
  passCount: number;
  affectedElementCount: number;
  truncated: boolean;
};

export type AccessibilityAnalysisSummary = {
  pagesAnalyzed: number;
  pagesFailed: number;
  violationCount: number;
  severityCounts: Record<IssueSeverity, number>;
  affectedElementCount: number;
  incompleteCount: number;
  passCount: number;
  truncated: boolean;
  durationMs: number;
};

export type AccessibilityAnalysis = {
  engine: "axe-core";
  engineVersion: string;
  analyzedAt: string;
  pages: AccessibilityPageAnalysis[];
  summary: AccessibilityAnalysisSummary;
};

export type AccessibilityScanResult = CrawlResult & {
  accessibility: AccessibilityAnalysis;
};
