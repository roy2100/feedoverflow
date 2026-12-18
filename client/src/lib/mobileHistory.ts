import type { MobilePage } from '../types';

// Panel nesting depth (订阅源 → 列表 → 文章). Drives the translateX math in App and
// tells navigation which way a move goes.
export const PANEL_DEPTH: Record<MobilePage, number> = { feeds: 0, list: 1, article: 2 };

// Mobile panel navigation lives in browser history, so the platform's own back
// paths (iOS edge-swipe, the in-app ← via history, Android system back in the
// installed PWA) walk the panels. Each history entry carries the full panel path
// that led to it: `fo` is the panel it shows, `path` is every panel from the root.
// Keeping the path in the state (not in a side array) means a popstate into an
// entry left over from an earlier load still knows where it stands.
// Rationale and the iOS bugs this design guards against: docs/plan-mobile-back-navigation.md.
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
// when `target` is the current panel or deeper (a push, not a traversal).
// Going shallower lands on the nearest entry at or above `target`'s depth, so a
// deep link that opened an article over the root (path [feeds, article]) steps
// back to feeds rather than to a 列表 that was never on the stack.
export function stepsBackTo(path: MobilePage[], target: MobilePage): number {
  const current = path[path.length - 1];
  if (PANEL_DEPTH[target] >= PANEL_DEPTH[current]) return 0;
  let j = path.length - 1;
  while (j > 0 && PANEL_DEPTH[path[j]] > PANEL_DEPTH[target]) j--;
  return path.length - 1 - j;
}

// The panel an entry shows. Entries without our state (a leftover from an earlier
// build, or a null from a stripped `?article=` cleanup) fall back to the root.
export function readMobilePage(state: unknown): MobilePage {
  const fo = (state as Partial<MobileHistoryState> | null)?.fo;
  return fo !== undefined && fo in PANEL_DEPTH ? fo : 'feeds';
}

// iOS WebKit runs its own edge-swipe as a native animation of the same history
// pop, so a CSS slide on top of an unsolicited `popstate` is what produced the
// frozen/overlapping panels (docs/issue-ios-swipe-back-scroll-stuck.md). Forward
// pushes and programmatic `history.go` (in-app ←) have no native gesture and
// still animate; Android always animates because its predictive-back gesture is
// finished by that transition.
export function isIosWebKit(
  nav: Pick<Navigator, 'userAgent' | 'platform' | 'maxTouchPoints'>,
): boolean {
  return (
    /iPad|iPhone|iPod/.test(nav.userAgent) ||
    (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1)
  );
}

// Decided once per device, at import. Read at render time, the jsdom test stub
// (Object.create(navigator)) throws on the getter, and it never changes anyway.
export const IS_IOS_WEBKIT = typeof navigator !== 'undefined' && isIosWebKit(navigator);
