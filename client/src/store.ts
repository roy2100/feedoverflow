import { create } from 'zustand';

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
    window.location.reload();
    return r;
  }
  return r;
}

interface StoreState {
  feeds: Feed[];
  collections: Collection[];
  articles: Article[];
  selectedView: View;
  selectedArticle: Article | null;
  loadingArticles: boolean;
  starredCount: number;
  // The most recent non-search view — the base whose scope search can restrict to.
  lastListView: View;
  // Whether scoped search is enabled (desktop toggle). Only effective when lastListView is scopable.
  scopedSearch: boolean;
  // Ordering for the merged 全部/今日 lists. Only those two views send it to the server.
  listMode: ListMode;
  // Whether an LLM endpoint is configured (base_url + model + a stored key), which is
  // all the reader's on-demand AI 摘要 / 翻译正文 need. The global `enabled` switch is
  // the title worker's intent and does not gate an explicit click.
  llmReady: boolean;
  setLlmReady: (ready: boolean) => void;
  // The chart of the active 趋势 view; null while it loads or outside that view.
  trend: TrendData | null;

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

export const useStore = create<StoreState>((set, get) => ({
  feeds: [],
  collections: [],
  articles: [],
  selectedView: { type: 'today' },
  selectedArticle: null,
  loadingArticles: false,
  starredCount: 0,
  lastListView: { type: 'today' },
  llmReady: false,
  setLlmReady: (ready) => set({ llmReady: ready }),
  trend: null,
  scopedSearch: false,
  listMode: localStorage.getItem('list-mode') === 'digest' ? 'digest' : 'latest',

  init: async () => {
    try {
      const [feedsData, starred, collections] = await Promise.all([
        apiFetch(`${API}/feeds`).then((r) => r.json()),
        apiFetch(`${API}/starred/count`).then((r) => r.json()),
        apiFetch(`${API}/collections`).then((r) => r.json()),
      ]);
      set({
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
        if (c) set({ llmReady: !!(c.key_set && c.base_url && c.model) });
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
      set((state) => ({
        feeds: state.feeds.map((f) =>
          times.has(f.id) ? { ...f, latest_article_at: times.get(f.id) } : f,
        ),
      }));
    } catch (e) {
      console.error(e);
    }
  },

  loadArticles: async (view) => {
    if (loadAbortController) loadAbortController.abort();
    const controller = new AbortController();
    loadAbortController = controller;
    set({ loadingArticles: true, articles: [], selectedArticle: null });
    // A bar click reloads only the list: keep the chart when query and range are
    // unchanged, drop it for anything else so a stale chart never sits over new rows.
    const t = get().trend;
    if (t && !(view.type === 'trend' && t.query === view.query && t.days === view.days)) {
      set({ trend: null });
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
          url += `?mode=${get().listMode}`;
        }
      }
      const data = await apiFetch(url, { signal: controller.signal }).then((r) => r.json());
      set({ articles: data.articles || [] });
      if (view.type === 'trend' && Array.isArray(data.buckets)) {
        set({
          trend: {
            query: view.query ?? '',
            days: view.days ?? 30,
            matched: data.matched ?? 0,
            buckets: data.buckets,
          },
        });
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') console.error(e);
    } finally {
      if (!controller.signal.aborted) set({ loadingArticles: false });
    }
  },

  selectView: (view) => {
    // Remember the last real list view so search can scope to it later.
    if (view.type !== 'search' && view.type !== 'trend') set({ lastListView: view });
    set({ selectedView: view });
    get().loadArticles(view);
  },

  search: (query) => {
    const q = query.trim();
    if (!q) {
      get().selectView(get().lastListView);
      return;
    }
    // A new query typed while on the 趋势 tab stays on it.
    const cur = get().selectedView;
    if (cur.type === 'trend') {
      get().selectView({ type: 'trend', query: q, days: cur.days });
      return;
    }
    const scope = get().scopedSearch ? scopeFromView(get().lastListView) : undefined;
    set({ selectedView: { type: 'search', query: q, scope } });
    get().loadArticles({ type: 'search', query: q, scope });
  },

  toggleSearchScope: () => {
    const next = !get().scopedSearch;
    set({ scopedSearch: next });
    // Re-run the active search so results update immediately.
    const view = get().selectedView;
    if (view.type === 'search' && (view.query?.trim().length ?? 0) > 0) {
      get().search(view.query ?? '');
    }
  },

  setSearchTab: (tab) => {
    const view = get().selectedView;
    const q = view.query ?? '';
    if (tab === 'trend' && view.type === 'search') {
      get().selectView({ type: 'trend', query: q, days: 30 });
    } else if (tab === 'results' && view.type === 'trend') {
      set({ selectedView: { type: 'search', query: q } }); // so search() doesn't bounce back
      get().search(q);
    }
  },

  setTrendDays: (days) => {
    const view = get().selectedView;
    if (view.type !== 'trend' || view.days === days) return;
    get().selectView({ type: 'trend', query: view.query, days });
  },

  setTrendDay: (day) => {
    const view = get().selectedView;
    if (view.type !== 'trend') return;
    get().selectView({ ...view, day: day ?? undefined });
  },

  setListMode: (mode) => {
    if (get().listMode === mode) return;
    localStorage.setItem('list-mode', mode);
    set({ listMode: mode });
    // Re-fetch only when the active list actually honors the mode.
    const view = get().selectedView;
    if (view.type === 'all' || view.type === 'today') get().loadArticles(view);
  },

  // Fetch an article the current list may not contain, by id. Only the push deep
  // link uses this (notification → App.tsx); ordinary clicks already hold the
  // Article object and go straight through selectArticle. Resolves null when the
  // article is gone (trimmed by the size cap, or a stale notification).
  //
  // It deliberately does not select — the caller decides what to do with the
  // article, and does not switch views first: the list behind the reader stays
  // whatever the user was on, so closing the article returns them there.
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
    if (get().selectedArticle?.id === article.id) return;
    apiFetch(`${API}/current-article`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ article }),
    }).catch(console.error);
    set({ selectedArticle: article });
  },

