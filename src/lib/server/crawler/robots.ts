import {
  MAX_ROBOTS_RESPONSE_BYTES,
  MAX_ROBOTS_RULE_LENGTH,
  MAX_ROBOTS_RULES,
} from "./crawl-limits";
import type { RobotsFetchResult } from "./crawl-types";
import { fetchPublicResource } from "./safe-http";

export const CRAWLER_USER_AGENT = "AccessLensBot";

type RobotsRule = {
  allow: boolean;
  path: string;
  pattern: RegExp;
};

type RobotsGroup = {
  agents: string[];
  rules: RobotsRule[];
};

type ParsedRobots = {
  groups: RobotsGroup[];
  invalid: boolean;
};

export type RobotsPolicy = (url: URL) => boolean;

function rulePattern(path: string): RegExp {
  const endAnchored = path.endsWith("$");
  const pattern = endAnchored ? path.slice(0, -1) : path;
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped}${endAnchored ? "$" : ""}`);
}

function parseGroups(contents: string): ParsedRobots {
  const groups: RobotsGroup[] = [];
  let current: RobotsGroup | undefined;
  let ruleCount = 0;
  let invalid = false;

  for (const sourceLine of contents.split(/\r?\n/)) {
    const line = sourceLine.split("#", 1)[0].trim();
    const separator = line.indexOf(":");
    if (separator <= 0) continue;

    const directive = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();
    if (directive === "user-agent" && value) {
      if (!current || current.rules.length > 0) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      continue;
    }

    if (!current || !value || (directive !== "allow" && directive !== "disallow")) continue;
    ruleCount += 1;
    if (ruleCount > MAX_ROBOTS_RULES || value.length > MAX_ROBOTS_RULE_LENGTH) {
      invalid = true;
      continue;
    }
    current.rules.push({ allow: directive === "allow", path: value, pattern: rulePattern(value) });
  }

  return { groups, invalid };
}

export function parseRobotsPolicy(contents: string, userAgent = CRAWLER_USER_AGENT): RobotsPolicy {
  const parsed = parseGroups(contents);
  if (parsed.invalid) return () => false;
  const { groups } = parsed;
  const agent = userAgent.toLowerCase();
  const exactGroups = groups.filter((group) => group.agents.some((item) => item !== "*" && agent.includes(item)));
  const selectedGroups = exactGroups.length
    ? exactGroups
    : groups.filter((group) => group.agents.includes("*"));
  const rules = selectedGroups.flatMap((group) => group.rules).filter((rule) => rule.path.length > 0);
  return (url) => {
    const requestPath = `${url.pathname}${url.search}`;
    const matches = rules
      .filter((rule) => rule.pattern.test(requestPath))
      .sort((left, right) => right.path.length - left.path.length);
    if (!matches.length) return true;
    const longestMatch = matches[0].path.length;
    const tiedRules = matches.filter((rule) => rule.path.length === longestMatch);
    return tiedRules.some((rule) => rule.allow);
  };
}

export function policyForRobotsResponse(response: RobotsFetchResult): RobotsPolicy {
  if (response.status === 404 || response.status === 410) return () => true;
  if (response.status < 200 || response.status >= 300) return () => false;
  return parseRobotsPolicy(response.body.toString("utf8"));
}

export async function fetchRobotsPolicy(
  startUrl: URL,
  fetcher: typeof fetchPublicResource = fetchPublicResource,
): Promise<RobotsPolicy> {
  const robotsUrl = new URL("/robots.txt", startUrl.origin);
  try {
    const response = await fetcher(robotsUrl, startUrl, MAX_ROBOTS_RESPONSE_BYTES);
    return policyForRobotsResponse({ status: response.status, body: response.body });
  } catch {
    return () => false;
  }
}
