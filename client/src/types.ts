// Shared client types. `Feed` / `Article` mirror the server's `server/types.ts`.
import type { ReadonlySignal } from 'underreact';

import type { AudioEngine } from './lib/audioEngine';

export interface Feed {
  id: string;
  name: string;
  url: string;
  /** Newest stored article publication time (epoch ms), null when unknown. */
  latest_article_at?: number | null;
  /** Per-feed Web Push opt-in. Absent on responses from an older server. */
  push_enabled?: boolean;
  /** Frozen feed: stops polling/fetching while keeping stored history readable and searchable. */
  archived?: boolean;
}

/**
 * A partial feed update. Every field is optional and only the ones present are sent —
 * the server applies just what it receives, so a rename never clears an opt-in.
 *
 * `url` repoints the feed at a new source and keeps its articles: the feed's id never
 * changes, so its existing rows stay under it and items from the new address are
 * inserted alongside them. Delete + re-add, the only way to switch before, purged every
 * non-starred article on the way out.
 */
export interface FeedPatch {
  name?: string;
  url?: string;
  push_enabled?: boolean;
  archived?: boolean;
}

/**
 * Title translation is one global setting, not a per-feed opt-in: feeds that need no
 * translation are detected by script rather than declared, so there is nothing to
 * decide per source. `key_set` stands in for the API key, which the server never
 * returns — only whether one is stored. `enabled` is the intent, `key_set` the
 * capability; both are required before anything is translated.
 */
export interface LLMConfig {
  base_url: string;
  model: string;
  key_set: boolean;
  enabled: boolean;
}

export interface Article {
  id: string;
  feedId: string;
  feedName: string;
  title: string;
  /**
   * The LLM translation of `title`, empty when there is none (feed not enabled, still
   * pending, or deliberately skipped — indistinguishable and equivalent here). `title`
   * itself is never overwritten, so the original is always available.
   */
  titleZh?: string;
  summary: string;
  content: string;
  link: string;
  pubDate: string;
  author: string;
  audioUrl: string;
  audioDuration: string;
  isStarred: boolean;
  // Epoch ms of the last genuine upstream content edit; null/absent when never edited since
  // first fetch. The reader shows an "更新于" time only when this is set.
  updatedAt?: number | null;
}

// One clause of a collection: `feed AND include AND NOT exclude`. An empty `feedId` means
// any feed, an empty `include` means no keyword requirement. A rule with neither is
// rejected by the server — it would select the whole table, i.e. a slow copy of 全部.
export interface CollectionRule {
  feedId: string;
  include: string;
  exclude: string;
}

// A named stream assembled from several feeds: its articles are the *union* of its rules.
// A collection is a saved query over the articles already stored, not a source — it fetches
// nothing, and deleting one removes no articles.
export interface Collection {
  id: string;
  name: string;
  rules: CollectionRule[];
}

// Optional scope on a search view: restrict results to starred articles or one feed.
// Captured from the base view (Starred / a specific feed) active before search began.
// `全部/All` and `Today` are not scopable, so they never produce a scope.
export interface SearchScope {
  kind: 'starred' | 'feed';
  feedId?: string;
  feedName?: string;
}

// Which list is shown in the middle panel. `feed` is present only for `type: 'feed'`,
// `collection` only for `type: 'collection'`, `query` for `search` and `trend`, `scope`
// only for `search`, `days` / `day` only for `trend`.
//
// `trend` is the 趋势 tab of a search: the same query drawn as a per-day count, with
// the list showing exactly the articles the bars counted (optionally one `day` of
// them). It matches differently from search on purpose — see docs/plan-keyword-trend.md.
export interface View {
  type:
    | 'all'
    | 'today'
    | 'starred'
    | 'podcast'
    | 'history'
    | 'feed'
    | 'collection'
    | 'search'
    | 'trend';
  feed?: Feed;
  collection?: Collection;
  query?: string;
  scope?: SearchScope;
  days?: TrendDays;
  day?: string;
}

export type TrendDays = 7 | 30 | 90;

// The two tabs of a search, shown as a toggle in the list header.
export type SearchTab = 'results' | 'trend';

// One local calendar day of a keyword trend (GET /api/trend).
export interface TrendBucket {
  date: string; // YYYY-MM-DD
  count: number; // articles matching the query
  total: number; // all articles that day
}

// The chart half of a trend response, keyed by what produced it so a bar click
// (same query + days, new `day`) keeps the chart while the list reloads.
export interface TrendData {
  query: string;
  days: TrendDays;
  matched: number;
  buckets: TrendBucket[];
}

// Mobile single-pane navigation.
export type MobilePage = 'feeds' | 'list' | 'article';

// Ordering for the merged multi-feed lists (全部 / 今日):
// `latest` = strict global newest-first; `digest` = per-feed quota so every feed is represented.
export type ListMode = 'latest' | 'digest';

// Value carried by AudioContext (audio player wiring owned by App).
export interface AudioCtxValue {
  engine: AudioEngine;
  currentEpisode: ReadonlySignal<Article | null>;
  isPlaying: ReadonlySignal<boolean>;
  isBuffering: ReadonlySignal<boolean>;
  // `startAt` (seconds) plays the episode from that offset — a chapter timestamp
  // in the show notes — instead of toggling or resuming.
  onPlay: (article: Article, startAt?: number) => void;
  onTogglePlay: () => void;
  onClosePlayer: () => void;
}
