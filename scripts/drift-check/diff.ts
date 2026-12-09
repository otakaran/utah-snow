// Pure core of the daily watch (scripts/drift-check.ts): per-site set diffs, the site status, the observation body
// and the markdown report. No I/O. A difference between a page and config is a note (a new upstream cam, or a
// configured one the page dropped, which the site already shows offline); what the watch sent to the site to
// adopt is `healed`; `needs-code` is a page that answered without any of the values the check expects (a shape
// change), a check that threw, or a UDOT id that now shows another camera (udot.ts).
import type { Observation, WatchStatus } from '../../src/shared/types.ts';

/** One comparison of what config/ expects with what the live page shows. */
export interface SetCheck {
  what: string; // 'HDRelay player GUIDs'
  expected: readonly string[];
  live: readonly string[];
  /** The page shows only part of the registry (UDOT): values in config but not on the page are fine. */
  subset?: boolean;
  /** An empty page side is not a shape change (free text, like the stake's clear times). */
  mayBeEmpty?: boolean;
  /** Printed after a value: its cam id, YouTube title or UDOT alt text. */
  labels?: Readonly<Record<string, string>>;
}

export interface SiteResult {
  site: string; // also the watch key in /api/health (<= 40 chars)
  url: string;
  /** The host blocked or failed the runner: nothing was compared and nothing is sent for it. */
  unreachable?: string;
  checks: SetCheck[];
  /** The page answered but yielded none of the expected values, or the check threw. */
  needsCode: string[];
  /** What the observation sent to the site adopts. */
  healed: string[];
  /** Differences worth a look: new or dropped upstream cams, a moved UDOT id. Nothing broken. */
  notes: string[];
  /** Plain facts (counts, known aliases); never change the status. */
  info: string[];
  /** This site's share of the observation body. */
  observe?: Omit<Observation, 'v' | 'watch'>;
}

export const newSite = (site: string, url: string): SiteResult => ({
  site,
  url,
  checks: [],
  needsCode: [],
  healed: [],
  notes: [],
  info: [],
});

export function diffSet(c: SetCheck): { missing: string[]; extra: string[] } {
  const expected = new Set(c.expected);
  const live = new Set(c.live);
  return {
    missing: c.subset ? [] : [...expected].filter((v) => !live.has(v)).sort(),
    extra: [...live].filter((v) => !expected.has(v)).sort(),
  };
}

/** A check whose page side is empty although config expects values. */
const empty = (c: SetCheck): boolean => !c.mayBeEmpty && c.expected.length > 0 && c.live.length === 0;

/**
 * The page changed shape: every check that expects values found none. One empty kind among others (Snowbasin
 * dropping both Prism cams) is a resort removing cams, which the set diff lists as a note.
 */
export const shapeChanged = (r: SiteResult): boolean => {
  const judged = r.checks.filter((c) => !c.mayBeEmpty && c.expected.length > 0);
  return judged.length > 0 && judged.every(empty);
};

export function siteStatus(r: SiteResult): WatchStatus {
  if (r.unreachable) return 'unreachable';
  if (r.needsCode.length > 0 || shapeChanged(r)) return 'needs-code';
  if (r.healed.length > 0) return 'healed';
  const diff = r.checks.some((c) => {
    const d = diffSet(c);
    return d.missing.length + d.extra.length > 0;
  });
  return diff || r.notes.length > 0 ? 'note' : 'ok';
}

const show = (c: SetCheck, v: string): string => {
  const label = c.labels?.[v];
  return label ? `\`${v}\` (${label})` : `\`${v}\``;
};

function checkLines(c: SetCheck): string[] {
  if (empty(c)) return [`- ${c.what}: **the page answered with none of the ${c.expected.length} in config**`];
  if (c.live.length === 0 && (c.subset || c.expected.length === 0)) return [];
  const { missing, extra } = diffSet(c);
  const live = new Set(c.live).size;
  const expected = new Set(c.expected).size;
  const head = c.subset
    ? `${live} on the page, ${live - extra.length} of them in config`
    : `${expected - missing.length} of ${expected} match`;
  const lines = [`- ${c.what}: ${head}`];
  if (extra.length > 0) {
    lines.push(`  - new upstream, nothing broken: ${extra.map((v) => show(c, v)).join(', ')}`);
  }
  if (missing.length > 0) {
    lines.push(
      `  - configured, gone from the page (the site shows it offline): ${missing.map((v) => show(c, v)).join(', ')}`,
    );
  }
  return lines;
}

function siteLines(r: SiteResult): string[] {
  const status = siteStatus(r);
  const lines = ['', `## ${r.site}: ${status}${r.unreachable ? ` (${r.unreachable})` : ''}`, '', `<${r.url}>`];
  if (r.unreachable) return lines;
  lines.push('');
  for (const p of r.needsCode) lines.push(`- **${p}**`);
  for (const h of r.healed) lines.push(`- healed: ${h}`);
  for (const c of r.checks) lines.push(...checkLines(c));
  for (const n of r.notes) lines.push(`- note: ${n}`);
  for (const i of r.info) lines.push(`- ${i}`);
  return lines;
}

/** The observation body: every reached site's share plus every site's status. */
export function observationOf(results: readonly SiteResult[]): Observation {
  const body: Observation = { v: 1, watch: {} };
  for (const r of results) {
    (body.watch as Record<string, WatchStatus>)[r.site] = siteStatus(r);
    if (r.unreachable || !r.observe) continue;
    if (r.observe.yt) body.yt = { ...body.yt, ...r.observe.yt };
    if (r.observe.dvSoldOut) body.dvSoldOut = r.observe.dvSoldOut;
  }
  return body;
}

/** The markdown report: one headline, then each site with its status. */
export function renderReport(results: readonly SiteResult[], checkedAt: string): string {
  const by = (s: WatchStatus) => results.filter((r) => siteStatus(r) === s).map((r) => r.site);
  const code = by('needs-code');
  const healed = by('healed');
  const head =
    code.length > 0 ? `needs code at ${code.join(', ')}` : healed.length > 0 ? `healed ${healed.join(', ')}` : 'ok';
  const lines = [`# Watch: ${head}`, '', `Checked ${checkedAt}: resort pages vs what the site serves and config.`];
  const down = by('unreachable');
  if (down.length > 0) lines.push(`Unreachable from this runner (nothing sent for them): ${down.join(', ')}.`);
  for (const r of results) lines.push(...siteLines(r));
  return `${lines.join('\n')}\n`;
}
