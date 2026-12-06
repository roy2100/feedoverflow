import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { useStore } from '../store';
import type { Article, Collection, Feed, View } from '../types';

const INITIAL_STATE = {
  feeds: [],
  collections: [],
  articles: [],
  selectedView: { type: 'today' } as View,
  selectedArticle: null,
  loadingArticles: false,
  starredCount: 0,
  lastListView: { type: 'today' } as View,
  scopedSearch: false,
  trend: null,
};

function mockFetch(json: unknown = { articles: [] }) {
  return vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve(json) }));
}

beforeEach(() => {
  useStore.setState(INITIAL_STATE);
  vi.stubGlobal('fetch', mockFetch());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('refreshFeedTimes', () => {
  it('refreshes times without undoing feed changes made while the request was pending', async () => {
    let resolve!: (response: unknown) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise((done) => {
            resolve = done;
          }),
      ),
    );
    const refresh = useStore.getState().refreshFeedTimes();
    useStore.setState({
      feeds: [
        { id: 'kept', name: 'Renamed', url: 'https://new.example/rss' },
        { id: 'added', name: 'New', url: 'https://added.example/rss' },
      ],
    });
    resolve({
      ok: true,
      json: async () => [
        {
          id: 'kept',
          name: 'Old',
          url: 'https://old.example/rss',
          latest_article_at: 1700000000000,
        },
        { id: 'deleted', name: 'Removed', url: 'https://deleted.example/rss' },
      ],
    });

    await refresh;

    expect(useStore.getState().feeds).toEqual([
      {
        id: 'kept',
        name: 'Renamed',
        url: 'https://new.example/rss',
        latest_article_at: 1700000000000,
      },
      { id: 'added', name: 'New', url: 'https://added.example/rss' },
    ]);
  });

  it('preserves the existing timestamp when the refresh fails', async () => {
    const feed = {
      id: 'f',
      name: 'F',
      url: 'https://f.example/rss',
      latest_article_at: 1700000000000,
    };
    useStore.setState({ feeds: [feed] });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500 }));

    await useStore.getState().refreshFeedTimes();

    expect(useStore.getState().feeds).toEqual([feed]);
  });
});

// ─── toggleStar ─────────────────────────────────────────────────────────────

describe('toggleStar', () => {
  const article = { id: 'a1', isStarred: false } as Article;

  it('star: isStarred becomes true, starredCount +1', () => {
    useStore.setState({ articles: [article], starredCount: 0 });
    useStore.getState().toggleStar(article);
    const { articles, starredCount } = useStore.getState();
    expect(articles[0].isStarred).toBe(true);
    expect(starredCount).toBe(1);
  });

  it('unstar: isStarred becomes false, starredCount -1', () => {
    const starred = { ...article, isStarred: true };
    useStore.setState({ articles: [starred], starredCount: 1 });
    useStore.getState().toggleStar(starred);
    const { articles, starredCount } = useStore.getState();
    expect(articles[0].isStarred).toBe(false);
    expect(starredCount).toBe(0);
  });

  it('unstar in starred view removes the article from the list', () => {
    const starred = { ...article, isStarred: true };
    useStore.setState({ articles: [starred], selectedView: { type: 'starred' }, starredCount: 1 });
    useStore.getState().toggleStar(starred);
    expect(useStore.getState().articles).toHaveLength(0);
  });

  it('unstar in a non-starred view keeps the article in the list', () => {
    const starred = { ...article, isStarred: true };
    useStore.setState({ articles: [starred], selectedView: { type: 'all' }, starredCount: 1 });
    useStore.getState().toggleStar(starred);
    expect(useStore.getState().articles).toHaveLength(1);
  });

  it('starredCount never drops below 0 (defensive)', () => {
    const starred = { ...article, isStarred: true };
    useStore.setState({ articles: [starred], starredCount: 0 });
    useStore.getState().toggleStar(starred);
    expect(useStore.getState().starredCount).toBe(0);
  });

  it('star/unstar also updates selectedArticle', () => {
    useStore.setState({ articles: [article], selectedArticle: article, starredCount: 0 });
    useStore.getState().toggleStar(article);
    expect(useStore.getState().selectedArticle?.isStarred).toBe(true);
  });
});

