// Thin playback abstraction behind App and PodcastPlayer.
// - HtmlAudioEngine: default browser/iOS PWA engine wrapping a single <audio> element.
// - NativeAudioEngine: delegates playback to Android's Media3 PodcastPlaybackService
//   through `window.FeedOverflowNative`, mirroring ticks into the local progress cache
//   without sending duplicate HTTP writes.
// Rationale: docs/plan-android-thin-client.md.

import type { Article } from '../types';
import { decodeEntities } from './decodeEntities';
import type {
  FeedOverflowNativeBridge,
  NativeAudioState,
  NativeEpisode,
  SleepTimerMode,
} from './nativeBridge';
import {
  clearProgress,
  clearProgressLocally,
  loadProgress,
  saveProgress,
  syncProgressLocally,
} from './playbackProgress';

export interface AudioSnapshot {
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  speed: number;
  skipSilence: boolean;
  sleepTimerMode: SleepTimerMode;
  sleepTimerRemainingSec: number;
}

export interface AudioEngine {
  playEpisode(episode: Article, startAt?: number): void;
  play(): void;
  pause(): void;
  togglePlay(): void;
  seek(seconds: number): void;
  setSpeed(speed: number): void;
  setSkipSilence(enabled: boolean): void;
  setSleepTimer(minutes: number): void;
  stop(): void;
  getSnapshot(): AudioSnapshot;
  subscribe(listener: () => void): () => void;
  readonly isNative: boolean;
  readonly supportsSkipSilence: boolean;
  readonly supportsSleepTimer: boolean;
  destroy(): void;
}