  toggleStar: (article) => {
    const newStarred = !article.isStarred;
    set((state) => ({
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
    if (get().selectedView.type === 'starred' && !newStarred) {
      set((state) => ({ articles: state.articles.filter((a) => a.id !== article.id) }));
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
    set((state) => ({ feeds: [...state.feeds, data] }));
  },

  importFeeds: (newFeeds) => {
    set((state) => ({ feeds: [...state.feeds, ...newFeeds] }));
  },

  deleteFeed: async (feedId) => {
    await apiFetch(`${API}/feeds/${feedId}`, { method: 'DELETE' });
    const wasViewingDeleted =
      get().selectedView.type === 'feed' && get().selectedView.feed?.id === feedId;
    set((state) => ({ feeds: state.feeds.filter((f) => f.id !== feedId) }));
    if (wasViewingDeleted) {
      get().selectView({ type: 'all' });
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
    set((state) => ({ collections: [...state.collections, data] }));
  },

  // Same optional-field contract as updateFeed: a rename that omitted `rules`
  // must not wipe them, so only what the caller passed is sent.
  updateCollection: async (id, patch) => {
    const r = await apiFetch(`${API}/collections/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!r.ok) throw new Error((await r.json()).error || '保存失败');
    set((state) => ({
      collections: state.collections.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    }));
    // The open list is now stale — its rules changed under it.
    const view = get().selectedView;
    if (view.type === 'collection' && view.collection?.id === id) {
      const next = get().collections.find((c) => c.id === id);
      if (next) get().selectView({ type: 'collection', collection: next });
    }
  },

  deleteCollection: async (id) => {
    await apiFetch(`${API}/collections/${id}`, { method: 'DELETE' });
    const wasViewing =
      get().selectedView.type === 'collection' && get().selectedView.collection?.id === id;
    set((state) => ({ collections: state.collections.filter((c) => c.id !== id) }));
    if (wasViewing) get().selectView({ type: 'today' });
  },

  // Every field is optional and only sent when present: the server applies just
  // what it receives, so a rename never clears an opt-in and vice versa.
  //
  // A rejected PATCH must throw rather than merge: `url` can fail on a typo, an
  // unreachable source or a URL another feed already holds, and swallowing that
  // would leave the new address on screen while the feed quietly kept fetching
  // the old one.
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
    set((state) => {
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
}));
