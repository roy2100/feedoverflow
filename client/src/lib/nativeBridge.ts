// JS ↔ Android WebView bridge contract (`window.FeedOverflowNative` & `window.__foNative`).
// Versioned (`getVersion() === 1`) and JSON-serialized where structured payloads cross
// `@JavascriptInterface`. Outside the Android shell, `getNativeBridge()` returns `null`
// and the web app runs its standard desktop / iOS PWA code paths untouched.
// Rationale: docs/plan-android-thin-client.md, docs/plan-android-podcast-and-push.md.

export type SleepTimerMode = 'off' | 'duration' | 'end_of_episode';
export type NativeShortcutView = 'today' | 'podcast' | 'starred' | 'search';

export interface FeedOverflowNativeBridge {
  getVersion(): number; // 1
  /** Called once authed === true and window.__foNative is registered. */
  webReady(): void;
  setCanGoBack(canGoBack: boolean): void;
  /** JSON: { id, title, feedName, audioUrl, audioDuration, startAt, speed } */
  audioPlayEpisode(payloadJson: string): void;
  audioPlay(): void;
  audioPause(): void;
  audioSeek(seconds: number): void;
  audioSetSpeed(speed: number): void;
  /** Optional for backward compatibility with older APK builds. */
  audioSetSkipSilence?(enabled: boolean): void;
  /** Optional: 0 = off, -1 = end of episode, >0 = minutes. */
  audioSetSleepTimer?(minutes: number): void;
  audioStop(): void;
  audioRequestState(): void;
  /** Optional native WorkManager notification poller controls. */
  getNativePushEnabled?(): boolean;
  setNativePushEnabled?(enabled: boolean): void;
  /** Optional native fullscreen pinch-to-zoom image viewer. */
  openImageViewer?(url: string, alt: string): void;
  share(title: string, url: string): void;
  saveTextFile(filename: string, mimeType: string, content: string): void;
  openServerSettings(): void;
}

export interface NativeEpisode {
  id: string;
  title: string;
  feedName: string;
  audioUrl: string;
  audioDuration: string;
}

export interface NativeAudioState {
  episode: NativeEpisode | null;
  isPlaying: boolean;
  isBuffering: boolean;
  position: number;
  duration: number;
  speed: number;
  ended?: boolean;
  skipSilence?: boolean;
  sleepTimerMode?: SleepTimerMode;
  sleepTimerRemainingSec?: number;
}

export interface FeedOverflowNativeCallbacks {
  onBack(): void;
  onBackProgress?(progress: number): void;
  onBackCancel?(): void;
  onAudioState(state: NativeAudioState): void;
  openArticle(articleId: string): void;
  openAddFeed(url: string): void;
  openView?(view: NativeShortcutView): void;
  onNativePushState?(enabled: boolean, error?: string): void;
}

declare global {
  interface Window {
    FeedOverflowNative?: FeedOverflowNativeBridge;
    __foNative?: FeedOverflowNativeCallbacks;
  }
}

export function getNativeBridge(): FeedOverflowNativeBridge | null {
  if (
    typeof window !== 'undefined' &&
    window.FeedOverflowNative &&
    typeof window.FeedOverflowNative.setCanGoBack === 'function'
  ) {
    return window.FeedOverflowNative;
  }
  return null;
}

export function isNativeAndroid(): boolean {
  return getNativeBridge() !== null;
}

export function hasNativePushBridge(): boolean {
  const bridge = getNativeBridge();
  return (
    bridge !== null &&
    typeof bridge.getNativePushEnabled === 'function' &&
    typeof bridge.setNativePushEnabled === 'function'
  );
}

type NativePushStateListener = (enabled: boolean, error?: string) => void;
const nativePushListeners = new Set<NativePushStateListener>();

export function subscribeNativePushState(listener: NativePushStateListener): () => void {
  nativePushListeners.add(listener);
  return () => {
    nativePushListeners.delete(listener);
  };
}

export function notifyNativePushState(enabled: boolean, error?: string): void {
  for (const listener of nativePushListeners) {
    listener(enabled, error);
  }
}

export function registerNativeCallbacks(cbs: FeedOverflowNativeCallbacks): () => void {
  if (typeof window === 'undefined') return () => {};
  window.__foNative = cbs;
  return () => {
    if (window.__foNative === cbs) {
      delete window.__foNative;
    }
  };
}
