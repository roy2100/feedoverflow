import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import App from '../App';
import { useStore } from '../store';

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
  it('animates forward and in-app back, but skips transition when hasUAVisualTransition is true', async () => {
    window.history.replaceState(null, '', '/?article=a1');
    render(<App />);

    await screen.findByText('Test Article');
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