// ─── selectArticle ───────────────────────────────────────────────────────────

describe('selectArticle', () => {
  it('sets selectedArticle when an article is selected', () => {
    const article = { id: 'a1' } as Article;
    useStore.setState({ articles: [article] });
    useStore.getState().selectArticle(article);
    expect(useStore.getState().selectedArticle).toEqual(article);
  });

  it('skips duplicate POST when re-selecting the already selected article', () => {
    const article = { id: 'a1' } as Article;
    useStore.setState({ articles: [article], selectedArticle: null });
    useStore.getState().selectArticle(article);
    expect(fetch).toHaveBeenCalledTimes(1);
    useStore.getState().selectArticle(article);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

// ─── fetchArticleById ────────────────────────────────────────────────────────

describe('fetchArticleById', () => {
  it('fetches the article by id and returns it', async () => {
    const article = { id: 'a1', title: 'Pushed' } as Article;
    const fetchMock = mockFetch({ article });
    vi.stubGlobal('fetch', fetchMock);

    const got = await useStore.getState().fetchArticleById('a1');

    expect(got).toEqual(article);
    // The article a notification names is usually absent from the loaded list,
    // so it must be fetched by id rather than looked up locally.
    expect(fetchMock).toHaveBeenCalledWith('/api/articles/a1', undefined);
  });

  it('does not select — the caller must switch feeds first', async () => {
    // loadArticles clears selectedArticle as it starts, so selecting here would
    // be undone by the very view switch the deep link performs.
    vi.stubGlobal('fetch', mockFetch({ article: { id: 'a1' } as Article }));

    await useStore.getState().fetchArticleById('a1');

    expect(useStore.getState().selectedArticle).toBeNull();
  });

  it('encodes the id rather than splicing it into the path raw', async () => {
    const fetchMock = mockFetch({ article: { id: 'x' } as Article });
    vi.stubGlobal('fetch', fetchMock);

    await useStore.getState().fetchArticleById('a/b?c');

    expect(fetchMock).toHaveBeenCalledWith('/api/articles/a%2Fb%3Fc', undefined);
  });

  it('resolves null when the article is gone', async () => {
    // A stale notification, or an article the size cap trimmed.
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) })),
    );

    expect(await useStore.getState().fetchArticleById('missing')).toBeNull();
  });
});

// ─── deleteFeed ──────────────────────────────────────────────────────────────

describe('deleteFeed', () => {
  const feeds = [
    { id: '1', name: 'Feed A' },
    { id: '2', name: 'Feed B' },
  ] as Feed[];

  it('removes the entry from the feeds list after deletion', async () => {
    useStore.setState({ feeds });
    await useStore.getState().deleteFeed('1');
    const remaining = useStore.getState().feeds;
    expect(remaining).toHaveLength(1);
    expect(remaining[0].id).toBe('2');
  });

  it('deleting the currently viewed feed switches to the all view', async () => {
    useStore.setState({ feeds, selectedView: { type: 'feed', feed: { id: '1' } as Feed } });
    await useStore.getState().deleteFeed('1');
    expect(useStore.getState().selectedView.type).toBe('all');
  });

  it('deleting another feed leaves the current view unchanged', async () => {
    useStore.setState({ feeds, selectedView: { type: 'feed', feed: { id: '2' } as Feed } });
    await useStore.getState().deleteFeed('1');
    expect(useStore.getState().selectedView).toEqual({ type: 'feed', feed: { id: '2' } });
  });
});

// ─── loadArticles URL mapping ────────────────────────────────────────────────

describe('loadArticles URL mapping', () => {
  it.each<[View, string]>([
    [{ type: 'all' }, '/api/all-articles?mode=latest'],
    [{ type: 'today' }, '/api/today?mode=latest'],
    [{ type: 'starred' }, '/api/starred'],
    [{ type: 'podcast' }, '/api/podcasts'],
    [{ type: 'history' }, '/api/history'],
    [{ type: 'feed', feed: { id: '5' } as Feed }, '/api/feeds/5/articles'],
  ])('view %o requests %s', async (view, expectedUrl) => {
    await useStore.getState().loadArticles(view);
    expect(fetch).toHaveBeenCalledWith(expectedUrl, expect.any(Object));
  });

  it('resets loadingArticles to false after loading', async () => {
    await useStore.getState().loadArticles({ type: 'all' });
    expect(useStore.getState().loadingArticles).toBe(false);
  });

  it('writes returned data into articles', async () => {
    vi.stubGlobal('fetch', mockFetch({ articles: [{ id: 'x1' }] }));
    await useStore.getState().loadArticles({ type: 'all' });
    expect(useStore.getState().articles).toHaveLength(1);
  });
});

