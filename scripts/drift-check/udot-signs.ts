// (f) UDOT message signs: the keyless MessageSigns list (3 pages of 100) vs config/roads.ts SIGN_NAMES. UDOT
// re-issues every sign id at times (after Nov 5 2026: 6019 became 6587) but keeps the names, and the roads parse
// matches rows by name, so a configured name missing from a complete list is a note (/api/health warns with
// udot-signs:missing too), and none of them found is a shape change. A short or refused pull (the list answers 403
// to some networks) is unreachable.
import { SIGN_NAMES } from '../../config/roads.ts';
import { newSite, type SiteResult } from './diff.ts';
import { get } from './http.ts';

const LIST = 'https://www.udottraffic.utah.gov/List/GetData/MessageSigns';
const PAGE = 100;
const PAGES = 3;

const listUrl = (start: number): string => {
  const q = { draw: 1, columns: [{ data: null, name: '' }], order: [], start, length: PAGE, search: { value: '' } };
  return `${LIST}?query=${encodeURIComponent(JSON.stringify(q))}&lang=en`;
};

export interface SignRow {
  id: string;
  name: string;
}

const words = (s: string): Set<string> =>
  new Set(
    s
      .toLowerCase()
      .split(/[^a-z0-9.-]+/)
      .filter((w) => w.length > 1),
  );

/** Up to three live names sharing the most words with `name` (at least two). */
export function nearestNames(name: string, rows: readonly SignRow[]): string[] {
  const want = words(name);
  return rows
    .map((r) => ({ r, n: [...words(r.name)].filter((w) => want.has(w)).length }))
    .filter((x) => x.n >= 2)
    .sort((a, b) => b.n - a.n)
    .slice(0, 3)
    .map((x) => `"${x.r.name}" (${x.r.id})`);
}

/** Configured names missing from a complete list, and the alias -> live id notes. */
export function signNameDiff(rows: readonly SignRow[]): { missing: string[]; moved: string[] } {
  const byName = new Map(rows.map((r) => [r.name, r.id]));
  const missing: string[] = [];
  const moved: string[] = [];
  for (const [alias, name] of Object.entries(SIGN_NAMES)) {
    const id = byName.get(name);
    if (id === undefined) {
      const near = nearestNames(name, rows);
      missing.push(`sign ${alias} "${name}" is not in the list${near.length ? `; nearest: ${near.join(', ')}` : ''}`);
    } else if (id !== alias) moved.push(`${alias}→${id}`);
  }
  return { missing, moved };
}

export async function checkUdotSigns(): Promise<SiteResult> {
  const r = newSite('UDOT message signs', LIST);
  const got = await Promise.all(
    Array.from({ length: PAGES }, (_, i) => get(listUrl(i * PAGE), { accept: 'application/json' })),
  );
  const rows = new Map<string, SignRow>();
  let total = 0;
  for (const g of got) {
    if (!g.ok) {
      r.unreachable = g.reason;
      return r;
    }
    let page: { recordsTotal?: unknown; data?: { DT_RowId?: unknown; name?: unknown }[] };
    try {
      page = JSON.parse(g.text);
    } catch {
      r.unreachable = 'the list answered with a body that is not JSON';
      return r;
    }
    total = Number(page.recordsTotal) || total;
    for (const o of page.data ?? [])
      rows.set(String(o.DT_RowId), { id: String(o.DT_RowId), name: String(o.name ?? '') });
  }
  if (total === 0 || rows.size < total) {
    r.unreachable = `incomplete list: ${rows.size} of ${total} signs in ${PAGES} pages`;
    return r;
  }
  const { missing, moved } = signNameDiff([...rows.values()]);
  const names = Object.keys(SIGN_NAMES).length;
  if (missing.length === names) r.needsCode.push(`none of the ${names} configured sign names is in the list`);
  else r.notes.push(...missing);
  r.info.push(`${names - missing.length} of ${names} configured sign names found in ${total} signs`);
  if (moved.length) r.info.push(`re-issued ids (alias→live): ${moved.join(', ')}`);
  return r;
}
