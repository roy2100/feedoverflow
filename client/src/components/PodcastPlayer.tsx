import { Play, Pause, X, Loader2, AudioLines, Moon } from 'lucide-react';
import { useCallback, useSyncExternalStore } from 'react';

import { useIsMobile } from '../hooks/useIsMobile';
import { useMediaSession } from '../hooks/useMediaSession';
import { parseClock, type AudioEngine } from '../lib/audioEngine';
import { decodeEntities } from '../lib/decodeEntities';
import type { SleepTimerMode } from '../lib/nativeBridge';
import type { Article } from '../types';

function nextSleepTimerMinutes(mode: SleepTimerMode, remainingSec: number): number {
  if (mode === 'off') return 15;
  if (mode === 'end_of_episode') return 0;
  if (remainingSec <= 15 * 60) return 30;
  if (remainingSec <= 30 * 60) return 60;
  return -1;
}

function formatSleepLabel(mode: SleepTimerMode, remainingSec: number): string {
  if (mode === 'end_of_episode') return '本集结束';
  if (mode === 'duration') {
    if (remainingSec < 60) return '<1分';
    return `${Math.ceil(remainingSec / 60)}分`;
  }
  return '定时';
}

interface PodcastPlayerProps {
  episode: Article;
  engine: AudioEngine;
  isPlaying: boolean;
  isBuffering: boolean;
  onTogglePlay: () => void;
  onClose: () => void;
}