// ─── loadArticles URL — search scope ─────────────────────────────────────────

describe('loadArticles search URL', () => {
  it('global search (no scope) hits /api/search?q=', async () => {
    await useStore.getState().loadArticles({ type: 'search', query: 'kw' });
    expect(fetch).toHaveBeenCalledWith('/api/search?q=kw', expect.any(Object));
  });

  it('feed scope appends scope=feed&feedId=', async () => {
    await useStore.getState().loadArticles({
      type: 'search',
      query: 'kw',
      scope: { kind: 'feed', feedId: '7', feedName: 'F' },
    });
    expect(fetch).toHaveBeenCalledWith('/api/search?q=kw&scope=feed&feedId=7', expect.any(Object));
  });

  it('starred scope appends scope=starred', async () => {
    await useStore.getState().loadArticles({
      type: 'search',
      query: 'kw',
      scope: { kind: 'starred' },
    });
    expect(fetch).toHaveBeenCalledWith('/api/search?q=kw&scope=starred', expect.any(Object));
  });

  it('URL-encodes the query', async () => {
    await useStore.getState().loadArticles({ type: 'search', query: 'a b&c' });
    expect(fetch).toHaveBeenCalledWith('/api/search?q=a%20b%26c', expect.any(Object));
  });
});

// ─── search ──────────────────────────────────────────────────────────────────

describe('search', () => {
  it('empty query falls back to lastListView', () => {
    useStore.setState({ lastListView: { type: 'all' } });
    useStore.getState().search('   ');
    expect(useStore.getState().selectedView.type).toBe('all');
  });

  it('one-character query sets selectedView to search', () => {
    useStore.getState().search('a');
    expect(useStore.getState().selectedView).toMatchObject({ type: 'search', query: 'a' });
  });

  it('normal query sets selectedView to search with the query', () => {
    useStore.getState().search('hello');
    expect(useStore.getState().selectedView).toMatchObject({ type: 'search', query: 'hello' });
  });

  it('scope off leaves selectedView.scope undefined', () => {
    useStore.setState({
      scopedSearch: false,
      lastListView: { type: 'feed', feed: { id: '7', name: 'F' } as Feed },
    });
    useStore.getState().search('kw');
    expect(useStore.getState().selectedView.scope).toBeUndefined();
  });

  it('scope on with feed base carries feedId/feedName', () => {
    useStore.setState({
      scopedSearch: true,
      lastListView: { type: 'feed', feed: { id: '7', name: 'F' } as Feed },
    });
    useStore.getState().search('kw');
    expect(useStore.getState().selectedView.scope).toEqual({
      kind: 'feed',
      feedId: '7',
      feedName: 'F',
    });
  });

  it('scope on with starred base sets scope.kind to starred', () => {
    useStore.setState({ scopedSearch: true, lastListView: { type: 'starred' } });
    useStore.getState().search('kw');
    expect(useStore.getState().selectedView.scope).toEqual({ kind: 'starred' });
  });

  it('scope on with non-scopable base (all) leaves scope undefined', () => {
    useStore.setState({ scopedSearch: true, lastListView: { type: 'all' } });
    useStore.getState().search('kw');
    expect(useStore.getState().selectedView.scope).toBeUndefined();
  });
});

// ─── toggleSearchScope ───────────────────────────────────────────────────────

