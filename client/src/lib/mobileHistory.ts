import type { MobilePage } from '../types';

// Panel nesting depth (订阅源 → 列表 → 文章). Drives the translateX math in App and
// tells navigation which way a move goes.
export const PANEL_DEPTH: Record<MobilePage, number> = { feeds: 0, list: 1, article: 2 };

// On Android (PWA and WebView APK), mobile panel navigation lives in browser
// history (`pushState` / `history.go`) so system back walks the panels.
// On iOS WebKit, we deliberately do NOT push history entries: WebKit's native
// swipe-back displays a static snapshot and locks out consecutive swipes until
// the snapshot is removed (causing an un-highlighted → highlighted flash and a
// pause between back swipes). iOS uses plain React state + `useSwipeBack` instead.
// Each Android history entry carries the full panel path so stale closures and
// leftover entries from earlier loads still resolve safely.
export interface MobileHistoryState {
  fo: MobilePage;
  path: MobilePage[];
}

const ROOT: MobilePage[] = ['feeds'];

export function readMobilePath(state: unknown): MobilePage[] {
  const raw = (state as Partial<MobileHistoryState> | null)?.path;
  if (!Array.isArray(raw)) return ROOT;
  const path = raw.filter((p): p is MobilePage => p in PANEL_DEPTH);
  return path.length > 0 ? path : ROOT;
}

export function pathTo(path: MobilePage[], target: MobilePage): MobileHistoryState {
  return { fo: target, path: [...path, target] };
}

// How many history steps back reach `target` from the end of `path`. Returns 0
// when `target` is the current panel or deeper.
export function stepsBackTo(path: MobilePage[], target: MobilePage): number {
  const current = path[path.length - 1];
  if (PANEL_DEPTH[target] >= PANEL_DEPTH[current]) return 0;
  let j = path.length - 1;
  while (j > 0 && PANEL_DEPTH[path[j]] > PANEL_DEPTH[target]) j--;
  return path.length - 1 - j;
}

// The panel an entry shows. Entries without our state fall back to the root.
export function readMobilePage(state: unknown): MobilePage {
  const fo = (state as Partial<MobileHistoryState> | null)?.fo;
  return fo !== undefined && fo in PANEL_DEPTH ? fo : 'feeds';
}

// Includes iPadOS desktop-mode UA (`MacIntel` with multi-touch).
export function isIosWebKit(
  nav: Pick<Navigator, 'userAgent' | 'platform' | 'maxTouchPoints'>,
): boolean {
  return (
    /iPad|iPhone|iPod/.test(nav.userAgent) ||
    (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1)
  );
}

// Evaluated once at module import: `playbackResume.test.tsx` stubs `navigator`
// with `Object.create(navigator)` during tests, and it never changes at runtime.
export const IS_IOS_WEBKIT = typeof navigator !== 'undefined' && isIosWebKit(navigator);
