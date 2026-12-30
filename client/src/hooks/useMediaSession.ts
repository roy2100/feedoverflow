import { read, shallowEqual, type Context, type MaybeReactive } from 'underreact';

// Artwork for the OS media controls. Without an explicit list the lock screen
// falls back to the PWA icon on iOS and to nothing at all on some Android
// browsers, so pin the app icons ourselves. Feeds carry no cover art in the DB,
// so this is the app icon, not the podcast's.
const ARTWORK: MediaImage[] = [
  { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
  { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
];

// The app's own -15/+15 buttons. Used when the OS asks for a skip without
// naming an interval; when it does name one (`seekOffset`), honour it so the
// jump matches the number drawn on the button.
const SKIP_SECONDS = 15;

export interface MediaSessionOptions {
  /** Disabled when NativeAudioEngine owns OS media controls via Android Media3. */
  enabled?: MaybeReactive<boolean>;
  title: MaybeReactive<string>;
  artist: MaybeReactive<string>;
  isPlaying: MaybeReactive<boolean>;
  /** Current playhead, seconds. */
  position: MaybeReactive<number>;
  /** Total length, seconds — 0 when still unknown. */
  duration: MaybeReactive<number>;
  playbackRate: MaybeReactive<number>;
  onPlay: () => void;
  onPause: () => void;
  /** Absolute seek, seconds. */
  onSeek: (seconds: number) => void;
  /** Relative seek, signed seconds. */
  onSkip: (seconds: number) => void;
  onStop: () => void;
}

// Mirrors the playing episode into the OS media controls (iOS lock screen /
// Control Center, Android notification, macOS Now Playing). Without it the
// lock screen shows the PWA name as the title and the UA's own default skip
// buttons, which is what a bare <audio> element gets you.
export function useMediaSession(
  ctx: Context,
  {
    enabled = true,
    title,
    artist,
    isPlaying,
    position,
    duration,
    playbackRate,
    onPlay,
    onPause,
    onSeek,
    onSkip,
    onStop,
  }: MediaSessionOptions,
): void {
  const getMs = () =>
    read(enabled) && typeof navigator !== 'undefined' ? navigator.mediaSession : undefined;

  ctx.watch(
    () => [getMs(), read(title), read(artist)] as const,
    ([ms, t, a]) => {
      if (!ms || typeof MediaMetadata === 'undefined') return;
      try {
        ms.metadata = new MediaMetadata({ title: t, artist: a, artwork: ARTWORK });
      } catch {
        /* unsupported metadata fields */
      }
    },
    { immediate: true, equals: shallowEqual },
  );

  ctx.watch(
    () => [getMs(), read(isPlaying)] as const,
    ([ms, playing]) => {
      if (!ms) return;
      ms.playbackState = playing ? 'playing' : 'paused';
    },
    { immediate: true, equals: shallowEqual },
  );

  // Feeds the scrubber. Skipped while the duration is unknown (streaming
  // sources report 0/Infinity) — setPositionState throws on a non-finite
  // duration or a position past its end.
  ctx.watch(
    () => [getMs(), read(position), read(duration), read(playbackRate)] as const,
    ([ms, pos, dur, rate]) => {
      if (!ms?.setPositionState) return;
      if (!Number.isFinite(dur) || dur <= 0) return;
      try {
        ms.setPositionState({
          duration: dur,
          position: Math.min(Math.max(Number.isFinite(pos) ? pos : 0, 0), dur),
          playbackRate: Number.isFinite(rate) && rate > 0 ? rate : 1,
        });
      } catch {
        /* UA rejected position state (e.g. transient boundary mismatch) */
      }
    },
    { immediate: true, equals: shallowEqual },
  );

  ctx.watch(
    getMs,
    (ms, onCleanup) => {
      if (!ms) return;
      const skip = (sign: number) => (details: MediaSessionActionDetails) =>
        onSkip(sign * (details.seekOffset || SKIP_SECONDS));

      const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
        ['play', () => onPlay()],
        ['pause', () => onPause()],
        ['stop', () => onStop()],
        ['seekbackward', skip(-1)],
        ['seekforward', skip(1)],
        [
          'seekto',
          (details) => {
            if (typeof details.seekTime === 'number') onSeek(details.seekTime);
          },
        ],
      ];
      for (const [action, handler] of handlers) {
        // Actions a UA doesn't implement throw on assignment rather than no-op.
        try {
          ms.setActionHandler(action, handler);
        } catch {
          /* unsupported action */
        }
      }
      onCleanup(() => {
        for (const [action] of handlers) {
          try {
            ms.setActionHandler(action, null);
          } catch {
            /* unsupported action */
          }
        }
        ms.metadata = null;
        ms.playbackState = 'none';
      });
    },
    { immediate: true },
  );
}
