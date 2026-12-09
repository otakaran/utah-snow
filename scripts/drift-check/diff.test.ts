import { describe, expect, it } from 'vitest';
import { observationError } from '../../src/shared/observe.ts';
import { diffSet, newSite, observationOf, renderReport, type SiteResult, siteStatus } from './diff.ts';

const AT = '2026-12-09T15:17:00.000Z';

function site(name: string, patch: Partial<SiteResult> = {}): SiteResult {
  return { ...newSite(name, `https://${name.toLowerCase()}.example/`), ...patch };
}

describe('diffSet', () => {
  it('lists both sides, deduplicated and sorted; subset ignores config-only values', () => {
    const c = { what: 'ids', expected: ['a', 'b', 'c'], live: ['c', 'd', 'c', 'a'] };
    expect(diffSet(c)).toEqual({ missing: ['b'], extra: ['d'] });
    expect(diffSet({ ...c, subset: true })).toEqual({ missing: [], extra: ['d'] });
  });
});

describe('siteStatus', () => {
  it('a new upstream cam or a configured one gone from the page is a note, never a failure', () => {
    // issue #6: Snowbasin added HDRelay player 64d11bfc3523045919f02c59; nothing on the site was broken
    const guid = (live: string[]) => site('Snowbasin', { checks: [{ what: 'GUIDs', expected: ['a1'], live }] });
    expect(siteStatus(guid(['a1']))).toBe('ok');
    expect(siteStatus(guid(['a1', '64d11bfc3523045919f02c59']))).toBe('note');
    expect(siteStatus(guid(['64d11bfc3523045919f02c59']))).toBe('note');
    expect(siteStatus(site('UDOT', { notes: ['aliases'] }))).toBe('note');
  });

  it('needs code only when the page yields none of the expected values, or a check threw', () => {
    const guids = { what: 'GUIDs', expected: ['a1'], live: [] };
    expect(siteStatus(site('Snowbasin', { checks: [guids] }))).toBe('needs-code');
    // one kind gone while another still matches: the resort removed cams (a note)
    const prism = { what: 'Prism', expected: ['65', '66'], live: [] };
    expect(siteStatus(site('Snowbasin', { checks: [{ ...guids, live: ['a1'] }, prism] }))).toBe('note');
    const clears = { what: 'clear times', expected: ['04:00'], live: [], mayBeEmpty: true };
    expect(siteStatus(site('Alta', { checks: [clears] }))).toBe('note');
    expect(siteStatus(site('Alta', { needsCode: ['the check threw: boom'] }))).toBe('needs-code');
  });

  it('unreachable outranks everything; healed outranks notes', () => {
    expect(siteStatus(site('Brighton', { unreachable: 'HTTP 403', needsCode: ['x'] }))).toBe('unreachable');
    expect(siteStatus(site('Solitude', { healed: ['sent'], notes: ['n'] }))).toBe('healed');
  });
});

describe('observationOf and renderReport', () => {
  const solitude = site('Solitude', {
    healed: ['solitude-summit-express: sent `Yblyfl97Mhc`'],
    observe: { yt: { solitude: [{ id: 'Yblyfl97Mhc', title: 'Summit Express Lift Line' }] } },
  });
  const brighton = site('Brighton', { unreachable: 'HTTP 403, bot challenge', observe: { yt: { brighton: [] } } });
  const dv = site('Deer Valley sold-out banner', { observe: { dvSoldOut: [] } });

  it('sends every reached site share and every status, nothing for an unreachable page', () => {
    const body = observationOf([solitude, brighton, dv]);
    expect(body).toEqual({
      v: 1,
      yt: { solitude: [{ id: 'Yblyfl97Mhc', title: 'Summit Express Lift Line' }] },
      dvSoldOut: [],
      watch: { Solitude: 'healed', Brighton: 'unreachable', 'Deer Valley sold-out banner': 'ok' },
    });
    expect(observationError(body)).toBeNull();
  });

  it('heads the report with what needs code, else what was healed', () => {
    const md = renderReport([solitude, brighton, dv], AT);
    expect(md.split('\n')[0]).toBe('# Watch: healed Solitude');
    expect(md).toContain('## Brighton: unreachable (HTTP 403, bot challenge)');
    expect(md).toContain('- healed: solitude-summit-express: sent `Yblyfl97Mhc`');
    const code = renderReport([site('Alta', { needsCode: ['mountainCams not found'] })], AT);
    expect(code.split('\n')[0]).toBe('# Watch: needs code at Alta');
    expect(code).toContain('- **mountainCams not found**');
  });
});
