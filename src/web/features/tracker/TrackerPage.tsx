// #/tracker (spec §9.5): the crew's shared Ikon day tracker. Link-only, no login: anyone with the link can edit;
// a saved edit confirms in the page notice with Undo, and every change lands in "Recent changes" with an Undo.
// Section order: days (grid from 900 px, list below), days left + save thresholds, bookings, crew, recent changes.
// With no crew yet, the crew form comes first.
import { useEffect } from 'preact/hooks';
import { localDate } from '../../../shared/time.ts';
import { me, setMe } from '../../data/settings.ts';
import { serverNow } from '../../data/snapshot.ts';
import {
  dismissNotice,
  people,
  trackerError,
  trackerLoaded,
  trackerNotice,
  trackerSaving,
  trackerServerTime,
  undoChange,
  watchTracker,
} from '../../data/tracker.ts';
import { ADD_ME, ADD_ME_LABEL, goAddMe } from '../../lib/add-me.ts';
import { clock } from '../../lib/format.ts';
import { Countdown } from '../../ui/Countdown.tsx';
import { Section } from '../../ui/Section.tsx';
import { Glyph } from '../../ui/StatusChip.tsx';
import type { Tone } from '../../ui/status.ts';
import { AuditLog } from './AuditLog.tsx';
import { Bookings } from './Bookings.tsx';
import { DayList } from './DayList.tsx';
import { DayPicker } from './DayPicker.tsx';
import { Grid } from './Grid.tsx';
import { People } from './People.tsx';
import { Summary } from './Summary.tsx';
import './tracker.css';

function SyncLine() {
  let tone: Tone = 'ok';
  let word: string;
  if (trackerSaving.value) {
    tone = 'warn';
    word = 'Saving…';
  } else if (trackerError.value) {
    tone = 'bad';
    word = trackerLoaded.value ? `Can't sync (${trackerError.value}) – showing last data` : "Can't load the tracker";
  } else if (!trackerLoaded.value) {
    tone = 'off';
    word = 'Loading…';
  } else {
    const at = trackerServerTime.value;
    word = at > 0 ? `Synced ${clock(at)}` : 'Synced';
  }
  return (
    <p class={`trk-sync trk-tone-${tone}`} data-testid="tracker-sync" role="status">
      <Glyph tone={tone} />
      <span>{word}</span>
    </p>
  );
}

/** "I am" (utahsnow.me): drives "As me" on the pick card. */
function IAm() {
  const id = me.value;
  const list = people.value;
  if (list.length === 0) return null;
  const value = id === null ? '' : id === '' ? '-' : id;
  return (
    <label class="field trk-iam" data-testid="tracker-iam">
      <span class="field-label">I am</span>
      <select
        value={value}
        onChange={(e) => {
          const v = e.currentTarget.value;
          if (v === ADD_ME) goAddMe(e.currentTarget, value);
          else setMe(v === '-' ? '' : v || null);
        }}
      >
        <option value="">Not set (ask me)</option>
        <option value="-">Skip (crew only)</option>
        {list.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
        <option value={ADD_ME}>{ADD_ME_LABEL}</option>
      </select>
    </label>
  );
}

const NOTICE_TONE: Record<'ok' | 'warn' | 'bad', Tone> = { ok: 'ok', warn: 'warn', bad: 'bad' };

/** Inline result of the last change: saved (with Undo), cap reached, rate limit, conflict, server warnings. */
function Notice() {
  const n = trackerNotice.value;
  if (!n) return null;
  const { undo } = n;
  return (
    <div
      key={n.text}
      class={`trk-notice trk-notice-${n.tone}`}
      data-testid="tracker-notice"
      role={n.tone === 'bad' ? 'alert' : 'status'}
    >
      <Glyph tone={NOTICE_TONE[n.tone]} />
      <p>{n.text}</p>
      {undo !== undefined ? (
        <button
          type="button"
          class="btn"
          onClick={() => {
            dismissNotice();
            void undoChange(undo);
          }}
        >
          Undo
        </button>
      ) : null}
      <button type="button" class="btn-icon" aria-label="Dismiss" onClick={dismissNotice}>
        ×
      </button>
    </div>
  );
}

export function TrackerPage() {
  useEffect(() => watchTracker(), []);
  const empty = people.value.length === 0;
  const crew = (
    <Section testid="tracker-people" index={empty ? '01' : '04'} title="Crew">
      <People />
    </Section>
  );
  return (
    <div class="tracker" data-testid="tracker">
      <div class="trk-head">
        <div>
          <h1 class="page-title">Day tracker</h1>
          <Countdown today={localDate(serverNow.value)} />
          <p class="trk-lede">Shared by link: anyone with it can edit. Every change can be undone below.</p>
          <SyncLine />
        </div>
        <IAm />
      </div>
      {empty ? (
        <>
          {crew}
          <p class="trk-empty">Add the crew to start recording ski days, Ikon caps and bookings.</p>
        </>
      ) : (
        <>
          <Section testid="tracker-days" index="01" title="Ski days" sub="Tap a day to set or clear a resort">
            <Grid />
            <DayList />
          </Section>
          <Section testid="tracker-summary" index="02" title="Days left" sub="Number = snow worth a capped day">
            <Summary />
          </Section>
          <Section testid="tracker-bookings" index="03" title="Bookings">
            <Bookings />
          </Section>
          {crew}
        </>
      )}
      <Section testid="tracker-audit" index={empty ? '02' : '05'} title="Recent changes">
        <AuditLog />
      </Section>
      <Notice />
      <DayPicker />
    </div>
  );
}
