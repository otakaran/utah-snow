// Daily watch (spec §11; .github/workflows/watch.yml, `pnpm drift`): `node scripts/drift-check.ts [--heal]`.
// Scrapes the resort and UDOT webcam pages and Deer Valley's sold-out banner with plain fetch and regexes (no DOM
// parser), judges the YouTube pages against what the live site serves (/api/cams) and the rest against config, and
// prints a markdown report plus the observation it would send. With --heal (PROBE_KEY in the environment) it POSTs
// that observation to /api/debug/observe, so the site adopts what the pages show (drift-check/diff.ts has the
// statuses). Nothing here is drift any more: the exit code is 0, or 2 for a script error (a bad or rejected POST).
import { SITE } from '../config/site.ts';
import { OBS_MAX_BYTES, observationError } from '../src/shared/observe.ts';
import { isoUtc } from '../src/shared/time.ts';
import { checkAlta } from './drift-check/alta.ts';
import { newSite, observationOf, renderReport, type SiteResult } from './drift-check/diff.ts';
import { checkDvSoldOut } from './drift-check/dv-sold-out.ts';
import { checkHdrelay } from './drift-check/hdrelay.ts';
import { checkSnowbasin } from './drift-check/snowbasin.ts';
import { checkSnowbird } from './drift-check/snowbird.ts';
import { checkUdot } from './drift-check/udot.ts';
import { checkUdotSigns } from './drift-check/udot-signs.ts';
import { checkYoutube, servedCams } from './drift-check/youtube.ts';

const heal = process.argv.includes('--heal');
const served = await servedCams();

const SITES: [string, () => Promise<SiteResult>][] = [
  ['Alta', checkAlta],
  ['Snowbird', checkSnowbird],
  ['Snowbasin', checkSnowbasin],
  ['Solitude', () => checkYoutube('solitude', served)],
  ['Brighton', () => checkYoutube('brighton', served)],
  ['Deer Valley', () => checkYoutube('deer-valley', served)],
  ['UDOT Cottonwood Canyons', checkUdot],
  ['UDOT message signs', checkUdotSigns],
  ['HDRelay players', checkHdrelay],
  ['Deer Valley sold-out banner', checkDvSoldOut],
];

// Network failures are handled per request; a throw here is a bug or an unexpected page: that site needs code.
const results = await Promise.all(
  SITES.map(async ([site, check]) => {
    try {
      return await check();
    } catch (err) {
      const r = newSite(site, '(check crashed)');
      r.needsCode.push(`the check threw: ${err instanceof Error ? err.message : String(err)}`);
      return r;
    }
  }),
);

function fail(message: string): never {
  process.stderr.write(`watch: ${message}\n`);
  process.exit(2);
}

const body = observationOf(results);
const text = JSON.stringify(body);
const invalid = observationError(body);
if (invalid) fail(`the observation is invalid: ${invalid}`);
if (new TextEncoder().encode(text).byteLength > OBS_MAX_BYTES) fail(`the observation is over ${OBS_MAX_BYTES} bytes`);

process.stdout.write(renderReport(results, isoUtc(Date.now())));
process.stdout.write(`\n## Observation${heal ? '' : ' (dry run: --heal posts it)'}\n\n\`\`\`json\n${text}\n\`\`\`\n`);

if (heal) {
  const key = process.env.PROBE_KEY;
  if (!key) fail('--heal needs PROBE_KEY in the environment');
  const res = await fetch(`${SITE.origin}/api/debug/observe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Probe-Key': key },
    body: text,
    signal: AbortSignal.timeout(30_000),
  }).catch((err: unknown) => fail(`POST failed: ${err instanceof Error ? err.message : String(err)}`));
  const answer = await res.text();
  if (!res.ok) fail(`POST /api/debug/observe answered HTTP ${res.status}: ${answer.slice(0, 500)}`);
  process.stdout.write(`\nPosted: ${answer.slice(0, 500)}\n`);
}
