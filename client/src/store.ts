import { batch, signal, type Signal } from 'underreact';

import type {
  Article,
  Collection,
  CollectionRule,
  Feed,
  FeedPatch,
  ListMode,
  SearchScope,
  SearchTab,
  TrendData,
  TrendDays,
  View,
} from './types';

const API = '/api';
let loadAbortController: AbortController | null = null;

// A base view is "scopable" only when it maps to a pure SQL filter: Starred or a single feed.
// 全部/All and Today are not scopable (All would be a no-op; Today needs date logic).
function scopeFromView(view: View): SearchScope | undefined {
  if (view.type === 'starred') return { kind: 'starred' };
  if (view.type === 'feed' && view.feed) {
    return { kind: 'feed', feedId: view.feed.id, feedName: view.feed.name };
  }
  return undefined;
}

async function apiFetch(url: string, opts?: RequestInit): Promise<Response> {
  const r = await fetch(url, opts);
  if (r.status === 401) {
    window.dispatchEvent(new Event('auth-required'));
    return r;
  }
  return r;
}

export interface StoreData {
  feeds: Feed[];
  collections: Collection[];
  articles: Article[];
  selectedView: View;
  selectedArticle: Article | null;
  loadingArticles: boolean;
  starredCount: number;
  lastListView: View;
  scopedSearch: boolean;
  listMode: ListMode;
  llmReady: boolean;
  trend: TrendData | null;
}

export interface StoreActions {
  setLlmReady: (ready: boolean) => void;
  init: () => Promise<void>;
  refreshFeedTimes: () => Promise<void>;
  loadArticles: (view: View) => Promise<void>;
  selectView: (view: View) => void;
  search: (query: string) => void;
  toggleSearchScope: () => void;
  setSearchTab: (tab: SearchTab) => void;
  setTrendDays: (days: TrendDays) => void;
  setTrendDay: (day: string | null) => void;
  setListMode: (mode: ListMode) => void;
  selectArticle: (article: Article) => void;
  toggleStar: (article: Article) => void;
  addFeed: (input: { url: string }) => Promise<void>;
  importFeeds: (newFeeds: Feed[]) => void;
  deleteFeed: (feedId: string) => Promise<void>;
  updateFeed: (feedId: string, patch: FeedPatch) => Promise<void>;
  addCollection: (input: { name: string; rules: CollectionRule[] }) => Promise<void>;
  updateCollection: (
    id: string,
    patch: { name?: string; rules?: CollectionRule[] },
  ) => Promise<void>;
  deleteCollection: (id: string) => Promise<void>;
  fetchArticleById: (id: string) => Promise<Article | null>;
}

export type StoreState = StoreData & StoreActions;

const signals: { [K in keyof StoreData]: Signal<StoreData[K]> } = {
  feeds: signal<Feed[]>([]),
  collections: signal<Collection[]>([]),
  articles: signal<Article[]>([]),
  selectedView: signal<View>({ type: 'today' }),
  selectedArticle: signal<Article | null>(null),
  loadingArticles: signal<boolean>(false),
  starredCount: signal<number>(0),
  lastListView: signal<View>({ type: 'today' }),
  scopedSearch: signal<boolean>(false),
  listMode: signal<ListMode>(localStorage.getItem('list-mode') === 'digest' ? 'digest' : 'latest'),
  llmReady: signal<boolean>(false),
  trend: signal<TrendData | null>(null),
};

function getDataSnapshot(): StoreData {
  return {
    feeds: signals.feeds.peek(),
    collections: signals.collections.peek(),
    articles: signals.articles.peek(),
    selectedView: signals.selectedView.peek(),
    selectedArticle: signals.selectedArticle.peek(),
    loadingArticles: signals.loadingArticles.peek(),
    starredCount: signals.starredCount.peek(),
    lastListView: signals.lastListView.peek(),
    scopedSearch: signals.scopedSearch.peek(),
    listMode: signals.listMode.peek(),
    llmReady: signals.llmReady.peek(),
    trend: signals.trend.peek(),
  };
}