describe('toggleSearchScope', () => {
  it('flips the scopedSearch boolean', () => {
    expect(useStore.getState().scopedSearch).toBe(false);
    useStore.getState().toggleSearchScope();
    expect(useStore.getState().scopedSearch).toBe(true);
  });

  it('toggling during an active search re-runs it with the scope', () => {
    useStore.setState({
      scopedSearch: false,
      selectedView: { type: 'search', query: 'kw' },
      lastListView: { type: 'feed', feed: { id: '7', name: 'F' } as Feed },
    });
    useStore.getState().toggleSearchScope();
    expect(useStore.getState().scopedSearch).toBe(true);
    expect(useStore.getState().selectedView.scope).toMatchObject({ kind: 'feed', feedId: '7' });
  });

  it('toggling during a one-character search re-runs it with the scope', () => {
    useStore.setState({
      scopedSearch: false,
      selectedView: { type: 'search', query: 'a' },
      lastListView: { type: 'feed', feed: { id: '7', name: 'F' } as Feed },
    });
    useStore.getState().toggleSearchScope();
    expect(useStore.getState().selectedView.scope).toMatchObject({ kind: 'feed', feedId: '7' });
  });

  it('toggling off again clears the scope', () => {
    useStore.setState({
      scopedSearch: true,
      selectedView: { type: 'search', query: 'kw', scope: { kind: 'starred' } },
      lastListView: { type: 'starred' },
    });
    useStore.getState().toggleSearchScope();
    expect(useStore.getState().scopedSearch).toBe(false);
    expect(useStore.getState().selectedView.scope).toBeUndefined();
  });

  it('toggling outside a search view does not trigger a search', () => {
    useStore.setState({ selectedView: { type: 'all' } });
    useStore.getState().toggleSearchScope();
    expect(useStore.getState().selectedView.type).toBe('all');
  });
});

// ─── selectView lastListView tracking ───────────────────────────────────────

describe('selectView records lastListView', () => {
  it('selecting a non-search view updates lastListView', () => {
    const view: View = { type: 'feed', feed: { id: '9', name: 'Nine' } as Feed };
    useStore.getState().selectView(view);
    expect(useStore.getState().lastListView).toEqual(view);
  });

  it('a search view does not overwrite lastListView', () => {
    useStore.setState({ lastListView: { type: 'all' } });
    useStore.getState().selectView({ type: 'search', query: 'x' });
    expect(useStore.getState().lastListView).toEqual({ type: 'all' });
  });
});

// ─── init ────────────────────────────────────────────────────────────────────

function mockFetchByUrl(map: Record<string, unknown>) {
  return vi.fn((url: string) =>
    Promise.resolve({ ok: true, json: () => Promise.resolve(map[url] ?? {}) }),
  );
}

describe('init', () => {
  it('loads feeds and starredCount from the two endpoints', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetchByUrl({
        '/api/feeds': [{ id: '1', name: 'A' }],
        '/api/starred/count': { count: 3 },
      }),
    );
    await useStore.getState().init();
    const { feeds, starredCount } = useStore.getState();
    expect(feeds).toHaveLength(1);
    expect(starredCount).toBe(3);
  });

  it('defaults starredCount to 0 when count is missing', async () => {
    vi.stubGlobal('fetch', mockFetchByUrl({ '/api/feeds': [], '/api/starred/count': {} }));
    await useStore.getState().init();
    expect(useStore.getState().starredCount).toBe(0);
  });

  it('swallows fetch errors and leaves state intact', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('network'))),
    );
    await useStore.getState().init();
    expect(useStore.getState().feeds).toEqual([]);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

// ─── addFeed ──────────────────────────────────────────────────────────────────

describe('addFeed', () => {
  it('appends the returned feed on success', async () => {
    vi.stubGlobal('fetch', mockFetch({ id: '9', name: 'New', url: 'http://x' }));
    useStore.setState({ feeds: [{ id: '1', name: 'A' } as Feed] });
    await useStore.getState().addFeed({ url: 'http://x' });
    const { feeds } = useStore.getState();
    expect(feeds).toHaveLength(2);
    expect(feeds[1]).toMatchObject({ id: '9', name: 'New' });
  });

  it('throws with the server error message when the response is not ok', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({ ok: false, json: () => Promise.resolve({ error: 'duplicate' }) }),
      ),
    );
    await expect(useStore.getState().addFeed({ url: 'http://x' })).rejects.toThrow('duplicate');
    expect(useStore.getState().feeds).toEqual([]);
  });

  it('throws a default message when the error response has no message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve({ ok: false, json: () => Promise.resolve({}) })),
    );
    await expect(useStore.getState().addFeed({ url: 'http://x' })).rejects.toThrow('添加失败');
  });
});

// ─── importFeeds ──────────────────────────────────────────────────────────────