export default function PodcastPlayer({
  episode,
  engine,
  isPlaying,
  isBuffering,
  onTogglePlay,
  onClose,
}: PodcastPlayerProps) {
  const subscribe = useCallback((cb: () => void) => engine.subscribe(cb), [engine]);
  const getSnapshot = useCallback(() => engine.getSnapshot(), [engine]);
  const { currentTime, duration, speed, skipSilence, sleepTimerMode, sleepTimerRemainingSec } =
    useSyncExternalStore(subscribe, getSnapshot);
  const isMobile = useIsMobile();
  const showNativeExtras = engine.supportsSkipSilence || engine.supportsSleepTimer;
  const sleepActive = sleepTimerMode !== 'off';

  // Streaming sources often expose no `duration` on the audio element (stays 0
  // or Infinity), which would strand the seek bar at full and show 0:00. Fall
  // back to the feed's own duration so the player matches the reader.
  const effectiveDuration = duration || parseClock(episode.audioDuration);

  // Single seek path for the in-app buttons, the seek bar and the lock-screen
  // controls. Clamping against `effectiveDuration` matters for streams whose
  // element duration is 0: clamping to that would send every forward skip back
  // to the start.
  const seekTo = (t: number) => {
    const max = effectiveDuration || t;
    engine.seek(Math.max(0, Math.min(t, max)));
  };

  const skip = (sec: number) => seekTo(engine.getSnapshot().currentTime + sec);

  useMediaSession({
    enabled: !engine.isNative,
    title: decodeEntities(episode.title),
    artist: episode.feedName || '',
    isPlaying,
    position: currentTime,
    duration: effectiveDuration,
    playbackRate: speed,
    // Not onTogglePlay: the OS names the action it wants, and a duplicate
    // "play" while already playing must not pause.
    onPlay: () => engine.play(),
    onPause: () => engine.pause(),
    onSeek: seekTo,
    onSkip: skip,
    onStop: onClose,
  });

  const cycleSpeed = () => {
    const next = speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1;
    engine.setSpeed(next);
  };

  const toggleSkipSilence = () => {
    engine.setSkipSilence(!skipSilence);
  };

  const cycleSleepTimer = () => {
    engine.setSleepTimer(nextSleepTimerMinutes(sleepTimerMode, sleepTimerRemainingSec));
  };

  const fmt = (s: number) => {
    if (!s || isNaN(s) || !isFinite(s)) return '0:00';
    const m = Math.floor(s / 60);
    return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  };

  const btnStyle: React.CSSProperties = {
    background: 'none',
    border: 'none',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 'var(--radius-sm)',
    flexShrink: 0,
    transition: 'background 0.12s',
  };

  if (isMobile) {
    return (
      <div
        style={{
          flexShrink: 0,
          background: 'var(--bg-panel)',
          borderTop: '1px solid var(--border)',
          padding: '8px 12px 10px',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
        }}
      >
        {/* Row 1: play + title + speed + close */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            onClick={onTogglePlay}
            style={{ ...btnStyle, padding: 4, color: 'var(--accent)' }}
          >
            {isBuffering ? (
              <Loader2
                size={18}
                strokeWidth={2}
                style={{ animation: 'spin 0.8s linear infinite' }}
              />
            ) : isPlaying ? (
              <Pause size={18} strokeWidth={2} />
            ) : (
              <Play size={18} strokeWidth={2} />
            )}
          </button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              style={{
                fontSize: 'var(--text-sm)',
                fontWeight: 'var(--weight-medium)',
                color: 'var(--text-primary)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                lineHeight: 1.4,
              }}
            >
              {decodeEntities(episode.title)}
            </div>
            {episode.feedName && (
              <div
                style={{
                  fontSize: 'var(--text-xs)',
                  color: 'var(--text-tertiary)',
                  lineHeight: 1.4,
                }}
              >
                {episode.feedName}
              </div>
            )}
          </div>
          <button
            onClick={cycleSpeed}
            style={{
              ...btnStyle,
              fontSize: 'var(--text-xs)',
              fontWeight: 'var(--weight-semibold)',
              color: 'var(--accent-light)',
              padding: '2px 6px',
              minWidth: 28,
            }}
          >
            {speed}×
          </button>
          <button
            onClick={onClose}
            style={{ ...btnStyle, padding: 4, color: 'var(--text-tertiary)' }}
          >
            <X size={15} strokeWidth={2} />
          </button>
        </div>

        {/* Row 2: skip + seek + time + skip */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            onClick={() => skip(-15)}
            style={{
              ...btnStyle,
              fontSize: 'var(--text-xs)',
              fontWeight: 'var(--weight-semibold)',
              color: 'var(--text-secondary)',
              padding: '2px 4px',
            }}
          >
            -15
          </button>
          <input
            type="range"
            min={0}
            max={effectiveDuration || 100}
            value={currentTime}
            step={1}
            onChange={(e) => seekTo(parseFloat(e.target.value))}
            style={{ flex: 1, accentColor: 'var(--accent)', cursor: 'pointer', height: 4 }}
          />
          <button
            onClick={() => skip(15)}
            style={{
              ...btnStyle,
              fontSize: 'var(--text-xs)',
              fontWeight: 'var(--weight-semibold)',
              color: 'var(--text-secondary)',
              padding: '2px 4px',
            }}
          >
            +15
          </button>
          <span
            style={{
              fontSize: 'var(--text-xs)',
              color: 'var(--text-tertiary)',
              flexShrink: 0,
              minWidth: 38,
              textAlign: 'right',
            }}
          >
            {fmt(currentTime)}
          </span>
        </div>

        {/* Row 3 (Android native only): skip silence + sleep timer */}
        {showNativeExtras && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              paddingTop: 2,
            }}
          >
            {engine.supportsSkipSilence && (
              <button
                onClick={toggleSkipSilence}
                title={skipSilence ? '关闭跳过静音' : '开启跳过静音'}
                style={{
                  ...btnStyle,
                  gap: 4,
                  fontSize: 'var(--text-xs)',
                  fontWeight: 'var(--weight-medium)',
                  color: skipSilence ? 'var(--accent)' : 'var(--text-tertiary)',
                  background: skipSilence ? 'var(--bg-selected)' : 'none',
                  padding: '2px 6px',
                }}
              >
                <AudioLines size={12} strokeWidth={2} />
                跳过静音
              </button>
            )}
            {engine.supportsSleepTimer && (
              <button
                onClick={cycleSleepTimer}
                title="睡眠定时（15分 / 30分 / 60分 / 本集结束）"
                style={{
                  ...btnStyle,
                  gap: 4,
                  fontSize: 'var(--text-xs)',
                  fontWeight: 'var(--weight-medium)',
                  color: sleepActive ? 'var(--accent)' : 'var(--text-tertiary)',
                  background: sleepActive ? 'var(--bg-selected)' : 'none',
                  padding: '2px 6px',
                  marginLeft: 'auto',
                }}
              >
                <Moon size={12} strokeWidth={2} />
                {formatSleepLabel(sleepTimerMode, sleepTimerRemainingSec)}
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  // Desktop layout (unchanged)
  return (
    <div
      style={{
        height: 56,
        flexShrink: 0,
        background: 'var(--bg-panel)',
        borderTop: '1px solid var(--border)',
        display: 'flex',
        alignItems: 'center',
        padding: '0 16px',
        gap: 10,
      }}
    >
      <button
        onClick={onTogglePlay}
        style={{ ...btnStyle, padding: 6, color: 'var(--accent)' }}
        className="hover-bg"
      >
        {isBuffering ? (
          <Loader2 size={17} strokeWidth={2} style={{ animation: 'spin 0.8s linear infinite' }} />
        ) : isPlaying ? (
          <Pause size={17} strokeWidth={2} />
        ) : (
          <Play size={17} strokeWidth={2} />
        )}
      </button>

      <div style={{ minWidth: 0, width: 180, flexShrink: 0 }}>
        <div
          style={{
            fontSize: 'var(--text-sm)',
            fontWeight: 'var(--weight-medium)',
            color: 'var(--text-primary)',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            lineHeight: 1.4,
          }}
        >
          {decodeEntities(episode.title)}
        </div>
        {episode.feedName && (
          <div
            style={{
              fontSize: 'var(--text-xs)',
              color: 'var(--text-tertiary)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              lineHeight: 1.4,
            }}
          >
            {episode.feedName}
          </div>
        )}
      </div>

      <button
        onClick={() => skip(-15)}
        title="-15秒"
        style={{
          ...btnStyle,
          fontSize: 'var(--text-xs)',
          fontWeight: 'var(--weight-semibold)',
          color: 'var(--text-secondary)',
          padding: '4px 6px',
        }}
        className="hover-bg"
      >
        -15
      </button>

      <span
        style={{
          fontSize: 'var(--text-xs)',
          color: 'var(--text-tertiary)',
          flexShrink: 0,
          minWidth: 32,
          textAlign: 'right',
        }}
      >
        {fmt(currentTime)}
      </span>

      <input
        type="range"
        min={0}
        max={effectiveDuration || 100}
        value={currentTime}
        step={1}
        onChange={(e) => seekTo(parseFloat(e.target.value))}
        style={{ flex: 1, accentColor: 'var(--accent)', cursor: 'pointer', height: 4 }}
      />

      <span
        style={{
          fontSize: 'var(--text-xs)',
          color: 'var(--text-tertiary)',
          flexShrink: 0,
          minWidth: 32,
        }}
      >
        {fmt(effectiveDuration)}
      </span>

      <button
        onClick={() => skip(15)}
        title="+15秒"
        style={{
          ...btnStyle,
          fontSize: 'var(--text-xs)',
          fontWeight: 'var(--weight-semibold)',
          color: 'var(--text-secondary)',
          padding: '4px 6px',
        }}
        className="hover-bg"
      >
        +15
      </button>

      <button
        onClick={cycleSpeed}
        title="切换播放速度"
        style={{
          ...btnStyle,
          fontSize: 'var(--text-xs)',
          fontWeight: 'var(--weight-semibold)',
          color: 'var(--accent-light)',
          padding: '4px 8px',
          minWidth: 30,
        }}
        className="hover-bg"
      >
        {speed}×
      </button>

      {engine.supportsSkipSilence && (
        <button
          onClick={toggleSkipSilence}
          title={skipSilence ? '关闭跳过静音' : '开启跳过静音'}
          style={{
            ...btnStyle,
            gap: 4,
            fontSize: 'var(--text-xs)',
            fontWeight: 'var(--weight-medium)',
            color: skipSilence ? 'var(--accent)' : 'var(--text-tertiary)',
            background: skipSilence ? 'var(--bg-selected)' : 'none',
            padding: '4px 6px',
          }}
          className="hover-bg"
        >
          <AudioLines size={12} strokeWidth={2} />
          跳过静音
        </button>
      )}

      {engine.supportsSleepTimer && (
        <button
          onClick={cycleSleepTimer}
          title="睡眠定时（15分 / 30分 / 60分 / 本集结束）"
          style={{
            ...btnStyle,
            gap: 4,
            fontSize: 'var(--text-xs)',
            fontWeight: 'var(--weight-medium)',
            color: sleepActive ? 'var(--accent)' : 'var(--text-tertiary)',
            background: sleepActive ? 'var(--bg-selected)' : 'none',
            padding: '4px 6px',
          }}
          className="hover-bg"
        >
          <Moon size={12} strokeWidth={2} />
          {formatSleepLabel(sleepTimerMode, sleepTimerRemainingSec)}
        </button>
      )}

      <button
        onClick={onClose}
        title="关闭播放器"
        style={{ ...btnStyle, padding: 6, color: 'var(--text-tertiary)' }}
        className="hover-primary-bg"
      >
        <X size={14} strokeWidth={2} />
      </button>
    </div>
  );
}
