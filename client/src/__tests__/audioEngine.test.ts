import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { HtmlAudioEngine, NativeAudioEngine, parseClock } from '../lib/audioEngine';
import type { FeedOverflowNativeBridge, NativeEpisode } from '../lib/nativeBridge';
import {
  __resetProgressCache,
  loadProgress,
  saveProgress,
  syncProgressLocally,
} from '../lib/playbackProgress';
import type { Article } from '../types';

const EP1: Article = {
  id: 'ep-1',
  feedId: 'f1',
  feedName: '声动早咖啡',
  title: 'Episode &amp; One',
  summary: '',
  content: '',
  link: 'https://example.com/ep1',
  pubDate: '2026-07-25T00:00:00Z',
  author: '',
  audioUrl: 'https://example.com/ep1.mp3',
  audioDuration: '30:00',
  isStarred: false,
};

const EP2: Article = {
  ...EP1,
  id: 'ep-2',
  title: 'Episode Two',
  audioUrl: 'https://example.com/ep2.mp3',
  audioDuration: '1:00:00',
};

function makeBridge() {
  const bridge: FeedOverflowNativeBridge = {
    getVersion: vi.fn(() => 1),
    webReady: vi.fn(),
    setCanGoBack: vi.fn(),
    audioPlayEpisode: vi.fn(),
    audioPlay: vi.fn(),
    audioPause: vi.fn(),
    audioSeek: vi.fn(),
    audioSetSpeed: vi.fn(),
    audioSetSkipSilence: vi.fn(),
    audioSetSleepTimer: vi.fn(),
    audioStop: vi.fn(),
    audioRequestState: vi.fn(),
    getNativePushEnabled: vi.fn(() => false),
    setNativePushEnabled: vi.fn(),
    share: vi.fn(),
    saveTextFile: vi.fn(),
    openServerSettings: vi.fn(),
  };
  return bridge;
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  __resetProgressCache();
  fetchMock = vi.fn(() =>
    Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) } as Response),
  );
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { sendBeacon: undefined }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('parseClock', () => {
  it('parses mm:ss and hh:mm:ss durations and returns 0 on invalid input', () => {
    expect(parseClock('30:00')).toBe(1800);
    expect(parseClock('1:29:55')).toBe(5395);
    expect(parseClock(undefined)).toBe(0);
    expect(parseClock('bad')).toBe(0);
  });
});