describe('importFeeds', () => {
  it('appends the imported feeds to the existing list', () => {
    useStore.setState({ feeds: [{ id: '1', name: 'A' } as Feed] });
    useStore
      .getState()
      .importFeeds([{ id: '2', name: 'B' } as Feed, { id: '3', name: 'C' } as Feed]);
    expect(useStore.getState().feeds.map((f) => f.id)).toEqual(['1', '2', '3']);
  });
});

// ─── updateFeed ───────────────────────────────────────────────────────────────

describe('updateFeed', () => {
  it('renames the matching feed and leaves others unchanged', async () => {
    useStore.setState({
      feeds: [{ id: '1', name: 'Old' } as Feed, { id: '2', name: 'Keep' } as Feed],
    });
    await useStore.getState().updateFeed('1', { name: 'Renamed' });
    const feeds = useStore.getState().feeds;
    expect(feeds[0].name).toBe('Renamed');
    expect(feeds[1].name).toBe('Keep');
  });
});

// ─── collections ──────────────────────────────────────────────────────────────

describe('collections', () => {
  const collection = (id: string, name: string): Collection => ({
    id,
    name,
    rules: [{ feedId: 'f1', include: '', exclude: '' }],
  });

  it('a collection view requests its own articles endpoint', async () => {
    await useStore
      .getState()
      .loadArticles({ type: 'collection', collection: collection('c1', 'AI') });
    expect(fetch).toHaveBeenCalledWith('/api/collections/c1/articles', expect.any(Object));
  });

  it('init loads collections alongside feeds', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetchByUrl({
        '/api/feeds': [],
        '/api/starred/count': { count: 0 },
        '/api/collections': [collection('c1', 'AI')],
      }),
    );
    await useStore.getState().init();
    expect(useStore.getState().collections).toHaveLength(1);
  });

  // An older server has no /api/collections and answers the SPA fallback, so the
  // body is not an array. Without the guard the sidebar would try to map over it.
  it('init tolerates a non-array collections response', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetchByUrl({ '/api/feeds': [], '/api/starred/count': { count: 0 } }),
    );
    await useStore.getState().init();
    expect(useStore.getState().collections).toEqual([]);
  });

  it('addCollection appends the created collection', async () => {
    vi.stubGlobal('fetch', mockFetch(collection('c2', 'New')));
    useStore.setState({ collections: [collection('c1', 'A')] });
    await useStore.getState().addCollection({ name: 'New', rules: [] });
    expect(useStore.getState().collections.map((c) => c.id)).toEqual(['c1', 'c2']);
  });

  it('addCollection throws the server error message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({ ok: false, json: () => Promise.resolve({ error: '规则无效' }) }),
      ),
    );
    await expect(useStore.getState().addCollection({ name: 'X', rules: [] })).rejects.toThrow(
      '规则无效',
    );
    expect(useStore.getState().collections).toEqual([]);
  });

  it('editing the open collection reloads its list', async () => {
    const c = collection('c1', 'A');
    useStore.setState({ collections: [c], selectedView: { type: 'collection', collection: c } });
    await useStore
      .getState()
      .updateCollection('c1', { rules: [{ feedId: 'f2', include: '', exclude: '' }] });
    expect(fetch).toHaveBeenCalledWith('/api/collections/c1/articles', expect.any(Object));
    expect(useStore.getState().collections[0].rules[0].feedId).toBe('f2');
  });

  it('deleting the open collection falls back to 今日', async () => {
    const c = collection('c1', 'A');
    useStore.setState({ collections: [c], selectedView: { type: 'collection', collection: c } });
    await useStore.getState().deleteCollection('c1');
    expect(useStore.getState().collections).toEqual([]);
    expect(useStore.getState().selectedView.type).toBe('today');
  });

  it('deleting another collection leaves the current view alone', async () => {
    const open = collection('c1', 'A');
    useStore.setState({
      collections: [open, collection('c2', 'B')],
      selectedView: { type: 'collection', collection: open },
    });
    await useStore.getState().deleteCollection('c2');
    expect(useStore.getState().selectedView.collection?.id).toBe('c1');
  });
});

// ─── keyword trend ───────────────────────────────────────────────────────────

