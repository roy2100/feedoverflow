import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import App from '../App';
import { useStore } from '../store';
import { fireEvent, render, screen, waitFor, within } from './testUtils';

function jsonRes(body: unknown) {
  return { ok: true, status: 200, json: () => Promise.resolve(body) } as unknown as Response;
}

function panel(index: 0 | 1 | 2): HTMLElement {
  const el = document.querySelector(`div[style*="z-index: ${index + 1}"]`);
  if (!el) throw new Error(`panel ${index} not rendered`);
  return el as HTMLElement;
}

const ARTICLE = {
  id: 'a1',
  feedId: 'f1',
  feedName: 'HN',
  title: 'Test Article',
  summary: '',
  content: '<p>body</p>',
  link: 'https://example.com/a1',
  pubDate: '2026-07-25T00:00:00Z',
  author: '',
  audioUrl: '',
  audioDuration: '',
  isStarred: false,
};

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 375 });
  window.history.replaceState(null, '', '/');
  useStore.setState({
    feeds: [],
    articles: [],
    selectedView: { type: 'today' },
    selectedArticle: null,
    loadingArticles: false,
    starredCount: 0,
    lastListView: { type: 'today' },
  });
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/auth-check')) return Promise.resolve(jsonRes({ authed: true }));
      if (url.includes('/api/starred/count')) return Promise.resolve(jsonRes({ count: 0 }));
      if (url.includes('/api/feeds'))
        return Promise.resolve(jsonRes([{ id: 'f1', name: 'HN', url: 'https://hn.example/rss' }]));
      if (url.includes('/api/today')) return Promise.resolve(jsonRes({ articles: [ARTICLE] }));
      if (url.includes('/api/fetch-content'))
        return Promise.resolve(jsonRes({ content: '<p>Extracted full body</p>' }));
      if (url.includes('/api/articles/') && url.includes('/content'))
        return Promise.resolve(jsonRes({ content: ARTICLE.content }));
      if (url.includes('/api/articles/')) return Promise.resolve(jsonRes({ article: ARTICLE }));
      return Promise.resolve(jsonRes({}));
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('mobile navigation via History API + hasUAVisualTransition', () => {
  it('preserves the reader, extracted content, and list row across repeated star toggles', async () => {
    window.history.replaceState(null, '', '/?article=a1');
    render(<App />);
    await waitFor(() => expect(panel(2).style.transform).toBe('translateX(0)'));
    const reader = document.querySelector<HTMLElement>('.reader-selectable')!;
    const row = document.querySelector('[data-id="a1"]');
    expect(row).not.toBeNull();
    fireEvent.click(within(reader).getByRole('button', { name: '全文' }));
    const body = await screen.findByText('Extracted full body');
    reader.scrollTop = 180;

    fireEvent.click(within(reader).getByLabelText('收藏'));
    expect(useStore.getState().selectedArticle?.isStarred).toBe(true);
    expect(document.querySelector('.reader-selectable')).toBe(reader);
    expect(document.querySelector('[data-id="a1"]')).toBe(row);
    expect(reader.scrollTop).toBe(180);
    expect(screen.getByText('Extracted full body')).toBe(body);

    fireEvent.click(within(reader).getByLabelText('取消收藏'));
    expect(useStore.getState().selectedArticle?.isStarred).toBe(false);
    expect(document.querySelector('.reader-selectable')).toBe(reader);
    expect(document.querySelector('[data-id="a1"]')).toBe(row);
    expect(screen.getByText('Extracted full body')).toBe(body);
  });

  it('animates forward and in-app back, but skips transition when hasUAVisualTransition is true', async () => {
    window.history.replaceState(null, '', '/?article=a1');
    render(<App />);

    await screen.findByRole('heading', { name: 'Test Article' });
    await waitFor(() => expect(panel(2).style.transform).toBe('translateX(0)'));
    expect(panel(2).style.transition).not.toBe('none');

    // In-app ← triggers history.go(-1) with hasUAVisualTransition = false/undefined: keeps the slide.
    fireEvent.click(screen.getByText('文章列表'));
    await waitFor(() => expect(panel(2).style.transform).toBe('translateX(100%)'));
    expect(panel(2).style.transition).not.toBe('none');

    // Native edge-swipe / predictive back sets hasUAVisualTransition = true: skips CSS slide.
    const swipeEvent = new PopStateEvent('popstate', {
      state: { fo: 'feeds', path: ['feeds'] },
    });
    Object.defineProperty(swipeEvent, 'hasUAVisualTransition', { value: true });
    window.dispatchEvent(swipeEvent);
    await waitFor(() => expect(panel(1).style.transform).toBe('translateX(100%)'));
    expect(panel(1).style.transition).toBe('none');
  });
});
