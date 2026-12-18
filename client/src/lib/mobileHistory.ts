import type { MobilePage } from '../types';

// Minimal DOM declarations for the Navigation API (not yet bundled in TS 5.9's
// lib.dom.d.ts). Targets Chrome/Edge 118+ and Safari/iOS 26.2+; no iOS < 26.2
// or legacy History API fallback.
declare global {
  interface NavigationHistoryEntry {
    readonly key: string;
    readonly id: string;
    readonly url: string | null;
    readonly index: number;
    readonly sameDocument: boolean;
    getState(): unknown;
  }

  interface NavigationDestination {
    readonly url: string;
    readonly key: string;
    readonly id: string;
    readonly index: number;
    readonly sameDocument: boolean;
    getState(): unknown;
  }

  interface NavigationInterceptOptions {
    handler?: () => void | Promise<void>;
    focusReset?: 'after-transition' | 'manual';
    scroll?: 'after-transition' | 'manual';
  }

  interface NavigateEvent extends Event {
    readonly navigationType: 'push' | 'replace' | 'reload' | 'traverse';
    readonly destination: NavigationDestination;
    readonly canIntercept: boolean;
    readonly userInitiated: boolean;
    readonly hashChange: boolean;
    readonly downloadRequest: string | null;
    readonly formData: FormData | null;
    readonly hasUAVisualTransition: boolean;
    readonly info: unknown;
    intercept(options?: NavigationInterceptOptions): void;
  }

  interface NavigationResult {
    committed: Promise<NavigationHistoryEntry>;
    finished: Promise<NavigationHistoryEntry>;
  }

  interface NavigationNavigateOptions {
    state?: unknown;
    history?: 'auto' | 'push' | 'replace';
    info?: unknown;
  }

  interface Navigation extends EventTarget {
    readonly currentEntry: NavigationHistoryEntry | null;
    entries(): NavigationHistoryEntry[];
    updateCurrentEntry(options: { state: unknown }): void;
    navigate(url: string, options?: NavigationNavigateOptions): NavigationResult;
    traverseTo(key: string, options?: { info?: unknown }): NavigationResult;
    addEventListener(
      type: 'navigate',
      listener: (event: NavigateEvent) => void,
      options?: boolean | AddEventListenerOptions,
    ): void;
    addEventListener(
      type: string,
      callback: EventListenerOrEventListenerObject | null,
      options?: boolean | AddEventListenerOptions,
    ): void;
    removeEventListener(
      type: 'navigate',
      listener: (event: NavigateEvent) => void,
      options?: boolean | EventListenerOptions,
    ): void;
    removeEventListener(
      type: string,
      callback: EventListenerOrEventListenerObject | null,
      options?: boolean | EventListenerOptions,
    ): void;
  }

  interface Window {
    navigation: Navigation;
  }
}

// Panel nesting depth (订阅源 → 列表 → 文章). Drives the translateX math in App and
// tells navigation which way a move goes.
export const PANEL_DEPTH: Record<MobilePage, number> = { feeds: 0, list: 1, article: 2 };

export interface MobileHistoryState {
  fo: MobilePage;
}

// The panel an entry shows. Entries without our state (e.g. a leftover from an
// earlier load or build) fall back to the root.
export function readMobilePage(state: unknown): MobilePage {
  const fo = (state as Partial<MobileHistoryState> | null)?.fo;
  return fo !== undefined && fo in PANEL_DEPTH ? fo : 'feeds';
}

// Find the nearest entry before `currentIndex` whose panel depth is at or above
// `target`, so `navigation.traverseTo(key)` is exact and idempotent (unlike
// relative `history.go(-n)`).
export function findBackEntryKey(
  entries: readonly Pick<NavigationHistoryEntry, 'key' | 'getState'>[],
  currentIndex: number,
  target: MobilePage,
): string | null {
  for (let i = Math.min(currentIndex - 1, entries.length - 1); i >= 0; i--) {
    if (PANEL_DEPTH[readMobilePage(entries[i].getState())] <= PANEL_DEPTH[target]) {
      return entries[i].key;
    }
  }
  return null;
}

// Suppress expected AbortError rejections when a newer navigation supersedes an
// in-flight one.
export function ignoreAbort(result: NavigationResult): void {
  result.committed.catch(() => {});
  result.finished.catch(() => {});
}
