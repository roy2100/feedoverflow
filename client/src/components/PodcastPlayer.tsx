import { AudioLines, Loader2, Moon, Pause, Play, X } from 'lucide';
import { computed, read, type Context, type MaybeReactive } from 'underreact';
import { fromExternal } from 'underreact/x/context';
import { Icon } from 'underreact/x/icon';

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
  episode: MaybeReactive<Article>;
  engine: AudioEngine;
  isPlaying: MaybeReactive<boolean>;
  isBuffering: MaybeReactive<boolean>;
  onTogglePlay: () => void;
  onClose: () => void;
}

export default function PodcastPlayer(
  { episode, engine, isPlaying, isBuffering, onTogglePlay, onClose }: PodcastPlayerProps,
  ctx: Context,
) {
  const snap = fromExternal(
    ctx,
    (cb) => engine.subscribe(cb),
    () => engine.getSnapshot(),
  );
  const isMobile = useIsMobile(ctx);
  const showNativeExtras = engine.supportsSkipSilence || engine.supportsSleepTimer;

  const effectiveDuration = computed(
    () => snap.get().duration || parseClock(read(episode).audioDuration),
  );

  const seekTo = (t: number) => {
    const max = effectiveDuration.peek() || t;
    engine.seek(Math.max(0, Math.min(t, max)));
  };

  const skip = (sec: number) => seekTo(engine.getSnapshot().currentTime + sec);

  useMediaSession(ctx, {
    enabled: !engine.isNative,
    title: () => decodeEntities(read(episode).title),
    artist: () => read(episode).feedName || '',
    isPlaying,
    position: () => snap.get().currentTime,
    duration: effectiveDuration,
    playbackRate: () => snap.get().speed,
    onPlay: () => engine.play(),
    onPause: () => engine.pause(),
    onSeek: seekTo,
    onSkip: skip,
    onStop: onClose,
  });

  const cycleSpeed = () => {
    const s = snap.peek().speed;
    const next = s === 1 ? 1.5 : s === 1.5 ? 2 : 1;
    engine.setSpeed(next);
  };

  const toggleSkipSilence = () => {
    engine.setSkipSilence(!snap.peek().skipSilence);
  };

  const cycleSleepTimer = () => {
    const s = snap.peek();
    engine.setSleepTimer(nextSleepTimerMinutes(s.sleepTimerMode, s.sleepTimerRemainingSec));
  };

  const fmt = (s: number) => {
    if (!s || isNaN(s) || !isFinite(s)) return '0:00';
    const m = Math.floor(s / 60);
    return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  };

  const btnStyle = {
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

  return (
    <>
      {() =>
        isMobile.get() ? (
          <div
            style={{
              flexShrink: 0,
              background: 'var(--bg-panel)',
              borderTop: '1px solid var(--border)',
              padding: '8px 12px 10px',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
            }}
          >
            {/* Row 1: play + title + speed + close */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button
                onClick={onTogglePlay}
                style={{ ...btnStyle, padding: '4px', color: 'var(--accent)' }}
              >
                {() =>
                  read(isBuffering) ? (
                    <Icon
                      icon={Loader2}
                      size={18}
                      strokeWidth={2}
                      style={{ animation: 'spin 0.8s linear infinite' }}
                    />
                  ) : read(isPlaying) ? (
                    <Icon icon={Pause} size={18} strokeWidth={2} />
                  ) : (
                    <Icon icon={Play} size={18} strokeWidth={2} />
                  )
                }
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
                  {() => decodeEntities(read(episode).title)}
                </div>
                {() => {
                  const feedName = read(episode).feedName;
                  return feedName ? (
                    <div
                      style={{
                        fontSize: 'var(--text-xs)',
                        color: 'var(--text-tertiary)',
                        lineHeight: 1.4,
                      }}
                    >
                      {feedName}
                    </div>
                  ) : null;
                }}
              </div>
              <button
                onClick={cycleSpeed}
                style={{
                  ...btnStyle,
                  fontSize: 'var(--text-xs)',
                  fontWeight: 'var(--weight-semibold)',
                  color: 'var(--accent-light)',
                  padding: '2px 6px',
                  minWidth: '28px',
                }}
              >
                {() => `${snap.get().speed}×`}
              </button>
              <button
                onClick={onClose}
                style={{ ...btnStyle, padding: '4px', color: 'var(--text-tertiary)' }}
              >
                <Icon icon={X} size={15} strokeWidth={2} />
              </button>
            </div>

            {/* Row 2: skip + seek + time + skip */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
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
                max={() => effectiveDuration.get() || 100}
                value={() => snap.get().currentTime}
                step={1}
                onChange={(e) => seekTo(parseFloat((e.currentTarget as HTMLInputElement).value))}
                style={{ flex: 1, accentColor: 'var(--accent)', cursor: 'pointer', height: '4px' }}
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
                  minWidth: '38px',
                  textAlign: 'right',
                }}
              >
                {() => fmt(snap.get().currentTime)}
              </span>
            </div>

            {/* Row 3 (Android native only): skip silence + sleep timer */}
            {showNativeExtras && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  paddingTop: '2px',
                }}
              >
                {engine.supportsSkipSilence && (
                  <button
                    onClick={toggleSkipSilence}
                    title={() => (snap.get().skipSilence ? '关闭跳过静音' : '开启跳过静音')}
                    style={() => {
                      const active = snap.get().skipSilence;
                      return {
                        ...btnStyle,
                        gap: '4px',
                        fontSize: 'var(--text-xs)',
                        fontWeight: 'var(--weight-medium)',
                        color: active ? 'var(--accent)' : 'var(--text-tertiary)',
                        background: active ? 'var(--bg-selected)' : 'none',
                        padding: '2px 6px',
                      };
                    }}
                  >
                    <Icon icon={AudioLines} size={12} strokeWidth={2} />
                    跳过静音
                  </button>
                )}
                {engine.supportsSleepTimer && (
                  <button
                    onClick={cycleSleepTimer}
                    title="睡眠定时（15分 / 30分 / 60分 / 本集结束）"
                    style={() => {
                      const sleepActive = snap.get().sleepTimerMode !== 'off';
                      return {
                        ...btnStyle,
                        gap: '4px',
                        fontSize: 'var(--text-xs)',
                        fontWeight: 'var(--weight-medium)',
                        color: sleepActive ? 'var(--accent)' : 'var(--text-tertiary)',
                        background: sleepActive ? 'var(--bg-selected)' : 'none',
                        padding: '2px 6px',
                        marginLeft: 'auto',
                      };
                    }}
                  >
                    <Icon icon={Moon} size={12} strokeWidth={2} />
                    {() => {
                      const s = snap.get();
                      return formatSleepLabel(s.sleepTimerMode, s.sleepTimerRemainingSec);
                    }}
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          <div
            style={{
              height: '56px',
              flexShrink: 0,
              background: 'var(--bg-panel)',
              borderTop: '1px solid var(--border)',
              display: 'flex',
              alignItems: 'center',
              padding: '0 16px',
              gap: '10px',
            }}
          >
            <button
              onClick={onTogglePlay}
              style={{ ...btnStyle, padding: '6px', color: 'var(--accent)' }}
              className="hover-bg"
            >
              {() =>
                read(isBuffering) ? (
                  <Icon
                    icon={Loader2}
                    size={17}
                    strokeWidth={2}
                    style={{ animation: 'spin 0.8s linear infinite' }}
                  />
                ) : read(isPlaying) ? (
                  <Icon icon={Pause} size={17} strokeWidth={2} />
                ) : (
                  <Icon icon={Play} size={17} strokeWidth={2} />
                )
              }
            </button>

            <div style={{ minWidth: 0, width: '180px', flexShrink: 0 }}>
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
                {() => decodeEntities(read(episode).title)}
              </div>
              {() => {
                const feedName = read(episode).feedName;
                return feedName ? (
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
                    {feedName}
                  </div>
                ) : null;
              }}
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
                minWidth: '32px',
                textAlign: 'right',
              }}
            >
              {() => fmt(snap.get().currentTime)}
            </span>

            <input
              type="range"
              min={0}
              max={() => effectiveDuration.get() || 100}
              value={() => snap.get().currentTime}
              step={1}
              onChange={(e) => seekTo(parseFloat((e.currentTarget as HTMLInputElement).value))}
              style={{ flex: 1, accentColor: 'var(--accent)', cursor: 'pointer', height: '4px' }}
            />

            <span
              style={{
                fontSize: 'var(--text-xs)',
                color: 'var(--text-tertiary)',
                flexShrink: 0,
                minWidth: '32px',
              }}
            >
              {() => fmt(effectiveDuration.get())}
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
                minWidth: '30px',
              }}
              className="hover-bg"
            >
              {() => `${snap.get().speed}×`}
            </button>

            {engine.supportsSkipSilence && (
              <button
                onClick={toggleSkipSilence}
                title={() => (snap.get().skipSilence ? '关闭跳过静音' : '开启跳过静音')}
                style={() => {
                  const active = snap.get().skipSilence;
                  return {
                    ...btnStyle,
                    gap: '4px',
                    fontSize: 'var(--text-xs)',
                    fontWeight: 'var(--weight-medium)',
                    color: active ? 'var(--accent)' : 'var(--text-tertiary)',
                    background: active ? 'var(--bg-selected)' : 'none',
                    padding: '4px 6px',
                  };
                }}
                className="hover-bg"
              >
                <Icon icon={AudioLines} size={12} strokeWidth={2} />
                跳过静音
              </button>
            )}

            {engine.supportsSleepTimer && (
              <button
                onClick={cycleSleepTimer}
                title="睡眠定时（15分 / 30分 / 60分 / 本集结束）"
                style={() => {
                  const sleepActive = snap.get().sleepTimerMode !== 'off';
                  return {
                    ...btnStyle,
                    gap: '4px',
                    fontSize: 'var(--text-xs)',
                    fontWeight: 'var(--weight-medium)',
                    color: sleepActive ? 'var(--accent)' : 'var(--text-tertiary)',
                    background: sleepActive ? 'var(--bg-selected)' : 'none',
                    padding: '4px 6px',
                  };
                }}
                className="hover-bg"
              >
                <Icon icon={Moon} size={12} strokeWidth={2} />
                {() => {
                  const s = snap.get();
                  return formatSleepLabel(s.sleepTimerMode, s.sleepTimerRemainingSec);
                }}
              </button>
            )}

            <button
              onClick={onClose}
              title="关闭播放器"
              style={{ ...btnStyle, padding: '6px', color: 'var(--text-tertiary)' }}
              className="hover-primary-bg"
            >
              <Icon icon={X} size={14} strokeWidth={2} />
            </button>
          </div>
        )
      }
    </>
  );
}
