import { ChevronLeft, Loader2, Mic, PanelLeft } from 'lucide';
import {
  For,
  computed,
  read,
  shallowEqual,
  type ChildValue,
  type Context,
  type MaybeReactive,
  type ReadonlySignal,
} from 'underreact';
import { Icon } from 'underreact/x/icon';

import { decodeEntities } from '../lib/decodeEntities';
import type { Article, ListMode, SearchTab } from '../types';
import Segmented from './Segmented';

// pubDate is canonical ISO-8601 from the server (it owns date parsing), so native
// `new Date()` is reliable here.
function formatDate(dateStr: string): string {
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  const now = new Date();
  const diff = (now.getTime() - d.getTime()) / 1000;
  if (diff < 60) return '刚刚';
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  const isSameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (isSameDay)
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

interface ArticleListProps {
  isMobile?: MaybeReactive<boolean>;
  onBack?: () => void;
  articles: MaybeReactive<Article[]>;
  selectedArticle: MaybeReactive<Article | null>;
  onSelectArticle: (article: Article) => void;
  loading: MaybeReactive<boolean>;
  viewTitle?: MaybeReactive<string>;
  onRefresh: () => void;
  onPlay: (article: Article) => void;
  currentEpisode: MaybeReactive<Article | null>;
  isPlaying: MaybeReactive<boolean>;
  isBuffering: MaybeReactive<boolean>;
  sidebarCollapsed?: MaybeReactive<boolean>;
  onToggleSidebar?: () => void;
  hideFeedName?: MaybeReactive<boolean>;
  // Latest/digest ordering toggle — shown only for the merged 全部/今日 lists.
  showModeToggle?: MaybeReactive<boolean>;
  listMode?: MaybeReactive<ListMode>;
  onSetListMode?: (mode: ListMode) => void;
  // 结果 | 趋势 toggle — shown only while a search is active.
  searchTab?: MaybeReactive<SearchTab | undefined>;
  onSetSearchTab?: (tab: SearchTab) => void;
  // Pinned between the header and the scrolling rows (the trend chart).
  topSlot?: ChildValue;
  emptyText?: MaybeReactive<string | undefined>;
}

export default function ArticleList(
  {
    isMobile,
    onBack,
    articles,
    selectedArticle,
    onSelectArticle,
    loading,
    viewTitle,
    onRefresh,
    onPlay,
    currentEpisode,
    isPlaying,
    isBuffering,
    sidebarCollapsed,
    onToggleSidebar,
    hideFeedName,
    showModeToggle,
    listMode,
    onSetListMode,
    searchTab,
    onSetSearchTab,
    topSlot,
    emptyText,
  }: ArticleListProps,
  ctx: Context,
) {
  let listEl: HTMLDivElement | null = null;
  // Set when selection originates from a mouse click — suppresses the auto-recenter so a
  // click only highlights the row in place. Keyboard navigation leaves it false.
  let clickSelect = false;
  const isEmpty = computed(() => read(articles).length === 0);
  const hasSearchTab = computed(() => Boolean(read(searchTab)));

  ctx.onMount(() => {
    // Mobile: pin the list to its first row on every fresh (re)load — on BOTH the
    // `loading` rising edge (skeleton appears) and falling edge (real rows arrive).
    ctx.watch(
      () => [Boolean(read(isMobile)), Boolean(read(loading))] as const,
      ([mobile]) => {
        if (!mobile || !listEl) return;
        listEl.scrollTop = 0;
      },
      { immediate: true, equals: shallowEqual },
    );

    ctx.watch(
      () => read(selectedArticle)?.id,
      (selectedId) => {
        if (read(isMobile)) return; // PC-only behavior — mobile is a single pane, no list paging
        if (clickSelect) {
          clickSelect = false;
          return;
        }
        if (!selectedId || !listEl) return;
        const container = listEl;
        const el = container.querySelector<HTMLElement>(`[data-id="${selectedId}"]`);
        if (!el) return;
        const margin = Math.min(el.offsetHeight * 1.5, container.clientHeight / 3);
        const top = el.offsetTop;
        const bottom = top + el.offsetHeight;
        const viewTop = container.scrollTop;
        const viewBottom = viewTop + container.clientHeight;
        if (top < viewTop + margin || bottom > viewBottom - margin) {
          const center = top + el.offsetHeight / 2 - container.clientHeight / 2;
          container.scrollTo({ top: Math.max(0, center) });
        }
      },
      { immediate: true },
    );
  });

  return (
    <div
      style={() => {
        const mobile = Boolean(read(isMobile));
        return {
          width: mobile ? '100%' : '380px',
          flexShrink: 0,
          background: 'var(--bg)',
          borderRight: mobile ? 'none' : '1px solid var(--border)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          height: mobile ? '100%' : undefined,
        };
      }}
    >
      <div
        style={() => {
          const mobile = Boolean(read(isMobile));
          return {
            padding: mobile ? '0 16px' : '14px 16px 12px',
            height: mobile ? '52px' : undefined,
            borderBottom: '1px solid var(--border-light)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexShrink: 0,
          };
        }}
      >
        {() =>
          read(isMobile) ? (
            <button
              onClick={onBack}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '2px',
                color: 'var(--accent)',
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                padding: '6px 8px 6px 0',
                fontSize: 'var(--text-xl)',
                flexShrink: 0,
              }}
            >
              <Icon icon={ChevronLeft} size={20} strokeWidth={2} />
            </button>
          ) : null
        }
        {() =>
          !read(isMobile) && read(sidebarCollapsed) && onToggleSidebar ? (
            <button
              onClick={onToggleSidebar}
              title="展开侧边栏"
              style={{
                color: 'var(--text-tertiary)',
                padding: '4px',
                marginRight: '8px',
                borderRadius: 'var(--radius-sm)',
                transition: 'color 0.15s',
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                flexShrink: 0,
              }}
              className="hover-accent"
            >
              <Icon icon={PanelLeft} size={14} />
            </button>
          ) : null
        }
        <h2
          style={() => ({
            fontSize: read(isMobile) ? 'var(--text-prose)' : 'var(--text-xl)',
            fontWeight: 'var(--weight-semibold)',
            color: 'var(--text-primary)',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            flex: 1,
          })}
        >
          {() => read(viewTitle) ?? ''}
        </h2>
        {() =>
          read(showModeToggle) && onSetListMode ? (
            <ModeToggle mode={() => read(listMode) ?? 'latest'} onSet={onSetListMode} />
          ) : null
        }
        {() =>
          hasSearchTab.get() && onSetSearchTab ? (
            <SearchTabToggle tab={() => read(searchTab) ?? 'results'} onSet={onSetSearchTab} />
          ) : null
        }
      </div>
      {topSlot}

      <div
        ref={(el) => (listEl = el as HTMLDivElement | null)}
        style={{ flex: 1, overflowY: 'auto' }}
      >
        {() => {
          if (read(loading)) {
            const mobile = Boolean(read(isMobile));
            return Array.from({ length: 7 }, () => <SkeletonItem isMobile={mobile} />);
          }
          if (isEmpty.get()) {
            return (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  height: '100%',
                  color: 'var(--text-tertiary)',
                  fontSize: 'var(--text-md)',
                  flexDirection: 'column',
                  gap: '12px',
                }}
              >
                <span>{() => read(emptyText) ?? '暂无文章'}</span>
                <button
                  onClick={onRefresh}
                  style={{
                    fontSize: 'var(--text-sm)',
                    color: 'var(--accent)',
                    padding: '4px 10px',
                    border: '1px solid var(--accent)',
                    borderRadius: 'var(--radius-sm)',
                    cursor: 'pointer',
                    background: 'none',
                  }}
                >
                  重新加载
                </button>
              </div>
            );
          }
          return (
            <For each={() => read(articles)} key={(a) => a.id}>
              {(article) => (
                <ArticleItem
                  article={article}
                  selected={() => read(selectedArticle)?.id === article.get().id}
                  onClick={() => {
                    clickSelect = true;
                    onSelectArticle(article.peek());
                  }}
                  onPlay={onPlay}
                  episodePlaying={() =>
                    read(currentEpisode)?.id === article.get().id && Boolean(read(isPlaying))
                  }
                  episodeBuffering={() =>
                    read(currentEpisode)?.id === article.get().id && Boolean(read(isBuffering))
                  }
                  isMobile={isMobile}
                  hideFeedName={hideFeedName}
                />
              )}
            </For>
          );
        }}
      </div>
    </div>
  );
}

