// App shell (spec §8.1): Header, route outlet, Footer; the #/wall route renders full-bleed without them (§8.4).
// Header order: brand, Denver date + clock, global freshness badge (tap: every source with its age; a short word
// under 600 px), base chip, "I am" chip, then units + theme (inside the ⋯ popover under 600 px), and the nav row.
// Under 600 px the row is a grid (ui/shell/header.css): one fixed first row, the "I am" chip alone below it.
// Wall leaves the nav below WALL_MIN_WIDTH, 1280 px (smaller screens open it from Settings → Wall defaults).

import type { ComponentChildren } from 'preact';
import { useErrorBoundary } from 'preact/hooks';
import { ageMin, type Badge, badge, freshLabel } from '../shared/freshness.ts';
import { formatLocalDate } from '../shared/time.ts';
import { CLIENT_BUILD, globalFresh, sources } from './data/health.ts';
import { firstLoadFailed, offline, serverNow, snapshot, snapshotError } from './data/snapshot.ts';
import { Briefing } from './features/briefing/index.ts';
import { CamsPage } from './features/cams/index.ts';
import { flagPick } from './features/pick-card/index.ts';
import { Resort } from './features/resort/index.ts';
import { BaseChip, IAmChip, Settings, ThemeToggle, UnitsToggle } from './features/settings/index.ts';
import { TrackerPage } from './features/tracker/index.ts';
import { Wall } from './features/wall/index.ts';
import { WeatherPage } from './features/weather/index.ts';
import { clock, clockRel, tzAbbr } from './lib/format.ts';
import { type Route, type RouteName, route } from './router.ts';
import { Attribution } from './ui/Attribution.tsx';
import { FreshnessBadge } from './ui/FreshnessBadge.tsx';
import { Icon } from './ui/Icon.tsx';
import { SourceList, type SourceRow } from './ui/SourceList.tsx';

const NAV: { href: string; label: string; name: RouteName; wide?: true }[] = [
  { href: '#/', label: 'Briefing', name: 'briefing' },
  { href: '#/weather', label: 'Weather', name: 'weather' },
  { href: '#/cams', label: 'Cams', name: 'cams' },
  { href: '#/tracker', label: 'Tracker', name: 'tracker' },
  { href: '#/settings', label: 'Settings', name: 'settings' },
  { href: '#/wall', label: 'Wall', name: 'wall', wide: true },
];
const RANK: Record<Badge, number> = { red: 0, amber: 1, green: 2, grey: 3 };

/**
 * The header badge agrees with the banner under it: offline it says so (the sources may be fine, this phone is not),
 * a failed first load is red, and with no snapshot yet it never says OK. Otherwise the critical sources' summary.
 */
function headerFresh(): { badge: Badge; long: string; short: string } {
  if (offline.value) return { badge: 'amber', long: 'Offline', short: 'Offline' };
  if (firstLoadFailed.value) return { badge: 'red', long: "Can't load", short: 'Down' };
  if (snapshot.value === null) return { badge: 'grey', ...freshLabel(null) };
  const g = globalFresh.value;
  return { badge: g?.badge ?? 'grey', ...freshLabel(g) };
}

function GlobalFreshness({ now }: { now: number }) {
  const { badge: tone, long: label, short } = headerFresh();
  const rows: SourceRow[] = sources.value
    .map((m) => ({ id: m.source, badge: badge(m, now), age: ageMin(m, now), error: m.error, via: m.via }))
    .sort((a, b) => RANK[a.badge] - RANK[b.badge] || (a.id < b.id ? -1 : 1));
  return (
    <>
      <button
        type="button"
        class="hdr-fresh"
        popovertarget="fresh-pop"
        data-testid="global-fresh"
        aria-label={`${label}: list every source`}
      >
        {/* The words fit the boxes shell/header.css reserves ('2 down' on a phone), so the header never reflows. */}
        <FreshnessBadge badge={tone} label={label} short={short} />
      </button>
      <div id="fresh-pop" popover="auto" class="pop">
        <p class="pop-title">Sources · worst first</p>
        <SourceList rows={rows} />
      </div>
    </>
  );
}

