import { signal, type ChildValue, type Context, type MaybeReactive } from 'underreact';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useSwipeBack } from '../hooks/useSwipeBack';
import { fireEvent, render } from './testUtils';

function Harness(
  {
    enabled = true,
    canGoBack = true,
    onBack = vi.fn(),
    children,
  }: {
    enabled?: MaybeReactive<boolean>;
    canGoBack?: MaybeReactive<boolean>;
    onBack?: () => void;
    children?: ChildValue;
  },
  ctx: Context,
) {
  const el = signal<HTMLDivElement | null>(null);
  useSwipeBack(ctx, { container: el, enabled, canGoBack, onBack });
  return (
    <div ref={(node) => el.set(node as HTMLDivElement | null)} data-testid="panels">
      {children}
    </div>
  );
}

function setWidth(el: HTMLElement, width: number) {
  Object.defineProperty(el, 'clientWidth', { configurable: true, value: width });
}

function touch(x: number, y: number) {
  return [{ clientX: x, clientY: y }];
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useSwipeBack', () => {
  it('tracks drag progress and commits when dragged past 35% of width', () => {
    const onBack = vi.fn();
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);

    const { getByTestId } = render(<Harness onBack={onBack} />);
    const el = getByTestId('panels');
    setWidth(el, 400);

    fireEvent.touchStart(el, { touches: touch(10, 100) });
    now = 50;
    fireEvent.touchMove(el, { touches: touch(170, 104) });

    expect(el.dataset.backGesturing).toBe('1');
    expect(el.style.getPropertyValue('--back-travel')).toBe('100%');
    expect(el.style.getPropertyValue('--back-progress')).toBe('0.4000');

    now = 100;
    fireEvent.touchEnd(el);
    expect(el.dataset.backGesturing).toBeUndefined();
    expect(el.style.getPropertyValue('--back-progress')).toBe('');
    expect(onBack).toHaveBeenCalledOnce();
  });

  it('commits on a quick rightward flick above velocity threshold', () => {
    const onBack = vi.fn();
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);

    const { getByTestId } = render(<Harness onBack={onBack} />);
    const el = getByTestId('panels');
    setWidth(el, 400);

    fireEvent.touchStart(el, { touches: touch(10, 100) });
    now = 16;
    fireEvent.touchMove(el, { touches: touch(30, 100) });
    now = 32;
    fireEvent.touchMove(el, { touches: touch(60, 100) });
    fireEvent.touchEnd(el);

    expect(onBack).toHaveBeenCalledOnce();
  });

  it('cancels without calling onBack when released slowly below threshold', () => {
    const onBack = vi.fn();
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);

    const { getByTestId } = render(<Harness onBack={onBack} />);
    const el = getByTestId('panels');
    setWidth(el, 400);

    fireEvent.touchStart(el, { touches: touch(10, 100) });
    now = 500;
    fireEvent.touchMove(el, { touches: touch(90, 100) });
    fireEvent.touchEnd(el);

    expect(el.dataset.backGesturing).toBeUndefined();
    expect(onBack).not.toHaveBeenCalled();
  });

  it('ignores gestures starting outside the left edge zone or moving vertically', () => {
    const onBack = vi.fn();
    const { getByTestId } = render(<Harness onBack={onBack} />);
    const el = getByTestId('panels');
    setWidth(el, 400);

    fireEvent.touchStart(el, { touches: touch(80, 100) });
    fireEvent.touchMove(el, { touches: touch(300, 100) });
    fireEvent.touchEnd(el);
    expect(el.dataset.backGesturing).toBeUndefined();
    expect(onBack).not.toHaveBeenCalled();

    fireEvent.touchStart(el, { touches: touch(10, 100) });
    fireEvent.touchMove(el, { touches: touch(12, 130) });
    fireEvent.touchMove(el, { touches: touch(200, 130) });
    fireEvent.touchEnd(el);
    expect(el.dataset.backGesturing).toBeUndefined();
    expect(onBack).not.toHaveBeenCalled();
  });

  it('ignores gestures when canGoBack is false or inside a horizontally scrolled element', () => {
    const onBack = vi.fn();
    const canGoBack = signal(false);
    const { getByTestId } = render(
      <Harness canGoBack={canGoBack} onBack={onBack}>
        <div data-testid="scroller" style={{ overflowX: 'auto' }} />
      </Harness>,
    );
    const el = getByTestId('panels');
    setWidth(el, 400);

    fireEvent.touchStart(el, { touches: touch(10, 100) });
    fireEvent.touchMove(el, { touches: touch(200, 100) });
    fireEvent.touchEnd(el);
    expect(onBack).not.toHaveBeenCalled();

    canGoBack.set(true);
    const scroller = getByTestId('scroller');
    Object.defineProperty(scroller, 'scrollWidth', { configurable: true, value: 600 });
    Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 300 });
    scroller.scrollLeft = 40;

    fireEvent.touchStart(scroller, { touches: touch(10, 100) });
    fireEvent.touchMove(scroller, { touches: touch(200, 100) });
    fireEvent.touchEnd(scroller);
    expect(onBack).not.toHaveBeenCalled();
  });

  it('rebinds listeners when the container remounts after toggling mobile/desktop branches', () => {
    const onBack = vi.fn();
    const isMobile = signal(true);
    const authed = signal(false);

    function RemountHarness(_props: Record<string, never>, ctx: Context) {
      const container = signal<HTMLDivElement | null>(null);
      ctx.watch(isMobile, (m) => {
        if (!m) container.set(null);
      });
      useSwipeBack(ctx, {
        container,
        enabled: () => isMobile.get() && authed.get(),
        canGoBack: true,
        onBack,
      });
      return (
        <>
          {() => {
            if (!authed.get()) return <div />;
            if (!isMobile.get()) return <div data-testid="desktop" />;
            return (
              <div
                ref={(node) => container.set(node as HTMLDivElement | null)}
                data-testid="panels"
              />
            );
          }}
        </>
      );
    }

    const { getByTestId } = render(<RemountHarness />);
    authed.set(true);

    // Switch to desktop (destroys original panels element) and back to mobile (mounts a new one).
    isMobile.set(false);
    isMobile.set(true);

    const newEl = getByTestId('panels');
    setWidth(newEl, 400);
    fireEvent.touchStart(newEl, { touches: touch(10, 100) });
    fireEvent.touchMove(newEl, { touches: touch(200, 100) });
    fireEvent.touchEnd(newEl);

    expect(onBack).toHaveBeenCalledOnce();
  });
});