// Segmented control: 最新 (strict global newest) vs 摘要 (per-feed quota, every feed represented).
function ModeToggle(
  { mode, onSet }: { mode: MaybeReactive<ListMode>; onSet: (mode: ListMode) => void },
  _ctx: Context,
) {
  return (
    <Segmented
      value={mode}
      onSet={onSet}
      options={[
        { value: 'latest', label: '最新', title: '严格按时间显示最新文章' },
        { value: 'digest', label: '摘要', title: '每个订阅源公平展示其最新文章' },
      ]}
    />
  );
}

// 结果 (search's own matching) vs 趋势 (the same query as a per-day count).
function SearchTabToggle(
  { tab, onSet }: { tab: MaybeReactive<SearchTab>; onSet: (tab: SearchTab) => void },
  _ctx: Context,
) {
  return (
    <Segmented
      value={tab}
      onSet={onSet}
      options={[
        { value: 'results', label: '结果', title: '搜索结果' },
        { value: 'trend', label: '趋势', title: '按天统计提到该关键词的文章数' },
      ]}
    />
  );
}

function SkeletonItem({ isMobile }: { isMobile?: boolean }) {
  const p = isMobile ? '14px 16px' : '12px 16px';
  return (
    <div style={{ padding: p, borderBottom: '1px solid var(--border-light)' }}>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <div className="skeleton-bar" style={{ height: '10px', width: '38%' }} />
        <div className="skeleton-bar" style={{ height: '12px', width: '92%' }} />
        <div className="skeleton-bar" style={{ height: '12px', width: '68%' }} />
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '2px' }}>
          <div className="skeleton-bar" style={{ height: '10px', width: '55%' }} />
          <div className="skeleton-bar" style={{ height: '10px', width: '15%' }} />
        </div>
      </div>
    </div>
  );
}

