import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import App from '../App';
import FeedsPanel from '../components/FeedsPanel';
import {
  getNativeBridge,
  isNativeAndroid,
  registerNativeCallbacks,
  type FeedOverflowNativeBridge,
} from '../lib/nativeBridge';
import { __resetProgressCache, loadProgress } from '../lib/playbackProgress';
import { useStore } from '../store';
import type { Article } from '../types';

vi.mock('../lib/push', () => ({
  ensureSubscribed: vi.fn().mockResolvedValue(undefined),
  unsubscribeDevice: vi.fn().mockResolvedValue(undefined),
  currentSubscription: vi.fn().mockResolvedValue(null),
  deviceCount: vi.fn().mockResolvedValue(1),
  pushBlocker: vi.fn().mockReturnValue('unsupported'),
}));

const ARTICLE: Article = {
  id: 'art-1',
  feedId: 'f1',
  feedName: 'HN',
  title: 'Android Bridge Article',
  summary: '',
  content: '<p>hello</p>',
  link: 'https://example.com/art-1',
  pubDate: '2026-07-25T00:00:00Z',
  author: '',
  audioUrl: '',
  audioDuration: '',
  isStarred: false,
};

function makeBridge(): FeedOverflowNativeBridge {
  return {
    getVersion: vi.fn(() => 1),
    webReady: vi.fn(),
    setCanGoBack: vi.fn(),
    audioPlayEpisode: vi.fn(),
    audioPlay: vi.fn(),
    audioPause: vi.fn(),
    audioSeek: vi.fn(),
    audioSetSpeed: vi.fn(),
    audioSetSkipSilence: vi.fn(),
    audioSetSleepTimer: vi.fn(),
    audioStop: vi.fn(),
    audioRequestState: vi.fn(),
    getNativePushEnabled: vi.fn(() => false),
    setNativePushEnabled: vi.fn(),
    openImageViewer: vi.fn(),
    share: vi.fn(),
    saveTextFile: vi.fn(),
    openServerSettings: vi.fn(),
  };
}

function jsonRes(body: unknown) {
  return { ok: true, status: 200, json: () => Promise.resolve(body) } as unknown as Response;
}

function installFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/auth-check')) return Promise.resolve(jsonRes({ authed: true }));
      if (url.includes('/api/starred/count')) return Promise.resolve(jsonRes({ count: 0 }));
      if (url.includes('/api/podcast-progress')) return Promise.resolve(jsonRes({ progress: {} }));
      if (url.includes('/api/feeds/export-opml')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: () => Promise.resolve('<opml version="2.0"/>'),
        } as unknown as Response);
      }
      if (url.includes('/api/feeds')) {
        return Promise.resolve(jsonRes([{ id: 'f1', name: 'HN', url: 'https://hn.example/rss' }]));
      }
      if (url.includes('/api/today')) return Promise.resolve(jsonRes({ articles: [ARTICLE] }));
      if (url.includes('/api/articles/') && url.includes('/content')) {
        return Promise.resolve(jsonRes({ content: ARTICLE.content }));
      }
      if (url.includes('/api/articles/')) return Promise.resolve(jsonRes({ article: ARTICLE }));
      return Promise.resolve(jsonRes({}));
    }),
  );
}

function panelTransform(zIndex: number): string {
  const el = document.querySelector(`div[style*="z-index: ${zIndex}"]`) as HTMLElement | null;
  if (!el) throw new Error(`panel z-index ${zIndex} not rendered`);
  return el.style.transform;
}

beforeEach(() => {
  delete window.FeedOverflowNative;
  delete window.__foNative;
  __resetProgressCache();
  useStore.setState({
    feeds: [],
    collections: [],
    articles: [],
    selectedView: { type: 'today' },
    selectedArticle: null,
    loadingArticles: false,
    starredCount: 0,
    lastListView: { type: 'today' },
  });
});

