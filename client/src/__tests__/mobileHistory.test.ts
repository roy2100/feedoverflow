import { describe, it, expect } from 'vitest';

import {
  isIosWebKit,
  pathTo,
  readMobilePage,
  readMobilePath,
  stepsBackTo,
} from '../lib/mobileHistory';

describe('readMobilePath', () => {
  it('falls back to the root for a missing or foreign state', () => {
    expect(readMobilePath(null)).toEqual(['feeds']);
    expect(readMobilePath({ fo: 'list' })).toEqual(['feeds']);
    expect(readMobilePath({ path: ['feeds', 'bogus'] })).toEqual(['feeds']);
  });

  it('keeps only known panels from a stored path', () => {
    expect(readMobilePath({ path: ['feeds', 'list', 'article'] })).toEqual([
      'feeds',
      'list',
      'article',
    ]);
  });
});

describe('readMobilePage', () => {
  it('reads the shown panel, defaulting to the root', () => {
    expect(readMobilePage({ fo: 'article', path: ['feeds', 'list', 'article'] })).toBe('article');
    expect(readMobilePage(null)).toBe('feeds');
    expect(readMobilePage({ fo: 'nope' })).toBe('feeds');
  });
});

describe('pathTo', () => {
  it('appends the target and marks it as shown', () => {
    expect(pathTo(['feeds'], 'list')).toEqual({ fo: 'list', path: ['feeds', 'list'] });
  });
});

describe('stepsBackTo', () => {
  it('is 0 for the current panel or a deeper one (a push, not a traversal)', () => {
    expect(stepsBackTo(['feeds', 'list'], 'list')).toBe(0);
    expect(stepsBackTo(['feeds', 'list'], 'article')).toBe(0);
  });

  it('counts one step per panel back to a shallower target', () => {
    expect(stepsBackTo(['feeds', 'list', 'article'], 'list')).toBe(1);
    expect(stepsBackTo(['feeds', 'list', 'article'], 'feeds')).toBe(2);
  });

  it('lands on the nearest shallower entry when the target is not on the stack', () => {
    // Deep link: article opened over the root, no 列表 ever pushed.
    expect(stepsBackTo(['feeds', 'article'], 'list')).toBe(1);
  });
});

describe('isIosWebKit', () => {
  const nav = (userAgent: string, platform = '', maxTouchPoints = 0) => ({
    userAgent,
    platform,
    maxTouchPoints,
  });

  it('detects iPhone and iPad user agents', () => {
    expect(isIosWebKit(nav('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)'))).toBe(true);
    expect(isIosWebKit(nav('Mozilla/5.0 (iPad; CPU OS 26_0 like Mac OS X)'))).toBe(true);
  });

  it('detects iPadOS requesting the desktop site', () => {
    expect(isIosWebKit(nav('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 5))).toBe(
      true,
    );
  });

  it('does not match Android or desktop Mac', () => {
    expect(isIosWebKit(nav('Mozilla/5.0 (Linux; Android 14; Pixel 8)', 'Linux armv8l', 5))).toBe(
      false,
    );
    expect(isIosWebKit(nav('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 0))).toBe(
      false,
    );
  });
});