/** Parses a feed-provided clock duration ("33:56" / "1:29:55") into seconds. */
export function parseClock(s: string | undefined): number {
  if (!s) return 0;
  const parts = s.split(':').map(Number);
  if (parts.some((n) => Number.isNaN(n))) return 0;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

const INITIAL_SNAPSHOT: AudioSnapshot = {
  isPlaying: false,
  isBuffering: false,
  currentTime: 0,
  duration: 0,
  speed: 1,
  skipSilence: false,
  sleepTimerMode: 'off',
  sleepTimerRemainingSec: 0,
};

function snapshotsEqual(a: AudioSnapshot, b: AudioSnapshot): boolean {
  return (
    a.isPlaying === b.isPlaying &&
    a.isBuffering === b.isBuffering &&
    a.currentTime === b.currentTime &&
    a.duration === b.duration &&
    a.speed === b.speed &&
    a.skipSilence === b.skipSilence &&
    a.sleepTimerMode === b.sleepTimerMode &&
    a.sleepTimerRemainingSec === b.sleepTimerRemainingSec
  );
}

export class HtmlAudioEngine implements AudioEngine {
  readonly isNative = false;
  readonly supportsSkipSilence = false;
  readonly supportsSleepTimer = false;
  private audio: HTMLAudioElement;
  private episode: Article | null = null;
  // The resume/chapter seek still waiting for `loadedmetadata`. Kept so switching
  // episodes mid-load can cancel it — the listener is attached to the element, not
  // to a source, and would otherwise fire on the next episode.
  private pendingResume: (() => void) | null = null;
  private lastSaved = 0;
  private attached = false;
  private snapshot: AudioSnapshot;
  private listeners = new Set<() => void>();

  constructor(audio?: HTMLAudioElement) {
    this.audio = audio ?? new Audio();
    this.snapshot = {
      isPlaying: !this.audio.paused && !this.audio.ended,
      isBuffering: false,
      currentTime: Number.isFinite(this.audio.currentTime) ? this.audio.currentTime : 0,
      duration:
        Number.isFinite(this.audio.duration) && this.audio.duration > 0 ? this.audio.duration : 0,
      speed: this.audio.playbackRate > 0 ? this.audio.playbackRate : 1,
      skipSilence: false,
      sleepTimerMode: 'off',
      sleepTimerRemainingSec: 0,
    };
    this.attach();
  }

  private updateSnapshot(patch: Partial<AudioSnapshot>) {
    const next: AudioSnapshot = { ...this.snapshot, ...patch };
    if (snapshotsEqual(this.snapshot, next)) return;
    this.snapshot = next;
    for (const listener of this.listeners) listener();
  }

  // Remembers where this episode got to. Called on pause/close/hide and every
  // few seconds while playing — the app can be killed in the background without
  // any event firing, so the periodic write is the one that usually survives.
  private persistProgress = () => {
    if (this.episode) {
      saveProgress(this.episode.id, this.audio.currentTime, this.audio.duration);
    }
  };

  private onPlay = () => {
    this.updateSnapshot({ isPlaying: true });
  };

  private onPause = () => {
    this.persistProgress();
    this.updateSnapshot({ isPlaying: false, isBuffering: false });
  };

  private onEnded = () => {
    // Finished: drop the position so playing it again starts at the top.
    if (this.episode) clearProgress(this.episode.id);
    this.updateSnapshot({ isPlaying: false, isBuffering: false });
  };

  // `waiting` fires while audio stalls to buffer; `playing` fires once real
  // playback (sound) begins — the gap between them is the blank-audio wait.
  private onWaiting = () => {
    this.updateSnapshot({ isBuffering: true });
  };

  private onPlaying = () => {
    this.updateSnapshot({ isBuffering: false });
  };

  private onTimeUpdate = () => {
    this.updateSnapshot({ currentTime: this.audio.currentTime });
    if (Date.now() - this.lastSaved < 5000) return;
    this.lastSaved = Date.now();
    this.persistProgress();
  };

  private onMeta = () => {
    const d =
      Number.isFinite(this.audio.duration) && this.audio.duration > 0 ? this.audio.duration : 0;
    this.updateSnapshot({ duration: d, currentTime: this.audio.currentTime });
  };

  // `visibilitychange` is the reliable one on iOS — backgrounding a PWA that
  // is then killed never fires `pagehide`, let alone `unload`.
  private onHide = () => {
    if (document.visibilityState === 'hidden') this.persistProgress();
  };

  private cancelPendingResume() {
    if (this.pendingResume) {
      this.audio.removeEventListener('loadedmetadata', this.pendingResume);
      this.pendingResume = null;
    }
  }

  // Moves the element to `seconds`, clamped to the duration when the source has
  // reported one. currentTime can only be set once the source knows its length,
  // so before metadata the seek is parked on `pendingResume`.
  private seekWhenReady(seconds: number) {
    this.cancelPendingResume();
    const apply = () => {
      this.pendingResume = null;
      const max =
        Number.isFinite(this.audio.duration) && this.audio.duration > 0
          ? this.audio.duration
          : Infinity;
      try {
        this.audio.currentTime = Math.max(0, Math.min(seconds, max));
      } catch {
        /* source refused the seek — play from the start */
      }
      this.updateSnapshot({ currentTime: this.audio.currentTime });
    };
    if (this.audio.readyState === HTMLMediaElement.HAVE_NOTHING) {
      this.pendingResume = apply;
      this.audio.addEventListener('loadedmetadata', apply, { once: true });
    } else {
      apply();
    }
  }

  /** Idempotent attachment so React StrictMode unmount/remount stays functional. */
  attach() {
    if (this.attached) return;
    this.attached = true;
    this.audio.addEventListener('play', this.onPlay);
    this.audio.addEventListener('pause', this.onPause);
    this.audio.addEventListener('ended', this.onEnded);
    this.audio.addEventListener('waiting', this.onWaiting);
    this.audio.addEventListener('playing', this.onPlaying);
    this.audio.addEventListener('timeupdate', this.onTimeUpdate);
    this.audio.addEventListener('loadedmetadata', this.onMeta);
    this.audio.addEventListener('durationchange', this.onMeta);
    document.addEventListener('visibilitychange', this.onHide);
    window.addEventListener('pagehide', this.persistProgress);
  }

  // Without `startAt` the button is a play/pause toggle for the current episode
  // and a "play from where I stopped" for any other. With it — a chapter timestamp
  // in the show notes — it is always "play from there": no toggle, no resume.
  playEpisode(episode: Article, startAt?: number) {
    this.attach();
    if (this.episode?.id === episode.id) {
      if (startAt !== undefined) {
        this.seekWhenReady(startAt);
        if (!this.audio.paused) return;
      } else if (!this.audio.paused) {
        this.audio.pause();
        return;
      }
      this.updateSnapshot({ isBuffering: true });
      this.audio.play().catch(console.error);
      return;
    }

    // Leaving an episode part-way: keep its position before the src swap
    // wipes currentTime.
    this.persistProgress();
    this.cancelPendingResume();
    this.episode = episode;
    this.lastSaved = 0;
    this.audio.src = episode.audioUrl;
    this.audio.playbackRate = 1;
    this.updateSnapshot({
      currentTime: 0,
      duration: 0,
      speed: 1,
      isBuffering: true,
    });
    const resumeAt = startAt ?? loadProgress(episode.id);
    if (resumeAt > 0) this.seekWhenReady(resumeAt);
    this.audio.play().catch(console.error);
  }

  play() {
    this.audio.play().catch(console.error);
  }

  pause() {
    this.audio.pause();
  }

  togglePlay() {
    if (this.audio.paused) this.play();
    else this.pause();
  }

  seek(seconds: number) {
    const dur =
      (Number.isFinite(this.audio.duration) && this.audio.duration > 0 ? this.audio.duration : 0) ||
      parseClock(this.episode?.audioDuration);
    const max = dur || seconds;
    const next = Math.max(0, Math.min(seconds, max));
    this.audio.currentTime = next;
    this.updateSnapshot({ currentTime: next });
  }

  setSpeed(speed: number) {
    this.audio.playbackRate = speed;
    this.updateSnapshot({ speed });
  }

  setSkipSilence(_enabled: boolean) {
    // Web <audio> has no skip-silence processor; native Android only.
  }

  setSleepTimer(_minutes: number) {
    // Background-safe sleep timer requires the native Media3 foreground service.
  }

  stop() {
    // Save first: the `pause` event is queued, and by the time it runs both
    // the src and the episode are gone.
    this.persistProgress();
    this.cancelPendingResume();
    this.audio.pause();
    this.audio.src = '';
    this.episode = null;
    this.lastSaved = 0;
    this.updateSnapshot({ ...INITIAL_SNAPSHOT });
  }

  getSnapshot(): AudioSnapshot {
    return this.snapshot;
  }

  subscribe(listener: () => void): () => void {
    this.attach();
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  destroy() {
    if (!this.attached) return;
    this.attached = false;
    this.cancelPendingResume();
    this.audio.removeEventListener('play', this.onPlay);
    this.audio.removeEventListener('pause', this.onPause);
    this.audio.removeEventListener('ended', this.onEnded);
    this.audio.removeEventListener('waiting', this.onWaiting);
    this.audio.removeEventListener('playing', this.onPlaying);
    this.audio.removeEventListener('timeupdate', this.onTimeUpdate);
    this.audio.removeEventListener('loadedmetadata', this.onMeta);
    this.audio.removeEventListener('durationchange', this.onMeta);
    document.removeEventListener('visibilitychange', this.onHide);
    window.removeEventListener('pagehide', this.persistProgress);
    this.listeners.clear();
  }
}

export class NativeAudioEngine implements AudioEngine {
  readonly isNative = true;
  readonly supportsSkipSilence: boolean;
  readonly supportsSleepTimer: boolean;
  private bridge: FeedOverflowNativeBridge;
  private episodeId: string | null = null;
  private episodeDurationSec = 0;
  private ended = false;
  private snapshot: AudioSnapshot = { ...INITIAL_SNAPSHOT };
  private listeners = new Set<() => void>();

  constructor(bridge: FeedOverflowNativeBridge) {
    this.bridge = bridge;
    this.supportsSkipSilence = typeof bridge.audioSetSkipSilence === 'function';
    this.supportsSleepTimer = typeof bridge.audioSetSleepTimer === 'function';
  }

  private updateSnapshot(patch: Partial<AudioSnapshot>) {
    const next: AudioSnapshot = { ...this.snapshot, ...patch };
    if (snapshotsEqual(this.snapshot, next)) return;
    this.snapshot = next;
    for (const listener of this.listeners) listener();
  }

  playEpisode(article: Article, startAt?: number) {
    if (this.episodeId === article.id && !this.ended) {
      if (startAt !== undefined) {
        this.seek(startAt);
        if (!this.snapshot.isPlaying) {
          this.updateSnapshot({ isBuffering: true });
          this.bridge.audioPlay();
        }
        return;
      }
      if (this.snapshot.isPlaying) {
        this.bridge.audioPause();
        return;
      }
      this.updateSnapshot({ isBuffering: true });
      this.bridge.audioPlay();
      return;
    }

    const resumeAt = startAt ?? loadProgress(article.id);
    this.episodeId = article.id;
    this.episodeDurationSec = parseClock(article.audioDuration);
    this.ended = false;
    this.updateSnapshot({
      isPlaying: false,
      isBuffering: true,
      currentTime: resumeAt > 0 ? resumeAt : 0,
      duration: 0,
      speed: 1,
    });
    this.bridge.audioPlayEpisode(
      JSON.stringify({
        id: article.id,
        title: decodeEntities(article.title),
        feedName: article.feedName || '',
        audioUrl: article.audioUrl,
        audioDuration: article.audioDuration || '',
        startAt: resumeAt,
        speed: 1,
      }),
    );
  }

  play() {
    this.bridge.audioPlay();
  }

  pause() {
    this.bridge.audioPause();
  }

  togglePlay() {
    if (this.snapshot.isPlaying) this.bridge.audioPause();
    else this.bridge.audioPlay();
  }

  seek(seconds: number) {
    const dur = this.snapshot.duration || this.episodeDurationSec;
    const max = dur || seconds;
    const next = Math.max(0, Math.min(seconds, max));
    this.updateSnapshot({ currentTime: next });
    this.bridge.audioSeek(next);
  }

  setSpeed(speed: number) {
    this.updateSnapshot({ speed });
    this.bridge.audioSetSpeed(speed);
  }

  setSkipSilence(enabled: boolean) {
    if (!this.supportsSkipSilence) return;
    this.updateSnapshot({ skipSilence: enabled });
    this.bridge.audioSetSkipSilence?.(enabled);
  }

  setSleepTimer(minutes: number) {
    if (!this.supportsSleepTimer) return;
    const mode: SleepTimerMode =
      minutes <= -1 ? 'end_of_episode' : minutes === 0 ? 'off' : 'duration';
    const remainingSec = mode === 'duration' ? Math.max(1, Math.round(minutes)) * 60 : 0;
    this.updateSnapshot({
      sleepTimerMode: mode,
      sleepTimerRemainingSec: remainingSec,
    });
    this.bridge.audioSetSleepTimer?.(minutes);
  }

  stop() {
    this.episodeId = null;
    this.episodeDurationSec = 0;
    this.ended = false;
    this.updateSnapshot({
      ...INITIAL_SNAPSHOT,
      skipSilence: this.snapshot.skipSilence,
    });
    this.bridge.audioStop();
  }

  applyNativeState(state: NativeAudioState, onEpisodeSync: (ep: NativeEpisode | null) => void) {
    const ep = state.episode;
    const nextSkipSilence =
      typeof state.skipSilence === 'boolean' ? state.skipSilence : this.snapshot.skipSilence;
    const nextSleepMode: SleepTimerMode =
      state.sleepTimerMode === 'duration' ||
      state.sleepTimerMode === 'end_of_episode' ||
      state.sleepTimerMode === 'off'
        ? state.sleepTimerMode
        : this.snapshot.sleepTimerMode;
    const nextSleepRem =
      typeof state.sleepTimerRemainingSec === 'number' &&
      Number.isFinite(state.sleepTimerRemainingSec)
        ? Math.max(0, Math.round(state.sleepTimerRemainingSec))
        : nextSleepMode === 'duration'
          ? this.snapshot.sleepTimerRemainingSec
          : 0;

    if (ep) {
      this.episodeId = ep.id;
      this.episodeDurationSec = parseClock(ep.audioDuration);
      this.ended = Boolean(state.ended);
      if (state.ended) {
        clearProgressLocally(ep.id);
      } else if (Number.isFinite(state.position) && state.position > 0) {
        syncProgressLocally(ep.id, state.position, state.duration);
      }
      this.updateSnapshot({
        isPlaying: Boolean(state.isPlaying),
        isBuffering: Boolean(state.isBuffering),
        currentTime: Number.isFinite(state.position) ? Math.max(0, state.position) : 0,
        duration: Number.isFinite(state.duration) && state.duration > 0 ? state.duration : 0,
        speed: Number.isFinite(state.speed) && state.speed > 0 ? state.speed : 1,
        skipSilence: nextSkipSilence,
        sleepTimerMode: nextSleepMode,
        sleepTimerRemainingSec: nextSleepMode === 'duration' ? nextSleepRem : 0,
      });
    } else {
      if (state.ended && this.episodeId) {
        clearProgressLocally(this.episodeId);
      }
      this.episodeId = null;
      this.episodeDurationSec = 0;
      this.ended = false;
      this.updateSnapshot({
        ...INITIAL_SNAPSHOT,
        skipSilence: nextSkipSilence,
      });
    }
    onEpisodeSync(ep);
  }

  getSnapshot(): AudioSnapshot {
    return this.snapshot;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  destroy() {
    this.listeners.clear();
  }
}
