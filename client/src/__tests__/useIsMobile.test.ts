import { afterEach, describe, expect, it, vi } from 'vitest';

import { useIsMobile } from '../hooks/useIsMobile';
import { renderHook } from './testUtils';

function setViewport(width: number, height = 768) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
  Object.defineProperty(window, 'innerHeight', {
    configurable: true,
    writable: true,
    value: height,
  });
}

function setCoarsePointer(coarse: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn((query: string) => ({
      matches: query === '(pointer: coarse)' ? coarse : false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
}

afterEach(() => {
  setViewport(1024, 768); // restore jsdom default
  Reflect.deleteProperty(window, 'matchMedia');
});

describe('useIsMobile', () => {
  it('returns false on a wide viewport (> 768)', () => {
    setViewport(1200, 800);
    const { result } = renderHook((ctx) => useIsMobile(ctx));
    expect(result.get()).toBe(false);
  });

  it('returns true on a narrow viewport (< 768)', () => {
    setViewport(375, 812);
    const { result } = renderHook((ctx) => useIsMobile(ctx));
    expect(result.get()).toBe(true);
  });

  it('treats exactly 768 as mobile (boundary)', () => {
    setViewport(768, 1024);
    const { result } = renderHook((ctx) => useIsMobile(ctx));
    expect(result.get()).toBe(true);
  });

  it('stays mobile on a phone in landscape (wide but short with coarse pointer)', () => {
    // iPhone 11 landscape: 896×414
    setViewport(896, 414);
    setCoarsePointer(true);
    const { result } = renderHook((ctx) => useIsMobile(ctx));
    expect(result.get()).toBe(true);
  });

  it('stays desktop on a short desktop window (fine pointer)', () => {
    setViewport(1200, 414);
    setCoarsePointer(false);
    const { result } = renderHook((ctx) => useIsMobile(ctx));
    expect(result.get()).toBe(false);
  });

  it('stays desktop on a tablet in landscape (coarse pointer, tall viewport)', () => {
    // iPad mini landscape: 1133×744
    setViewport(1133, 744);
    setCoarsePointer(true);
    const { result } = renderHook((ctx) => useIsMobile(ctx));
    expect(result.get()).toBe(false);
  });

  it('updates when the window is resized', () => {
    setViewport(1200, 800);
    const { result } = renderHook((ctx) => useIsMobile(ctx));
    expect(result.get()).toBe(false);

    setViewport(400, 800);
    window.dispatchEvent(new Event('resize'));
    expect(result.get()).toBe(true);

    setViewport(1000, 800);
    window.dispatchEvent(new Event('resize'));
    expect(result.get()).toBe(false);
  });

  it('removes the resize listener on unmount', () => {
    setViewport(1200, 800);
    const { result, unmount } = renderHook((ctx) => useIsMobile(ctx));
    unmount();

    // After unmount the stale hook must not react to resize events.
    setViewport(400, 800);
    window.dispatchEvent(new Event('resize'));
    expect(result.get()).toBe(false);
  });
});
