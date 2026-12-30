import { signal } from 'underreact';
import { afterEach, expect, it, vi } from 'vitest';

import ListPage from '../pages/ListPage';
import { store, useStore } from '../store';
import { fireEvent, render } from './testUtils';

vi.mock('../AudioContext', () => ({
  useAudio: () => ({
    currentEpisode: signal(null),
    isPlaying: signal(false),
    isBuffering: signal(false),
    onPlay: () => {},
  }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('keeps the mobile trend chart mounted when changing range and selecting a bar', () => {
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
      matched: 2,
      buckets: [{ date: '2026-12-27', count: 2, total: 10 }],
    },
    articles: [],
  });
  vi.spyOn(store, 'setTrendDays').mockImplementation((days) => {
    useStore.setState({ selectedView: { type: 'trend', query: 'test', days } });
  });
  vi.spyOn(store, 'setTrendDay').mockImplementation((day) => {
    useStore.setState({
      selectedView: { type: 'trend', query: 'test', days: 30, day: day ?? undefined },
    });
  });
  const { container, getByText, unmount } = render(<ListPage onNavigate={() => {}} />);
  const rangeButton = getByText('30天');
  fireEvent.click(rangeButton);
  expect(getByText('30天')).toBe(rangeButton);
  const svg = container.querySelector('svg[role="img"]')!;
  fireEvent.click(svg, { clientX: 30 });
  expect(store.setTrendDay).toHaveBeenCalledWith('2026-12-27');
  expect(getByText('30天')).toBe(rangeButton);
  expect(disconnect).not.toHaveBeenCalled();
  unmount();
  expect(disconnect).toHaveBeenCalledOnce();
});
