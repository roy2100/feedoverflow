import { afterEach, describe, expect, it, vi } from 'vitest';

import TrendChart from '../components/TrendChart';
import { store, useStore } from '../store';
import { fireEvent, render } from './testUtils';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('trend chart hover', () => {
  it('updates bar emphasis without replacing the SVG, and keeps its click handler working', () => {
    const disconnect = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private callback: ResizeObserverCallback) {}
        observe(target: Element) {
          Object.defineProperty(target, 'clientWidth', { configurable: true, value: 360 });
          this.callback([], this as unknown as ResizeObserver);
        }
        disconnect = disconnect;
      },
    );
    useStore.setState({
      selectedView: { type: 'trend', query: 'test', days: 7 },
      trend: {
        query: 'test',
        days: 7,
        matched: 5,
        buckets: [
          { date: '2026-12-27', count: 2, total: 10 },
          { date: '2026-12-28', count: 3, total: 10 },
        ],
      },
    });
    const selectDay = vi.spyOn(store, 'setTrendDay').mockImplementation(() => {});
    const { container, unmount } = render(<TrendChart />);
    const svg = container.querySelector('svg[role="img"]')!;
    const bars = Array.from(svg.querySelectorAll('path[fill]'));
    expect(bars).toHaveLength(2);

    fireEvent(svg, new MouseEvent('pointermove', { bubbles: true, clientX: 30 }));
    expect(container.querySelector('svg[role="img"]')).toBe(svg);
    expect(bars[0]).toHaveAttribute('fill', 'var(--accent)');
    fireEvent(svg, new MouseEvent('pointermove', { bubbles: true, clientX: 220 }));
    expect(container.querySelector('svg[role="img"]')).toBe(svg);
    expect(bars[0]).toHaveAttribute('fill', 'var(--accent-light)');
    expect(bars[1]).toHaveAttribute('fill', 'var(--accent)');
    expect(bars.every((bar) => bar.isConnected)).toBe(true);
    fireEvent.click(svg, { clientX: 220 });
    expect(selectDay).toHaveBeenCalledWith('2026-12-28');
    fireEvent.pointerLeave(svg);
    expect(bars[1]).toHaveAttribute('fill', 'var(--accent-light)');
    unmount();
    expect(disconnect).toHaveBeenCalledOnce();
  });
});
