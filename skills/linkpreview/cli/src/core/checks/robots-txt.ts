export interface RobotsRule {
  allow: boolean;
  pattern: string;
}

export interface RobotsGroup {
  userAgents: string[];
  rules: RobotsRule[];
  crawlDelay: string | null;
}

export interface RobotsFile {
  groups: RobotsGroup[];
  sitemaps: string[];
}

/** Minimal robots.txt parser (RFC 9309 style groups, Allow/Disallow, Sitemap, Crawl-delay). */
export function parseRobotsTxt(text: string): RobotsFile {
  const groups: RobotsGroup[] = [];
  const sitemaps: string[] = [];
  let current: RobotsGroup | null = null;
  let lastWasUserAgent = false;
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).slice(0, 10_000);

  for (const rawLine of lines) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();

    if (field === 'sitemap') {
      if (value) sitemaps.push(value);
      continue;
    }
    if (field === 'user-agent') {
      if (!value) continue;
      if (!current || !lastWasUserAgent) {
        current = { userAgents: [], rules: [], crawlDelay: null };
        groups.push(current);
      }
      current.userAgents.push(value.toLowerCase());
      lastWasUserAgent = true;
      continue;
    }
    if (!current) continue;
    lastWasUserAgent = false;
    if (field === 'allow' || field === 'disallow') {
      // An empty Disallow means "allow everything" and adds no restrictive rule.
      if (value) current.rules.push({ allow: field === 'allow', pattern: value });
    } else if (field === 'crawl-delay') {
      current.crawlDelay = value;
    }
  }
  return { groups, sitemaps };
}

function escapeRegex(value: string): string {
  return value.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
}

function patternToRegex(pattern: string): RegExp {
  let body = escapeRegex(pattern).replace(/\*/g, '.*');
  if (body.endsWith('\\$')) {
    // An escaped trailing "$" was a literal dollar; restore the anchor below instead.
    body = body.slice(0, -2);
  }
  if (pattern.endsWith('$')) return new RegExp(`^${body}$`);
  return new RegExp(`^${body}`);
}

export interface RobotsEvaluation {
  allowed: boolean;
  matchedRule: string | null;
  matchedAgent: string | null;
}

/** Evaluate a path for a user agent token (e.g. "googlebot", "*"). Longest matching rule wins; Allow wins ties. */
export function evaluateRobots(file: RobotsFile, agent: string, pathWithQuery: string): RobotsEvaluation {
  const wanted = agent.toLowerCase();
  const path = pathWithQuery.startsWith('/') ? pathWithQuery : `/${pathWithQuery}`;
  const matchingAgents = file.groups.filter((group) => group.userAgents.some((ua) => ua === wanted));
  const starAgents = file.groups.filter((group) => group.userAgents.includes('*'));
  const chosen = matchingAgents.length > 0 ? matchingAgents : starAgents;
  const matchedAgent = matchingAgents.length > 0 ? wanted : starAgents.length > 0 ? '*' : null;
  if (chosen.length === 0) return { allowed: true, matchedRule: null, matchedAgent: null };

  let best: { allow: boolean; pattern: string; length: number } | null = null;
  for (const group of chosen) {
    for (const rule of group.rules) {
      let matches = false;
      try {
        matches = patternToRegex(rule.pattern).test(path);
      } catch {
        matches = false;
      }
      if (!matches) continue;
      const candidate = { allow: rule.allow, pattern: rule.pattern, length: rule.pattern.length };
      if (
        !best ||
        candidate.length > best.length ||
        (candidate.length === best.length && candidate.allow && !best.allow)
      ) {
        best = candidate;
      }
    }
  }
  if (!best) return { allowed: true, matchedRule: null, matchedAgent };
  return { allowed: best.allow, matchedRule: best.pattern, matchedAgent };
}
