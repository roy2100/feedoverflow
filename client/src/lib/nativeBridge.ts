// JS ↔ Android WebView bridge contract (`window.FeedOverflowNative` & `window.__foNative`).
// Versioned (`getVersion() === 1`) and JSON-serialized where structured payloads cross
// `@JavascriptInterface`. Outside the Android shell, `getNativeBridge()` returns `null`
// and the web app runs its standard desktop / iOS PWA code paths untouched.
// Rationale: docs/plan-android-thin-client.md.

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
  audioStop(): void;
  audioRequestState(): void;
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
}

export interface FeedOverflowNativeCallbacks {
  onBack(): void;
  onAudioState(state: NativeAudioState): void;
  openArticle(articleId: string): void;
  openAddFeed(url: string): void;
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

export function registerNativeCallbacks(cbs: FeedOverflowNativeCallbacks): () => void {
  if (typeof window === 'undefined') return () => {};
  window.__foNative = cbs;
  return () => {
    if (window.__foNative === cbs) {
      delete window.__foNative;
    }
  };
}