afterEach(() => {
  delete window.FeedOverflowNative;
  delete window.__foNative;
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1024 });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('nativeBridge detection & registration', () => {
  it('returns null when window.FeedOverflowNative is absent or malformed', () => {
    expect(getNativeBridge()).toBeNull();
    expect(isNativeAndroid()).toBe(false);

    (window as unknown as { FeedOverflowNative: unknown }).FeedOverflowNative = {};
    expect(getNativeBridge()).toBeNull();
    expect(isNativeAndroid()).toBe(false);
  });

  it('detects a valid bridge and cleans up window.__foNative safely', () => {
    const bridge = makeBridge();
    window.FeedOverflowNative = bridge;
    expect(getNativeBridge()).toBe(bridge);
    expect(isNativeAndroid()).toBe(true);

    const cbs1 = {
      onBack: vi.fn(),
      onAudioState: vi.fn(),
      openArticle: vi.fn(),
      openAddFeed: vi.fn(),
    };
    const cbs2 = {
      onBack: vi.fn(),
      onAudioState: vi.fn(),
      openArticle: vi.fn(),
      openAddFeed: vi.fn(),
    };

    const cleanup1 = registerNativeCallbacks(cbs1);
    expect(window.__foNative).toBe(cbs1);

    const cleanup2 = registerNativeCallbacks(cbs2);
    expect(window.__foNative).toBe(cbs2);

    // Out-of-order cleanup must not wipe a newer registration.
    cleanup1();
    expect(window.__foNative).toBe(cbs2);

    cleanup2();
    expect(window.__foNative).toBeUndefined();
  });
});

