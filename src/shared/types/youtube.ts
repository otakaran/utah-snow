// Row `yt:state` (spec §6.1), written by the youtube job. Imported through src/shared/types.ts, never directly.
// Times are epoch ms.
import type { CHANNELS } from '../../../config/youtube.ts';

export type YtChannel = keyof typeof CHANNELS;
export type YtStatus = 'live' | 'offline' | 'unknown';
export type YtSource = 'api' | 'camstreamer' | 'seed' | 'etag' | 'page'; // page: the resort's webcam page (obs:yt)

export interface YtSlotState {
  videoId: string | null;
  status: YtStatus;
  title: string | null;
  actualStartTime: string | null; // ISO, from the Data API
  thumbKind: 'live' | 'custom';
  maxres: boolean | null; // maxresdefault_live HEAD (keyed only): a live frame is there; null = never checked
  maxresAt?: number | null; // when that HEAD last answered; re-asked daily
  lastLiveAt: number | null;
  deadSince: number | null;
  apiAt: number | null; // last Data API classification
  source: YtSource; // the signal behind `status`
  etag: string | null; // hqdefault_live ETag of `videoId`; resets when the ID changes
  etagAt: number | null;
  csMisses: number; // consecutive CamStreamer "not live" answers
  seed?: string | null; // the config seed this slot was last reconciled with (state.ts readState)
  observed?: string | null; // the page-observed id this slot last adopted (youtube/observed.ts); its channel is trusted
}
export interface YtSeen {
  channel: YtChannel;
  title: string;
  live: boolean;
  checkedAt: number;
}
export interface YtUnmapped {
  videoId: string;
  channel: YtChannel;
  title: string;
}
export interface YtState {
  v: 1;
  mode: 'api' | 'keyless';
  at: number; // job time
  slots: Record<string, YtSlotState>; // by cam id
  seen: Record<string, YtSeen>; // by video id; pruned to 30 days (Developer Policies III.E.4)
  unmapped: YtUnmapped[];
  lastDiscovery: Partial<Record<YtChannel, number>>;
  retries: Partial<Record<YtChannel, number>>;
  etagCursor: number;
  unitsTick: number; // Data API units this run spent; the dispatcher adds them to counter yt:units:{PT date}
}