function Header({ current, now }: { current: RouteName; now: number }) {
  return (
    <header class="app-header">
      <div class="hdr-row">
        <a class="app-brand" href="#/" aria-label="Utah Snow, briefing">
          <Icon name="mountain" size={24} />
          <span class="brand-word">
            <b>Utah</b> Snow
          </span>
        </a>
        <p class="app-clock" data-testid="header-clock">
          <span class="clock-time num">{clock(now)}</span>
          <span class="clock-date">
            <span class="clock-wd">{formatLocalDate(now, 'weekday')}, </span>
            {formatLocalDate(now, 'md')}
            <span class="clock-tz"> · {tzAbbr(now)}</span>
          </span>
        </p>
        <GlobalFreshness now={now} />
        <BaseChip />
        <IAmChip />
        <button type="button" class="hdr-more btn-icon" popovertarget="hdr-menu" aria-label="Units and theme">
          <Icon name="more" />
        </button>
        <div id="hdr-menu" popover="auto" class="hdr-menu">
          <UnitsToggle />
          <ThemeToggle />
        </div>
      </div>
      <nav class="app-nav" aria-label="Main">
        {NAV.map((n) => (
          <a
            key={n.name}
            href={n.href}
            class={n.wide ? 'nav-wide' : undefined}
            aria-current={n.name === current ? 'page' : undefined}
          >
            {n.label}
          </a>
        ))}
      </nav>
    </header>
  );
}

/** Offline (with the day of the data shown), or a first load that failed (a 5xx with nothing cached). */
function DataBanner({ now }: { now: number }) {
  const snap = snapshot.value;
  if (offline.value) {
    return (
      <p class="app-banner" role="status">
        {snap ? `Offline – showing data from ${clockRel(snap.generatedAt, now)}` : 'Offline – no data yet'}
      </p>
    );
  }
  if (!firstLoadFailed.value) return null;
  return (
    <p class="app-banner" role="status">
      Can't reach the data ({snapshotError.value}) – retrying
    </p>
  );
}

/** Keeps a crash inside one page from blanking the whole app; keyed per route so navigating resets it. */
function RouteBoundary({ children }: { children: ComponentChildren }) {
  const [error] = useErrorBoundary((err: unknown) => console.error('route render failed', err));
  if (!error) return <>{children}</>;
  return (
    <section class="stub" data-testid="route-error" role="alert" aria-labelledby="route-error-title">
      <p class="stub-kicker">Something broke</p>
      <h1 id="route-error-title">This page hit an error</h1>
      <p>{error instanceof Error ? error.message : String(error)}</p>
      <button type="button" class="btn" onClick={() => location.reload()}>
        Reload
      </button>
    </section>
  );
}

function Outlet({ r }: { r: Route }) {
  switch (r.name) {
    case 'briefing':
      return <Briefing />;
    case 'settings':
      return <Settings />;
    case 'resort':
      return <Resort id={r.id} />;
    case 'weather':
      return <WeatherPage resort={r.resort} />;
    case 'cams': // ★ on the crew pick's cams, as on the briefing and resort pages
      return <CamsPage pick={flagPick.value?.pick ?? null} />;
    case 'tracker':
      return <TrackerPage />;
    case 'wall':
      return <Wall params={r.params} />;
  }
}

// A '#main' link would be read as a route, so the skip control focuses <main> directly.
function skipToMain() {
  document.getElementById('main')?.focus();
}

export function App() {
  const r = route.value;
  const now = serverNow.value;
  if (r.name === 'wall') {
    // The TV wall is full-bleed: no header, banner or footer (its sidebar shows the clock and freshness).
    return (
      <main id="main" class="wall-main" tabIndex={-1}>
        <RouteBoundary key="wall">
          <Outlet r={r} />
        </RouteBoundary>
      </main>
    );
  }
  return (
    <>
      <button type="button" class="skip-link" onClick={skipToMain}>
        Skip to content
      </button>
      <Header current={r.name} now={now} />
      <DataBanner now={now} />
      <main id="main" class="app-main" tabIndex={-1}>
        <RouteBoundary key={r.name === 'resort' ? `resort:${r.id}` : r.name}>
          <Outlet r={r} />
        </RouteBoundary>
      </main>
      <footer class="app-footer" data-testid="footer">
        <Attribution build={CLIENT_BUILD} />
      </footer>
    </>
  );
}
