// The tile's tap target (split from ../CamTile.tsx): the still as a plain <img> (no crossorigin; UDOT, Alta, Ski Utah
// and Snowbasin hosts send no ACAO), an empty plate while nothing loaded (blank while a lazy tile waits to near the
// screen; "No preview" for a YouTube cam without a usable thumbnail), and the "▶ Watch live" hint when a tap plays.
// A live stream with no picture (behind a static channel poster, which is never shown as if it were a frame, or a
// still that failed to load) gets a play face instead: the tile still says what a tap does.
import { Icon } from '../../../ui/Icon.tsx';
import { NOTE } from '../notes.ts';
import type { Still } from '../use-still.ts';

interface Props {
  title: string;
  age: string;
  still: Still;
  playable: boolean;
  /** Data saver holds a heavy still until the first tap. */
  deferred: boolean;
  eager: boolean;
  hint: string | null;
  /** A stream to play and no picture (none to date, or it failed to load): the play face replaces the empty plate
   * and the corner hint. */
  liveFace: boolean;
  onTap: () => void;
}

function Empty({ still, deferred }: { still: Still; deferred: boolean }) {
  if (deferred && !still.src) return <span class="cam-empty">{NOTE.tapToLoad}</span>;
  if (still.pending) return <span class="cam-empty" />;
  return <span class="cam-empty">{still.broken ? 'No picture' : still.src ? '' : 'No preview'}</span>;
}

export function StillButton({ title, age, still, playable, deferred, eager, hint, liveFace, onTap }: Props) {
  const face = liveFace && (!still.src || still.broken);
  return (
    <button
      type="button"
      class="cam-hit"
      onClick={onTap}
      aria-label={playable ? `Play ${title} live` : `Enlarge ${title}`}
    >
      {still.src && !still.broken ? (
        <img
          class="cam-img"
          src={still.src}
          alt={`${title} webcam, ${age}`}
          decoding="async"
          loading={eager ? 'eager' : 'lazy'}
          referrerpolicy="no-referrer"
          onLoad={still.onLoad}
          onError={still.onError}
        />
      ) : face ? (
        <span class="cam-empty cam-face" data-testid="cam-face">
          <span class="cam-face-disc">
            <Icon name="play" size={16} />
          </span>
          <span class="cam-face-word">Watch live</span>
        </span>
      ) : (
        <Empty still={still} deferred={deferred} />
      )}
      {hint && !face ? (
        <span class="cam-play">
          <Icon name="play" size={14} />
          <span class="cam-play-word">{hint}</span>
        </span>
      ) : null}
    </button>
  );
}