describe('trend', () => {
  const buckets = [{ date: '2026-09-30', count: 2, total: 10 }];
  const trendResponse = { articles: [{ id: 't1' }], matched: 2, buckets };

  it('builds /api/trend with days and an optional day', async () => {
    await useStore.getState().loadArticles({ type: 'trend', query: 'Muse|缪斯', days: 7 });
    expect(fetch).toHaveBeenCalledWith(
      '/api/trend?q=Muse%7C%E7%BC%AA%E6%96%AF&days=7',
      expect.any(Object),
    );
    await useStore
      .getState()
      .loadArticles({ type: 'trend', query: 'Muse', days: 30, day: '2026-09-29' });
    expect(fetch).toHaveBeenCalledWith(
      '/api/trend?q=Muse&days=30&day=2026-09-29',
      expect.any(Object),
    );
  });

  it('stores the chart alongside the articles', async () => {
    vi.stubGlobal('fetch', mockFetch(trendResponse));
    await useStore.getState().loadArticles({ type: 'trend', query: 'Muse', days: 30 });
    expect(useStore.getState().trend).toEqual({ query: 'Muse', days: 30, matched: 2, buckets });
    expect(useStore.getState().articles).toHaveLength(1);
  });

  // A bar click reloads the list only; the chart must not blink out while it does.
  it('keeps the chart for a day change, drops it for a new range or another view', async () => {
    const chart = { query: 'Muse', days: 30 as const, matched: 2, buckets };
    useStore.setState({ trend: chart });
    const pending = useStore
      .getState()
      .loadArticles({ type: 'trend', query: 'Muse', days: 30, day: '2026-09-30' });
    expect(useStore.getState().trend).toBe(chart);
    await pending;

    useStore.setState({ trend: chart });
    void useStore.getState().loadArticles({ type: 'trend', query: 'Muse', days: 90 });
    expect(useStore.getState().trend).toBeNull();

    useStore.setState({ trend: chart });
    void useStore.getState().loadArticles({ type: 'all' });
    expect(useStore.getState().trend).toBeNull();
  });

  it('switches between the 结果 and 趋势 tabs keeping the query', () => {
    useStore.getState().search('Muse');
    useStore.getState().setSearchTab('trend');
    expect(useStore.getState().selectedView).toEqual({ type: 'trend', query: 'Muse', days: 30 });
    useStore.getState().setSearchTab('results');
    expect(useStore.getState().selectedView).toMatchObject({ type: 'search', query: 'Muse' });
  });

  it('a new query typed on the 趋势 tab stays on it, with its range', () => {
    useStore.setState({ selectedView: { type: 'trend', query: 'Muse', days: 90 } });
    useStore.getState().search('Grok');
    expect(useStore.getState().selectedView).toEqual({ type: 'trend', query: 'Grok', days: 90 });
  });

  it('range and day setters rebuild the view; a range change clears the day', () => {
    useStore.setState({ selectedView: { type: 'trend', query: 'Muse', days: 30 } });
    useStore.getState().setTrendDay('2026-09-29');
    expect(useStore.getState().selectedView.day).toBe('2026-09-29');
    useStore.getState().setTrendDays(7);
    expect(useStore.getState().selectedView).toEqual({ type: 'trend', query: 'Muse', days: 7 });
  });

  it('is never remembered as the base view search scopes to', () => {
    useStore.setState({ lastListView: { type: 'starred' } });
    useStore.getState().selectView({ type: 'trend', query: 'Muse', days: 30 });
    expect(useStore.getState().lastListView).toEqual({ type: 'starred' });
  });
});

describe('archive feed', () => {
  it('clears push_enabled and keeps selectedView/lastListView synced when archiving', async () => {
    const f = { id: 'f1', name: 'Blog', url: 'https://blog.example/rss', push_enabled: true };
    useStore.setState({
      feeds: [f],
      selectedView: { type: 'feed', feed: f },
      lastListView: { type: 'feed', feed: f },
    });

    await useStore.getState().updateFeed('f1', { archived: true });

    expect(useStore.getState().feeds[0]).toMatchObject({ archived: true, push_enabled: false });
    expect(useStore.getState().selectedView.feed).toMatchObject({
      archived: true,
      push_enabled: false,
    });
    expect(useStore.getState().lastListView.feed).toMatchObject({ archived: true });
  });
});
