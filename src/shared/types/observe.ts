// What the daily watch (scripts/drift-check.ts --heal) observes on pages the Worker cannot read, and how it is stored
// (POST /api/debug/observe -> source_state rows obs:yt, obs:dv-sold-out, obs:watch). Validation: shared/observe.ts.
import type { YtChannel } from './youtube.ts';

export type WatchStatus = 'ok' | 'healed' | 'note' | 'unreachable' | 'needs-code';

/** A YouTube video a resort's own webcam page embeds. */
export interface ObsVideo {
  id: string;
  title: string;
}

/** The POST body. An absent field leaves its stored row untouched; `dvSoldOut: []` means the banner is gone. */
export interface Observation {
  v: 1;
  yt?: Partial<Record<YtChannel, ObsVideo[]>>;
  dvSoldOut?: string[];
  watch?: Record<string, WatchStatus>;
}

/** Row obs:yt: one entry per resort, each stamped when its page was last read (a page can fail on its own). */
export type ObsYtRow = Partial<Record<YtChannel, { observedAt: string; videos: ObsVideo[] }>>;

/** Row obs:dv-sold-out, served in the snapshot as `dvSoldOut`. */
export interface DvSoldOutObs {
  observedAt: string; // ISO
  spans: string[]; // 'YYYY-MM-DD..YYYY-MM-DD'
}

/** Row obs:watch, served by /api/health as `watch`. */
export interface WatchObs {
  observedAt: string; // ISO
  sites: Record<string, WatchStatus>;
}