function setData(
  partial: Partial<StoreData> | ((state: StoreData) => Partial<StoreData>),
): void {
  const next = typeof partial === 'function' ? partial(getDataSnapshot()) : partial;
  batch(() => {
    if ('feeds' in next && next.feeds !== undefined) signals.feeds.set(next.feeds);
    if ('collections' in next && next.collections !== undefined) {
      signals.collections.set(next.collections);
    }
    if ('articles' in next && next.articles !== undefined) signals.articles.set(next.articles);
    if ('selectedView' in next && next.selectedView !== undefined) {
      signals.selectedView.set(next.selectedView);
    }
    if ('selectedArticle' in next) signals.selectedArticle.set(next.selectedArticle ?? null);
    if ('loadingArticles' in next && next.loadingArticles !== undefined) {
      signals.loadingArticles.set(next.loadingArticles);
    }
    if ('starredCount' in next && next.starredCount !== undefined) {
      signals.starredCount.set(next.starredCount);
    }
    if ('lastListView' in next && next.lastListView !== undefined) {
      signals.lastListView.set(next.lastListView);
    }
    if ('scopedSearch' in next && next.scopedSearch !== undefined) {
      signals.scopedSearch.set(next.scopedSearch);
    }
    if ('listMode' in next && next.listMode !== undefined) signals.listMode.set(next.listMode);
    if ('llmReady' in next && next.llmReady !== undefined) signals.llmReady.set(next.llmReady);
    if ('trend' in next) signals.trend.set(next.trend ?? null);
  });
}

