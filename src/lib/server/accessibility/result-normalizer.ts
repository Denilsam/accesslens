import type { AccessibilityPageAnalysis, AccessibilityRuleCheck, AxeImpact, RawAxeResults } from "../../../types/accessibility";
import type { IssueSeverity } from "../../../types/dashboard";
import { MAX_RULE_RESULTS_PER_PAGE } from "./analysis-limits";

export function classifySeverity(impact: AxeImpact): IssueSeverity {
  switch (impact) {
    case "critical":
      return "Critical";
    case "serious":
      return "Serious";
    case "minor":
      return "Minor";
    case "moderate":
    case null:
      return "Moderate";
  }
}

function normalizeRule(rule: RawAxeResults["violations"]["rules"][number]): AccessibilityRuleCheck {
  return {
    ruleId: rule.id,
    description: rule.description,
    help: rule.help,
    helpUrl: rule.helpUrl,
    impact: rule.impact,
    wcagTags: rule.tags.filter((tag) => /^wcag/i.test(tag)),
    tags: rule.tags,
    affectedElementCount: rule.affectedElementCount,
    nodes: rule.nodes,
    nodesTruncated: rule.nodesTruncated,
  };
}

export function normalizeAxeResults(
  results: RawAxeResults,
  pageUrl: string,
  title: string | null,
  analyzedAt: string,
): AccessibilityPageAnalysis {
  const violations = results.violations.rules.slice(0, MAX_RULE_RESULTS_PER_PAGE).map((rule) => ({
    ...normalizeRule(rule),
    id: `${pageUrl}::${rule.id}`,
    pageUrl,
    severity: classifySeverity(rule.impact),
    analyzedAt,
    recommendation: rule.help,
  }));
  const incomplete = results.incomplete.rules
    .slice(0, MAX_RULE_RESULTS_PER_PAGE)
    .map(normalizeRule);
  const passes = results.passes.rules
    .slice(0, MAX_RULE_RESULTS_PER_PAGE)
    .map(normalizeRule);

  return {
    pageUrl,
    title,
    status: "analyzed",
    analyzedAt,
    violations,
    incomplete,
    passes,
    violationCount: results.violations.count,
    severityCounts: results.violations.severityCounts,
    incompleteCount: results.incomplete.count,
    passCount: results.passes.count,
    affectedElementCount: results.violations.affectedElementCount,
    truncated: results.violations.truncated ||
      results.incomplete.truncated ||
      results.passes.truncated ||
      violations.some((finding) => finding.nodesTruncated) ||
      incomplete.some((check) => check.nodesTruncated),
  };
}
