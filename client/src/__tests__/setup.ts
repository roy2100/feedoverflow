import '@testing-library/jest-dom';
import { beforeEach } from 'vitest';

// jsdom does not implement the Navigation API yet; install a minimal spec-shaped
// implementation before every test so `<App />` and navigation helpers run against
// the real `window.navigation` contract (including `hasUAVisualTransition`).
interface MockEntry extends NavigationHistoryEntry {
  _state: unknown;
}

function makeEntry(key: string, url: string, index: number, state: unknown): MockEntry {
  return Object.assign(new EventTarget(), {
    key,
    id: `${key}-${index}`,
    url,
    index,
    sameDocument: true,
    ondispose: null,
    _state: state,
    getState() {
      return this._state === undefined ? undefined : structuredClone(this._state);
    },
  });
}

export interface MockNavigation extends Navigation {
  __simulateUATraverse(key: string): void;
}

function installMockNavigation(): MockNavigation {
  const target = new EventTarget();
  let seq = 0;
  const nextKey = () => `k${++seq}`;
  let list: MockEntry[] = [makeEntry(nextKey(), window.location.href, 0, undefined)];
  let idx = 0;

  const dispatchNavigate = (
    navigationType: NavigateEvent['navigationType'],
    dest: MockEntry,
    hasUAVisualTransition: boolean,
    info: unknown,
    commit: () => void,
  ): NavigationResult => {
    let interceptOpts: NavigationInterceptOptions | undefined;
    const event = Object.assign(new Event('navigate', { cancelable: true }), {
      navigationType,
      destination: {
        url: dest.url ?? window.location.href,
        key: dest.key,
        id: dest.id,
        index: dest.index,
        sameDocument: true,
        getState: () => dest.getState(),
      },
      canIntercept: true,
      userInitiated: hasUAVisualTransition,
      hashChange: false,
      downloadRequest: null,
      formData: null,
      hasUAVisualTransition,
      info,
      intercept(opts: NavigationInterceptOptions = {}) {
        interceptOpts = opts;
      },
    }) as NavigateEvent;

    target.dispatchEvent(event);
    if (event.defaultPrevented || !interceptOpts) {
      const entry = list[idx];
      return { committed: Promise.resolve(entry), finished: Promise.resolve(entry) };
    }
    commit();
    const committedEntry = list[idx];
    const finished = Promise.resolve()
      .then(() => interceptOpts?.handler?.())
      .then(() => committedEntry);
    return { committed: Promise.resolve(committedEntry), finished };
  };

  const nav = Object.assign(target, {
    entries: () => list.slice(),
    updateCurrentEntry({ state }: { state: unknown }) {
      list[idx]._state = state;
    },
    navigate(url: string, options: NavigationNavigateOptions = {}): NavigationResult {
      const resolved = new URL(url, window.location.href).href;
      const mode = options.history === 'replace' ? 'replace' : 'push';
      const newIdx = mode === 'replace' ? idx : idx + 1;
      const dest = makeEntry(
        mode === 'replace' ? list[idx].key : nextKey(),
        resolved,
        newIdx,
        options.state,
      );
      return dispatchNavigate(mode, dest, false, options.info, () => {
        if (mode === 'replace') {
          list[idx] = dest;
          window.history.replaceState(options.state ?? null, '', resolved);
        } else {
          list = [...list.slice(0, idx + 1), dest];
          idx = newIdx;
          window.history.pushState(options.state ?? null, '', resolved);
        }
      });
    },
    traverseTo(key: string, options: { info?: unknown } = {}): NavigationResult {
      const targetIdx = list.findIndex((e) => e.key === key);
      if (targetIdx < 0 || targetIdx === idx) {
        const cur = list[idx];
        return { committed: Promise.resolve(cur), finished: Promise.resolve(cur) };
      }
      const dest = list[targetIdx];
      return dispatchNavigate('traverse', dest, false, options.info, () => {
        idx = targetIdx;
      });
    },
    __simulateUATraverse(key: string) {
      const targetIdx = list.findIndex((e) => e.key === key);
      if (targetIdx < 0 || targetIdx === idx) return;
      const dest = list[targetIdx];
      dispatchNavigate('traverse', dest, true, undefined, () => {
        idx = targetIdx;
      });
    },
  }) as unknown as MockNavigation;

  Object.defineProperty(nav, 'currentEntry', {
    configurable: true,
    get: () => list[idx] ?? null,
  });

  Object.defineProperty(window, 'navigation', {
    configurable: true,
    writable: true,
    value: nav,
  });
  return nav;
}

beforeEach(() => {
  if (typeof window !== 'undefined') installMockNavigation();
});