const actions: StoreActions = {
  setLlmReady: (ready) => signals.llmReady.set(ready),

  init: async () => {
    try {
      const [feedsData, starred, collections] = await Promise.all([
        apiFetch(`${API}/feeds`).then((r) => r.json()),
        apiFetch(`${API}/starred/count`).then((r) => r.json()),
        apiFetch(`${API}/collections`).then((r) => r.json()),
      ]);
      setData({
        feeds: feedsData,
        starredCount: starred.count ?? 0,
        collections: Array.isArray(collections) ? collections : [],
      });
    } catch (e) {
      console.error(e);
    }
    // Separate from the batch above: a failure here only hides two menu items and
    // must not take feeds and collections down with it.
    apiFetch(`${API}/llm/config`)
      .then((r) => (r.ok ? r.json() : null))
      .then((c) => {
        if (c) signals.llmReady.set(!!(c.key_set && c.base_url && c.model));
      })
      .catch(() => {});
  },

  refreshFeedTimes: async () => {
    try {
      const r = await apiFetch(`${API}/feeds`);
      if (!r.ok) return;
      const feeds = (await r.json()) as Feed[];
      const times = new Map(feeds.map((f) => [f.id, f.latest_article_at]));
      // Only refresh times: an overlapping rename/add/delete must not be undone
      // by the snapshot that was requested when management opened.
      signals.feeds.update((prev) =>
        prev.map((f) => (times.has(f.id) ? { ...f, latest_article_at: times.get(f.id) } : f)),
      );
    } catch (e) {
      console.error(e);
    }
  },

  loadArticles: async (view) => {
    if (loadAbortController) loadAbortController.abort();
    const controller = new AbortController();
    loadAbortController = controller;
    setData({ loadingArticles: true, articles: [], selectedArticle: null });
    // A bar click reloads only the list: keep the chart when query and range are
    // unchanged, drop it for anything else so a stale chart never sits over new rows.
    const t = signals.trend.peek();
    if (t && !(view.type === 'trend' && t.query === view.query && t.days === view.days)) {
      signals.trend.set(null);
    }
    try {
      const urlMap: Record<string, string> = {
        all: `${API}/all-articles`,
        today: `${API}/today`,
        starred: `${API}/starred`,
        podcast: `${API}/podcasts`,
        history: `${API}/history`,
      };
      let url: string;
      if (view.type === 'trend') {
        url = `${API}/trend?q=${encodeURIComponent(view.query ?? '')}&days=${view.days ?? 30}`;
        if (view.day) url += `&day=${view.day}`;
      } else if (view.type === 'search') {
        url = `${API}/search?q=${encodeURIComponent(view.query ?? '')}`;
        if (view.scope?.kind === 'starred') url += '&scope=starred';
        else if (view.scope?.kind === 'feed' && view.scope.feedId) {
          url += `&scope=feed&feedId=${encodeURIComponent(view.scope.feedId)}`;
        }
      } else if (view.type === 'collection') {
        url = `${API}/collections/${view.collection?.id}/articles`;
      } else {
        url = urlMap[view.type] ?? `${API}/feeds/${view.feed?.id}/articles`;
        // 全部/今日 honor the latest/digest ordering toggle; other views ignore it.
        if (view.type === 'all' || view.type === 'today') {
          url += `?mode=${signals.listMode.peek()}`;
        }
      }
      const data = await apiFetch(url, { signal: controller.signal }).then((r) => r.json());
      batch(() => {
        signals.articles.set(data.articles || []);
        if (view.type === 'trend' && Array.isArray(data.buckets)) {
          signals.trend.set({
            query: view.query ?? '',
            days: view.days ?? 30,
            matched: data.matched ?? 0,
            buckets: data.buckets,
          });
        }
      });
    } catch (e) {
      if ((e as Error).name !== 'AbortError') console.error(e);
    } finally {
      if (!controller.signal.aborted) signals.loadingArticles.set(false);
    }
  },

  selectView: (view) => {
    // Remember the last real list view so search can scope to it later.
    batch(() => {
      if (view.type !== 'search' && view.type !== 'trend') signals.lastListView.set(view);
      signals.selectedView.set(view);
    });
    actions.loadArticles(view);
  },

  search: (query) => {
    const q = query.trim();
    if (!q) {
      actions.selectView(signals.lastListView.peek());
      return;
    }
    // A new query typed while on the 趋势 tab stays on it.
    const cur = signals.selectedView.peek();
    if (cur.type === 'trend') {
      actions.selectView({ type: 'trend', query: q, days: cur.days });
      return;
    }
    const scope = signals.scopedSearch.peek() ? scopeFromView(signals.lastListView.peek()) : undefined;
    const nextView: View = { type: 'search', query: q, scope };
    signals.selectedView.set(nextView);
    actions.loadArticles(nextView);
  },

  toggleSearchScope: () => {
    const next = !signals.scopedSearch.peek();
    signals.scopedSearch.set(next);
    // Re-run the active search so results update immediately.
    const view = signals.selectedView.peek();
    if (view.type === 'search' && (view.query?.trim().length ?? 0) > 0) {
      actions.search(view.query ?? '');
    }
  },

  setSearchTab: (tab) => {
    const view = signals.selectedView.peek();
    const q = view.query ?? '';
    if (tab === 'trend' && view.type === 'search') {
      actions.selectView({ type: 'trend', query: q, days: 30 });
    } else if (tab === 'results' && view.type === 'trend') {
      signals.selectedView.set({ type: 'search', query: q }); // so search() doesn't bounce back
      actions.search(q);
    }
  },

  setTrendDays: (days) => {
    const view = signals.selectedView.peek();
    if (view.type !== 'trend' || view.days === days) return;
    actions.selectView({ type: 'trend', query: view.query, days });
  },

  setTrendDay: (day) => {
    const view = signals.selectedView.peek();
    if (view.type !== 'trend') return;
    actions.selectView({ ...view, day: day ?? undefined });
  },

  setListMode: (mode) => {
    if (signals.listMode.peek() === mode) return;
    localStorage.setItem('list-mode', mode);
    signals.listMode.set(mode);
    // Re-fetch only when the active list actually honors the mode.
    const view = signals.selectedView.peek();
    if (view.type === 'all' || view.type === 'today') actions.loadArticles(view);
  },

  fetchArticleById: async (id) => {
    try {
      const r = await apiFetch(`${API}/articles/${encodeURIComponent(id)}`);
      if (!r.ok) return null;
      const { article } = (await r.json()) as { article: Article };
      return article ?? null;
    } catch (e) {
      console.error(e);
      return null;
    }
  },

  selectArticle: (article) => {
    if (signals.selectedArticle.peek()?.id === article.id) return;
    apiFetch(`${API}/current-article`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ article }),
    }).catch(console.error);
    signals.selectedArticle.set(article);
  },

  toggleStar: (article) => {
    const newStarred = !article.isStarred;
    setData((state) => ({
      articles: state.articles.map((a) =>
        a.id === article.id ? { ...a, isStarred: newStarred } : a,
      ),
      selectedArticle:
        state.selectedArticle?.id === article.id
          ? { ...state.selectedArticle, isStarred: newStarred }
          : state.selectedArticle,
      starredCount: newStarred ? state.starredCount + 1 : Math.max(0, state.starredCount - 1),
    }));
    apiFetch(`${API}/articles/star`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ article, starred: newStarred }),
    }).catch(console.error);
    if (signals.selectedView.peek().type === 'starred' && !newStarred) {
      signals.articles.update((list) => list.filter((a) => a.id !== article.id));
    }
  },

  addFeed: async ({ url }) => {
    const r = await apiFetch(`${API}/feeds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || '添加失败');
    signals.feeds.update((list) => [...list, data]);
  },

  importFeeds: (newFeeds) => {
    signals.feeds.update((list) => [...list, ...newFeeds]);
  },

  deleteFeed: async (feedId) => {
    await apiFetch(`${API}/feeds/${feedId}`, { method: 'DELETE' });
    const view = signals.selectedView.peek();
    const wasViewingDeleted = view.type === 'feed' && view.feed?.id === feedId;
    signals.feeds.update((list) => list.filter((f) => f.id !== feedId));
    if (wasViewingDeleted) {
      actions.selectView({ type: 'all' });
    }
  },

  addCollection: async ({ name, rules }) => {
    const r = await apiFetch(`${API}/collections`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, rules }),
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || '创建失败');
    signals.collections.update((list) => [...list, data]);
  },

  updateCollection: async (id, patch) => {
    const r = await apiFetch(`${API}/collections/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!r.ok) throw new Error((await r.json()).error || '保存失败');
    signals.collections.update((list) =>
      list.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    );
    // The open list is now stale — its rules changed under it.
    const view = signals.selectedView.peek();
    if (view.type === 'collection' && view.collection?.id === id) {
      const next = signals.collections.peek().find((c) => c.id === id);
      if (next) actions.selectView({ type: 'collection', collection: next });
    }
  },

  deleteCollection: async (id) => {
    await apiFetch(`${API}/collections/${id}`, { method: 'DELETE' });
    const view = signals.selectedView.peek();
    const wasViewing = view.type === 'collection' && view.collection?.id === id;
    signals.collections.update((list) => list.filter((c) => c.id !== id));
    if (wasViewing) actions.selectView({ type: 'today' });
  },

  updateFeed: async (feedId, patch) => {
    const r = await apiFetch(`${API}/feeds/${feedId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || '保存失败');
    // Archiving clears push_enabled server-side; mirror that locally so the bell
    // and device warning stay accurate without waiting for a refetch.
    const nextPatch: FeedPatch =
      patch.archived === true ? { ...patch, push_enabled: false } : patch;
    setData((state) => {
      const feeds = state.feeds.map((f) => (f.id === feedId ? { ...f, ...nextPatch } : f));
      const updated = feeds.find((f) => f.id === feedId);
      const selectedView =
        updated && state.selectedView.type === 'feed' && state.selectedView.feed?.id === feedId
          ? { ...state.selectedView, feed: updated }
          : state.selectedView;
      const lastListView =
        updated && state.lastListView.type === 'feed' && state.lastListView.feed?.id === feedId
          ? { ...state.lastListView, feed: updated }
          : state.lastListView;
      return { feeds, selectedView, lastListView };
    });
  },
};

export const store = {
  ...signals,
  ...actions,
};

/**
 * Compatibility facade for tests and imperative callers (`useStore.getState()`,
 * `useStore.setState(...)`). Components should read `store.<field>` signals directly.
 */
export const useStore = {
  getState: (): StoreState => ({
    ...getDataSnapshot(),
    ...actions,
  }),
  setState: (partial: Partial<StoreData> | ((state: StoreData) => Partial<StoreData>)): void => {
    setData(partial);
  },
};