describe('HtmlAudioEngine', () => {
  function makeAudio() {
    const audio = document.createElement('audio');
    audio.play = vi.fn().mockResolvedValue(undefined);
    audio.pause = vi.fn();
    return audio;
  }

  it('resumes from stored progress after loadedmetadata and updates snapshot', () => {
    syncProgressLocally(EP1.id, 630, 1800);
    const audio = makeAudio();
    const engine = new HtmlAudioEngine(audio);

    engine.playEpisode(EP1);
    expect(audio.src).toBe(EP1.audioUrl);
    expect(engine.getSnapshot().isBuffering).toBe(true);
    expect(audio.currentTime).toBe(0);

    Object.defineProperty(audio, 'duration', { value: 1800, configurable: true });
    audio.dispatchEvent(new Event('loadedmetadata'));
    expect(audio.currentTime).toBe(630);
    expect(engine.getSnapshot().currentTime).toBe(630);
    expect(engine.getSnapshot().duration).toBe(1800);

    audio.dispatchEvent(new Event('play'));
    audio.dispatchEvent(new Event('playing'));
    expect(engine.getSnapshot().isPlaying).toBe(true);
    expect(engine.getSnapshot().isBuffering).toBe(false);

    engine.destroy();
  });

  it('overrides stored resume with chapter startAt and seeks in place for current episode', () => {
    syncProgressLocally(EP1.id, 630, 1800);
    const audio = makeAudio();
    const engine = new HtmlAudioEngine(audio);

    engine.playEpisode(EP1, 281);
    Object.defineProperty(audio, 'duration', { value: 1800, configurable: true });
    audio.dispatchEvent(new Event('loadedmetadata'));
    expect(audio.currentTime).toBe(281);

    Object.defineProperty(audio, 'readyState', {
      value: HTMLMediaElement.HAVE_METADATA,
      configurable: true,
    });
    Object.defineProperty(audio, 'paused', { value: false, configurable: true });
    vi.mocked(audio.pause).mockClear();

    engine.playEpisode(EP1, 900);
    expect(audio.currentTime).toBe(900);
    expect(audio.pause).not.toHaveBeenCalled();

    engine.destroy();
  });

  it('resets speed to 1 when switching episodes and persists outgoing progress', () => {
    const audio = makeAudio();
    const engine = new HtmlAudioEngine(audio);

    engine.playEpisode(EP1);
    engine.setSpeed(1.5);
    expect(audio.playbackRate).toBe(1.5);
    expect(engine.getSnapshot().speed).toBe(1.5);

    Object.defineProperty(audio, 'duration', { value: 1800, configurable: true });
    audio.currentTime = 420;

    engine.playEpisode(EP2);
    expect(audio.playbackRate).toBe(1);
    expect(engine.getSnapshot().speed).toBe(1);
    expect(loadProgress(EP1.id)).toBe(420);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/podcast-progress',
      expect.objectContaining({ method: 'POST' }),
    );

    engine.destroy();
  });

  it('clears progress on ended and stops cleanly', () => {
    const audio = makeAudio();
    const engine = new HtmlAudioEngine(audio);

    engine.playEpisode(EP1);
    saveProgress(EP1.id, 500, 1800);
    fetchMock.mockClear();

    audio.dispatchEvent(new Event('ended'));
    expect(loadProgress(EP1.id)).toBe(0);
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/podcast-progress/${EP1.id}`,
      expect.objectContaining({ method: 'DELETE' }),
    );

    engine.stop();
    expect(audio.pause).toHaveBeenCalled();
    expect(engine.getSnapshot()).toEqual({
      isPlaying: false,
      isBuffering: false,
      currentTime: 0,
      duration: 0,
      speed: 1,
      skipSilence: false,
      sleepTimerMode: 'off',
      sleepTimerRemainingSec: 0,
    });

    engine.destroy();
  });
});

describe('NativeAudioEngine', () => {
  it('sends decoded metadata and resume offset to Android without HTTP progress writes', () => {
    syncProgressLocally(EP1.id, 630, 1800);
    const bridge = makeBridge();
    const engine = new NativeAudioEngine(bridge);

    engine.playEpisode(EP1);

    expect(bridge.audioPlayEpisode).toHaveBeenCalledOnce();
    const payload = JSON.parse(vi.mocked(bridge.audioPlayEpisode).mock.calls[0][0]);
    expect(payload).toEqual({
      id: 'ep-1',
      title: 'Episode & One',
      feedName: '声动早咖啡',
      audioUrl: EP1.audioUrl,
      audioDuration: '30:00',
      startAt: 630,
      speed: 1,
    });
    expect(engine.getSnapshot().isBuffering).toBe(true);
    expect(engine.getSnapshot().speed).toBe(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses explicit startAt for chapter seek and seeks in place on the active episode', () => {
    syncProgressLocally(EP1.id, 630, 1800);
    const bridge = makeBridge();
    const engine = new NativeAudioEngine(bridge);

    // Chapter start on fresh load overrides stored resume.
    engine.playEpisode(EP1, 281);
    const payload = JSON.parse(vi.mocked(bridge.audioPlayEpisode).mock.calls[0][0]);
    expect(payload.startAt).toBe(281);

    // Native reports active playback.
    engine.applyNativeState(
      {
        episode: {
          id: EP1.id,
          title: 'Episode & One',
          feedName: EP1.feedName,
          audioUrl: EP1.audioUrl,
          audioDuration: EP1.audioDuration,
        },
        isPlaying: true,
        isBuffering: false,
        position: 300,
        duration: 1800,
        speed: 1,
      },
      () => {},
    );

    vi.mocked(bridge.audioPlayEpisode).mockClear();
    engine.playEpisode(EP1, 900);
    expect(bridge.audioPlayEpisode).not.toHaveBeenCalled();
    expect(bridge.audioSeek).toHaveBeenCalledWith(900);
    expect(bridge.audioPause).not.toHaveBeenCalled();
  });

  it('syncs native state ticks to local progress cache without HTTP writes, and clears on ended', () => {
    const bridge = makeBridge();
    const engine = new NativeAudioEngine(bridge);
    const synced: Array<NativeEpisode | null> = [];
    const listener = vi.fn();
    engine.subscribe(listener);

    const nativeEp: NativeEpisode = {
      id: 'ep-9',
      title: 'Background Ep',
      feedName: 'Late Night',
      audioUrl: 'https://example.com/ep9.mp3',
      audioDuration: '40:00',
    };

    engine.applyNativeState(
      {
        episode: nativeEp,
        isPlaying: true,
        isBuffering: false,
        position: 320,
        duration: 2400,
        speed: 1.5,
      },
      (ep) => synced.push(ep),
    );

    expect(synced).toEqual([nativeEp]);
    expect(listener).toHaveBeenCalled();
    expect(engine.getSnapshot()).toEqual({
      isPlaying: true,
      isBuffering: false,
      currentTime: 320,
      duration: 2400,
      speed: 1.5,
      skipSilence: false,
      sleepTimerMode: 'off',
      sleepTimerRemainingSec: 0,
    });
    expect(loadProgress('ep-9')).toBe(320);
    expect(fetchMock).not.toHaveBeenCalled();

    // Ended clears local cache without issuing HTTP DELETE.
    engine.applyNativeState(
      {
        episode: nativeEp,
        isPlaying: false,
        isBuffering: false,
        position: 2400,
        duration: 2400,
        speed: 1.5,
        ended: true,
      },
      (ep) => synced.push(ep),
    );

    expect(loadProgress('ep-9')).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();

    // Null episode resets snapshot and clears currentEpisode via callback.
    engine.applyNativeState(
      {
        episode: null,
        isPlaying: false,
        isBuffering: false,
        position: 0,
        duration: 0,
        speed: 1,
      },
      (ep) => synced.push(ep),
    );

    expect(synced.at(-1)).toBeNull();
    expect(engine.getSnapshot()).toEqual({
      isPlaying: false,
      isBuffering: false,
      currentTime: 0,
      duration: 0,
      speed: 1,
      skipSilence: false,
      sleepTimerMode: 'off',
      sleepTimerRemainingSec: 0,
    });
  });

  it('forwards play/pause/seek/setSpeed/skipSilence/sleepTimer/stop to the native bridge', () => {
    const bridge = makeBridge();
    const engine = new NativeAudioEngine(bridge);

    engine.play();
    expect(bridge.audioPlay).toHaveBeenCalledOnce();

    engine.pause();
    expect(bridge.audioPause).toHaveBeenCalledOnce();

    engine.seek(123);
    expect(bridge.audioSeek).toHaveBeenCalledWith(123);

    engine.setSpeed(2);
    expect(bridge.audioSetSpeed).toHaveBeenCalledWith(2);
    expect(engine.getSnapshot().speed).toBe(2);

    engine.setSkipSilence(true);
    expect(bridge.audioSetSkipSilence).toHaveBeenCalledWith(true);
    expect(engine.getSnapshot().skipSilence).toBe(true);

    engine.setSleepTimer(30);
    expect(bridge.audioSetSleepTimer).toHaveBeenCalledWith(30);
    expect(engine.getSnapshot().sleepTimerMode).toBe('duration');
    expect(engine.getSnapshot().sleepTimerRemainingSec).toBe(1800);

    engine.setSleepTimer(-1);
    expect(bridge.audioSetSleepTimer).toHaveBeenCalledWith(-1);
    expect(engine.getSnapshot().sleepTimerMode).toBe('end_of_episode');
    expect(engine.getSnapshot().sleepTimerRemainingSec).toBe(0);

    engine.stop();
    expect(bridge.audioStop).toHaveBeenCalledOnce();
    // Skip-silence preference persists across stop while sleep timer clears.
    expect(engine.getSnapshot().skipSilence).toBe(true);
    expect(engine.getSnapshot().sleepTimerMode).toBe('off');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('syncs skipSilence and sleep timer countdown from native state pushes', () => {
    const bridge = makeBridge();
    const engine = new NativeAudioEngine(bridge);

    engine.applyNativeState(
      {
        episode: {
          id: EP1.id,
          title: 'Episode & One',
          feedName: EP1.feedName,
          audioUrl: EP1.audioUrl,
          audioDuration: EP1.audioDuration,
        },
        isPlaying: true,
        isBuffering: false,
        position: 45,
        duration: 1800,
        speed: 1,
        skipSilence: true,
        sleepTimerMode: 'duration',
        sleepTimerRemainingSec: 720,
      },
      () => {},
    );

    expect(engine.getSnapshot().skipSilence).toBe(true);
    expect(engine.getSnapshot().sleepTimerMode).toBe('duration');
    expect(engine.getSnapshot().sleepTimerRemainingSec).toBe(720);
  });
});