interface ArticleItemProps {
  article: ReadonlySignal<Article>;
  selected: MaybeReactive<boolean>;
  onClick: () => void;
  onPlay?: (article: Article) => void;
  episodePlaying: MaybeReactive<boolean>;
  episodeBuffering: MaybeReactive<boolean>;
  isMobile?: MaybeReactive<boolean>;
  hideFeedName?: MaybeReactive<boolean>;
}

function ArticleItem(
  {
    article,
    selected,
    onClick,
    onPlay,
    episodePlaying,
    episodeBuffering,
    isMobile,
    hideFeedName,
  }: ArticleItemProps,
  _ctx: Context,
) {
  const hasAudio = computed(() => Boolean(article.get().audioUrl));
  const getTitleStyle = () => ({
    fontSize: read(isMobile) ? 'var(--text-lg)' : 'var(--text-md)',
    fontWeight: 'var(--weight-regular)',
    color: 'var(--text-primary)',
    lineHeight: 1.45,
    display: '-webkit-box',
    WebkitLineClamp: 2,
    WebkitBoxOrient: 'vertical',
    overflow: 'hidden',
  });
  const timeStyle = {
    fontSize: 'var(--text-xs)',
    color: 'var(--text-tertiary)',
    fontVariantNumeric: 'tabular-nums',
    flexShrink: 0,
  };

  return (
    <div
      role="button"
      data-id={() => article.get().id}
      onClick={onClick}
      className={() => (!read(selected) && !read(isMobile) ? 'hover-bg' : '')}
      style={() => ({
        position: 'relative',
        padding: read(isMobile) ? '14px 16px' : '12px 16px',
        background: read(selected) ? 'var(--bg-selected)' : 'transparent',
        borderBottom: '1px solid var(--border-light)',
        cursor: 'default',
        transition: 'background 0.12s',
        animation: 'fadeIn 0.25s ease both',
      })}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          {() => {
            const a = article.get();
            const displayTitle = a.titleZh?.trim() || a.title;
            if (read(hideFeedName)) {
              return (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '8px',
                    marginBottom: a.audioUrl ? '4px' : 0,
                  }}
                >
                  <div style={{ ...getTitleStyle(), flex: 1, minWidth: 0 }}>
                    {decodeEntities(displayTitle)}
                  </div>
                  <span style={{ ...timeStyle, marginTop: '1px' }}>{formatDate(a.pubDate)}</span>
                </div>
              );
            }
            return (
              <>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'baseline',
                    gap: '8px',
                    marginBottom: '4px',
                  }}
                >
                  {a.feedName && (
                    <span
                      style={{
                        fontSize: 'var(--text-xs)',
                        fontWeight: 'var(--weight-semibold)',
                        letterSpacing: '0.06em',
                        textTransform: 'uppercase',
                        color: 'var(--accent-light)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        minWidth: 0,
                      }}
                    >
                      {a.feedName}
                    </span>
                  )}
                  <span style={{ ...timeStyle, marginLeft: 'auto' }}>{formatDate(a.pubDate)}</span>
                </div>
                <div style={{ ...getTitleStyle(), marginBottom: a.audioUrl ? '4px' : 0 }}>
                  {decodeEntities(displayTitle)}
                </div>
              </>
            );
          }}
          {() => {
            if (!hasAudio.get()) return null;
            return (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onPlay?.(article.peek());
                }}
                style={() => {
                  const playing = Boolean(read(episodePlaying));
                  const buffering = Boolean(read(episodeBuffering));
                  return {
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: 'var(--text-xs)',
                    fontWeight: 'var(--weight-medium)',
                    color: playing || buffering ? 'var(--accent)' : 'var(--accent-light)',
                    background: 'none',
                    border: 'none',
                    borderRadius: 'var(--radius-xs)',
                    cursor: 'pointer',
                    padding: '2px 6px',
                  };
                }}
              >
                {() =>
                  read(episodeBuffering) ? (
                    <Icon
                      icon={Loader2}
                      size={10}
                      strokeWidth={2}
                      style={{ animation: 'spin 0.8s linear infinite' }}
                    />
                  ) : (
                    <Icon
                      icon={Mic}
                      size={10}
                      strokeWidth={() => (read(episodePlaying) ? 2.5 : 2)}
                    />
                  )
                }
                {() =>
                  read(episodeBuffering)
                    ? '加载中'
                    : read(episodePlaying)
                      ? '播放中'
                      : article.get().audioDuration || '播客'
                }
              </button>
            );
          }}
        </div>
      </div>
    </div>
  );
}
