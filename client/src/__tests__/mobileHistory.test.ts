import { describe, it, expect } from 'vitest';

import { findBackEntryKey, readMobilePage } from '../lib/mobileHistory';

function entry(key: string, state: unknown) {
  return { key, getState: () => state };
}

describe('readMobilePage', () => {
  it('returns the stored panel and falls back to feeds for missing or foreign state', () => {
    expect(readMobilePage({ fo: 'article' })).toBe('article');
    expect(readMobilePage({ fo: 'list' })).toBe('list');
    expect(readMobilePage(null)).toBe('feeds');
    expect(readMobilePage(undefined)).toBe('feeds');
    expect(readMobilePage({ fo: 'unknown' })).toBe('feeds');
  });
});

describe('findBackEntryKey', () => {
  it('finds the nearest preceding entry at or above the target depth', () => {
    const entries = [
      entry('k1', { fo: 'feeds' }),
      entry('k2', { fo: 'list' }),
      entry('k3', { fo: 'article' }),
    ];
    expect(findBackEntryKey(entries, 2, 'list')).toBe('k2');
    expect(findBackEntryKey(entries, 2, 'feeds')).toBe('k1');
    expect(findBackEntryKey(entries, 1, 'feeds')).toBe('k1');
    expect(findBackEntryKey(entries, 0, 'feeds')).toBeNull();
  });

  it('lands on feeds when an intermediate list entry is absent', () => {
    const entries = [entry('k1', { fo: 'feeds' }), entry('k2', { fo: 'article' })];
    expect(findBackEntryKey(entries, 1, 'list')).toBe('k1');
  });

  it('treats foreign leftover entries as root', () => {
    const entries = [entry('k0', null), entry('k1', { fo: 'list' })];
    expect(findBackEntryKey(entries, 1, 'feeds')).toBe('k0');
  });
});