describe('App native Android bridge wiring', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 375 });
    installFetch();
  });

  it('registers callbacks, signals webReady + audioRequestState, and re-hydrates player from native state', async () => {
    const bridge = makeBridge();
    window.FeedOverflowNative = bridge;

    render(<App />);

    await waitFor(() => expect(bridge.webReady).toHaveBeenCalledOnce());
    expect(bridge.audioRequestState).toHaveBeenCalledOnce();
    expect(window.__foNative).toBeDefined();

    // Native service reports an episode already playing on cold reopen.
    act(() => {
      window.__foNative!.onAudioState({
        episode: {
          id: 'bg-ep',
          title: 'Background Episode',
          feedName: 'Podcast Feed',
          audioUrl: 'https://example.com/bg.mp3',
          audioDuration: '25:00',
        },
        isPlaying: true,
        isBuffering: false,
        position: 180,
        duration: 1500,
        speed: 1.5,
      });
    });

    expect(await screen.findByText('Background Episode')).toBeInTheDocument();
    expect(loadProgress('bg-ep')).toBe(180);

    // Native-only skip-silence and sleep-timer controls work in PodcastPlayer.
    fireEvent.click(screen.getByText('跳过静音'));
    expect(bridge.audioSetSkipSilence).toHaveBeenCalledWith(true);

    fireEvent.click(screen.getByText('定时'));
    expect(bridge.audioSetSleepTimer).toHaveBeenCalledWith(15);
    expect(screen.getByText('15分')).toBeInTheDocument();

    fireEvent.click(screen.getByText('15分'));
    expect(bridge.audioSetSleepTimer).toHaveBeenCalledWith(30);

    // Native stops playback -> mini-player disappears.
    act(() => {
      window.__foNative!.onAudioState({
        episode: null,
        isPlaying: false,
        isBuffering: false,
        position: 0,
        duration: 0,
        speed: 1,
      });
    });

    await waitFor(() => expect(screen.queryByText('Background Episode')).not.toBeInTheDocument());
  });

  it('pushes setCanGoBack and unwinds modal sub-views and mobile panels on onBack()', async () => {
    const bridge = makeBridge();
    window.FeedOverflowNative = bridge;

    render(<App />);
    await waitFor(() => expect(bridge.webReady).toHaveBeenCalledOnce());

    // Root feeds panel: cannot go back.
    expect(vi.mocked(bridge.setCanGoBack).mock.calls.at(-1)?.[0]).toBe(false);

    // openArticle jumps straight to reader panel (depth 2).
    await act(async () => {
      window.__foNative!.openArticle('art-1');
    });
    await waitFor(() => expect(panelTransform(3)).toBe('translateX(0)'));
    expect(vi.mocked(bridge.setCanGoBack).mock.calls.at(-1)?.[0]).toBe(true);

    // openAddFeed opens ManageModal pre-filled on top of the reader.
    act(() => {
      window.__foNative!.openAddFeed('https://shared.example/rss');
    });
    const urlInput = (await screen.findByPlaceholderText(/feed\.xml/)) as HTMLInputElement;
    expect(urlInput.value).toBe('https://shared.example/rss');

    // Back #1: closes the modal (entered straight into add-feed sub-view).
    act(() => {
      window.__foNative!.onBack();
    });
    await waitFor(() => expect(screen.queryByPlaceholderText(/feed\.xml/)).not.toBeInTheDocument());
    expect(panelTransform(3)).toBe('translateX(0)');

    // Back #2: reader -> list.
    act(() => {
      window.__foNative!.onBack();
    });
    await waitFor(() => expect(panelTransform(3)).toBe('translateX(100%)'));
    expect(panelTransform(2)).toBe('translateX(0)');
    expect(vi.mocked(bridge.setCanGoBack).mock.calls.at(-1)?.[0]).toBe(true);

    // Back #3: list -> feeds (root).
    act(() => {
      window.__foNative!.onBack();
    });
    await waitFor(() => expect(panelTransform(1)).toBe('translateX(0)'));
    expect(vi.mocked(bridge.setCanGoBack).mock.calls.at(-1)?.[0]).toBe(false);
  });

  it('tracks predictive back progress on mobile panels and clears on cancel or commit', async () => {
    const bridge = makeBridge();
    window.FeedOverflowNative = bridge;

    render(<App />);
    await waitFor(() => expect(bridge.webReady).toHaveBeenCalledOnce());

    await act(async () => {
      window.__foNative!.openArticle('art-1');
    });
    await waitFor(() => expect(panelTransform(3)).toBe('translateX(0)'));

    const container = document.querySelector('.mobile-panels') as HTMLElement;
    expect(container).not.toBeNull();

    act(() => {
      window.__foNative!.onBackProgress?.(0.45);
    });
    expect(container.dataset.backGesturing).toBe('1');
    expect(container.style.getPropertyValue('--back-progress')).toBe('0.450');

    act(() => {
      window.__foNative!.onBackCancel?.();
    });
    expect(container.dataset.backGesturing).toBeUndefined();
    expect(container.style.getPropertyValue('--back-progress')).toBe('');
    expect(panelTransform(3)).toBe('translateX(0)');

    // Commit after dragging clears gesture state and steps back to list.
    act(() => {
      window.__foNative!.onBackProgress?.(0.75);
      window.__foNative!.onBack();
    });
    expect(container.dataset.backGesturing).toBeUndefined();
    await waitFor(() => expect(panelTransform(3)).toBe('translateX(100%)'));
    expect(panelTransform(2)).toBe('translateX(0)');
  });

  it('routes App Shortcut openView calls to podcast/starred/today and search focus', async () => {
    const bridge = makeBridge();
    window.FeedOverflowNative = bridge;

    render(<App />);
    await waitFor(() => expect(bridge.webReady).toHaveBeenCalledOnce());

    await act(async () => {
      window.__foNative!.openView?.('podcast');
    });
    await waitFor(() => expect(useStore.getState().selectedView.type).toBe('podcast'));
    expect(panelTransform(2)).toBe('translateX(0)');

    await act(async () => {
      window.__foNative!.openView?.('search');
    });
    await waitFor(() => expect(panelTransform(1)).toBe('translateX(0)'));
  });

  it('opens native image viewer when tapping an article image in Android shell', async () => {
    const bridge = makeBridge();
    window.FeedOverflowNative = bridge;

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/auth-check')) return Promise.resolve(jsonRes({ authed: true }));
        if (url.includes('/api/starred/count')) return Promise.resolve(jsonRes({ count: 0 }));
        if (url.includes('/api/podcast-progress'))
          return Promise.resolve(jsonRes({ progress: {} }));
        if (url.includes('/api/feeds')) return Promise.resolve(jsonRes([]));
        if (url.includes('/api/today')) return Promise.resolve(jsonRes({ articles: [] }));
        if (url.includes('/api/articles/img-art')) {
          return Promise.resolve(
            jsonRes({
              article: {
                ...ARTICLE,
                id: 'img-art',
                content:
                  '<p><img src="https://cdn.example/photo.jpg" alt="Photo" /><a href="https://example.com/post"><img src="https://cdn.example/link.jpg" alt="LinkImg" /></a></p>',
              },
            }),
          );
        }
        return Promise.resolve(jsonRes({}));
      }),
    );

    render(<App />);
    await waitFor(() => expect(bridge.webReady).toHaveBeenCalledOnce());

    await act(async () => {
      window.__foNative!.openArticle('img-art');
    });

    const photo = await screen.findByAltText('Photo');
    fireEvent.click(photo);
    expect(bridge.openImageViewer).toHaveBeenCalledWith('https://cdn.example/photo.jpg', 'Photo');

    vi.mocked(bridge.openImageViewer!).mockClear();
    const linkedImg = screen.getByAltText('LinkImg');
    fireEvent.click(linkedImg);
    expect(bridge.openImageViewer).not.toHaveBeenCalled();
  });

  it('unwinds a ManageModal sub-view opened from the feeds list before closing the modal', async () => {
    const bridge = makeBridge();
    window.FeedOverflowNative = bridge;

    render(<App />);
    await waitFor(() => expect(bridge.webReady).toHaveBeenCalledOnce());

    // Open ManageModal on the feeds tab from the sidebar toolbar.
    fireEvent.click(screen.getByTitle('管理订阅源与合集'));
    fireEvent.click(await screen.findByRole('button', { name: /添加订阅源/ }));
    expect(await screen.findByPlaceholderText(/feed\.xml/)).toBeInTheDocument();
    expect(vi.mocked(bridge.setCanGoBack).mock.calls.at(-1)?.[0]).toBe(true);

    // First back unwinds add-feed back to the ManageModal tabs.
    act(() => {
      window.__foNative!.onBack();
    });
    await waitFor(() => expect(screen.queryByPlaceholderText(/feed\.xml/)).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: '合集' })).toBeInTheDocument();
    expect(vi.mocked(bridge.setCanGoBack).mock.calls.at(-1)?.[0]).toBe(true);

    // Second back closes ManageModal and returns canGoBack to false at root.
    act(() => {
      window.__foNative!.onBack();
    });
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: '合集' })).not.toBeInTheDocument(),
    );
    expect(vi.mocked(bridge.setCanGoBack).mock.calls.at(-1)?.[0]).toBe(false);
  });

  it('exports OPML through bridge.saveTextFile when running in Android WebView', async () => {
    const bridge = makeBridge();
    window.FeedOverflowNative = bridge;

    render(
      <FeedsPanel
        feeds={[{ id: '1', name: 'HN', url: 'https://hn.example/rss' }]}
        onDelete={vi.fn()}
        onUpdate={vi.fn()}
        onAdd={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByText('导出 OPML'));

    await waitFor(() =>
      expect(bridge.saveTextFile).toHaveBeenCalledWith(
        'feedoverflow.opml',
        'text/x-opml+xml',
        '<opml version="2.0"/>',
      ),
    );
  });
});
