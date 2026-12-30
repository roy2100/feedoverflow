import {
  Calendar,
  ChevronDown,
  ChevronRight,
  FileText,
  Filter,
  Folder,
  History,
  PanelLeft,
  Plus,
  Podcast,
  RefreshCw,
  Rss,
  Search,
  SlidersHorizontal,
  SquarePen,
  Star,
  X,
} from 'lucide';
import {
  For,
  computed,
  read,
  signal,
  type ChildValue,
  type Context,
  type MaybeReactive,
} from 'underreact';
import { Icon } from 'underreact/x/icon';

import { faviconDomain } from '../faviconDomain';
import type { Collection, Feed, View } from '../types';

function FeedIcon({ url }: { url: MaybeReactive<string> }, _ctx: Context) {
  const failed = signal(false);
  return (
    <>
      {() => {
        const domain = faviconDomain(read(url));
        if (failed.get() || !domain) {
          return (
            <Icon
              icon={Rss}
              size={15}
              strokeWidth={1.75}
              style={{ color: 'var(--text-tertiary)' }}
            />
          );
        }
        return (
          <img
            src={`/api/favicon?domain=${domain}`}
            alt=""
            width={16}
            height={16}
            style={{ borderRadius: 'var(--radius-xs)', objectFit: 'contain', flexShrink: 0 }}
            onError={() => failed.set(true)}
          />
        );
      }}
    </>
  );
}

interface FeedSidebarProps {
  isMobile?: MaybeReactive<boolean>;
  feeds: MaybeReactive<Feed[]>;
  collections: MaybeReactive<Collection[]>;
  selectedView: MaybeReactive<View>;
  onSelectView: (view: View) => void;
  onRefresh: () => void;
  onToggleSidebar?: (() => void) | null;
  onOpenAddModal: () => void;
  onOpenManageModal?: (() => void) | null;
  onOpenSettings?: (() => void) | null;
  onSearch?: (query: string) => void;
  scopedSearch?: MaybeReactive<boolean>;
  scopeLabel?: MaybeReactive<string | null | undefined>;
  onToggleSearchScope?: () => void;
}

export default function FeedSidebar(
  {
    isMobile,
    feeds,
    collections,
    selectedView,
    onSelectView,
    onRefresh,
    onToggleSidebar,
    onOpenAddModal,
    onOpenManageModal,
    onOpenSettings,
    onSearch,
    scopedSearch,
    scopeLabel,
    onToggleSearchScope,
  }: FeedSidebarProps,
  ctx: Context,
) {
  const query = signal('');
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let inputEl: HTMLInputElement | null = null;
  let isComposing = false;

  ctx.watch(
    () => read(selectedView).type,
    (type) => {
      if (type !== 'search' && type !== 'trend') query.set('');
    },
  );

  ctx.defer(() => {
    if (debounceTimer) clearTimeout(debounceTimer);
  });

  const debouncedSearch = (value: string) => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => onSearch?.(value.trim()), 250);
  };

  const handleChange = (value: string) => {
    query.set(value);
    if (read(isMobile)) return; // mobile searches on submit to avoid sliding away mid-typing
    if (isComposing) return; // don't search while IME composing
    debouncedSearch(value);
  };

  const handleCompositionStart = () => {
    isComposing = true;
  };

  const handleCompositionEnd = (e: CompositionEvent) => {
    isComposing = false;
    if (read(isMobile)) return;
    debouncedSearch((e.currentTarget as HTMLInputElement).value);
  };

  const handleSubmit = (e: SubmitEvent) => {
    e.preventDefault();
    if (debounceTimer) clearTimeout(debounceTimer);
    onSearch?.(query.peek().trim());
  };

  const clearSearch = () => {
    query.set('');
    if (debounceTimer) clearTimeout(debounceTimer);
    onSearch?.('');
  };

  const scopeToggle = computed(
    () => !read(isMobile) && !!onToggleSearchScope && !!read(scopeLabel),
  );

  const highlight = computed(() => {
    const view = read(selectedView);
    const scoped = view.type === 'search' ? view.scope : undefined;
    return {
      type: scoped ? scoped.kind : view.type,
      feedId: scoped?.kind === 'feed' ? scoped.feedId : view.feed?.id,
      collectionId: scoped ? undefined : view.collection?.id,
    };
  });

  const activeFeeds = computed(() => read(feeds).filter((f) => !f.archived));
  const archivedFeeds = computed(() => read(feeds).filter((f) => f.archived));
  const hasCollections = computed(() => read(collections).length > 0);
  const hasActiveFeeds = computed(() => activeFeeds.get().length > 0);
  const hasArchivedFeeds = computed(() => archivedFeeds.get().length > 0);
  const archivedOpen = signal(false);

  ctx.watch(
    () => {
      const hl = highlight.get();
      const archived = archivedFeeds.get();
      return hl.type === 'feed' && !!hl.feedId && archived.some((f) => f.id === hl.feedId);
    },
    (shouldOpen) => {
      if (shouldOpen) archivedOpen.set(true);
    },
    { immediate: true },
  );

  const iconSize = computed(() => (read(isMobile) ? 17 : 15));

  return (
    <aside
      style={() => {
        const mobile = Boolean(read(isMobile));
        return {
          width: mobile ? '100%' : '260px',
          flexShrink: 0,
          background: 'var(--bg-panel)',
          borderRight: mobile ? 'none' : '1px solid var(--border)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          height: mobile ? '100%' : undefined,
          animation: 'slideIn 0.2s ease',
        };
      }}
    >
      {/* Header */}
      <div
        style={() => {
          const mobile = Boolean(read(isMobile));
          return {
            padding: mobile ? '16px 16px 14px' : '16px 14px 12px',
            borderBottom: mobile ? '1px solid var(--border-light)' : 'none',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          };
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {() =>
            !read(isMobile) && onToggleSidebar ? (
              <IconBtn onClick={onToggleSidebar} title="收起侧边栏">
                <Icon icon={PanelLeft} size={15} strokeWidth={1.75} />
              </IconBtn>
            ) : null
          }
          <span
            style={() => ({
              fontSize: 'var(--text-xl)',
              fontWeight: 'var(--weight-semibold)',
              letterSpacing: '-0.01em',
              color: read(isMobile) ? 'var(--text-primary)' : 'var(--text-tertiary)',
            })}
          >
            订阅
          </span>
        </div>
        <div style={() => ({ display: 'flex', gap: read(isMobile) ? '8px' : '2px' })}>
          <IconBtn onClick={onRefresh} title="刷新">
            <Icon icon={RefreshCw} size={iconSize} strokeWidth={1.75} />
          </IconBtn>
          {onOpenManageModal && (
            <IconBtn onClick={onOpenManageModal} title="管理订阅源与合集">
              <Icon icon={SquarePen} size={iconSize} strokeWidth={1.75} />
            </IconBtn>
          )}
          <IconBtn onClick={onOpenAddModal} title="添加订阅">
            <Icon icon={Plus} size={iconSize} strokeWidth={1.75} />
          </IconBtn>
        </div>
      </div>

      {/* Search */}
      {onSearch && (
        <form
          onSubmit={handleSubmit}
          style={() => ({
            padding: read(isMobile) ? '12px 16px 6px' : '2px 12px 12px',
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
          })}
        >
          <Icon
            icon={Search}
            size={13}
            style={() => ({
              position: 'absolute',
              left: read(isMobile) ? '28px' : '22px',
              color: 'var(--text-tertiary)',
              pointerEvents: 'none',
            })}
          />
          <input
            ref={(el) => (inputEl = el as HTMLInputElement | null)}
            type="search"
            value={query}
            onInput={(e) => handleChange((e.currentTarget as HTMLInputElement).value)}
            onCompositionStart={handleCompositionStart}
            onCompositionEnd={handleCompositionEnd}
            placeholder={() => {
              const label = read(scopeLabel);
              return read(scopedSearch) && label ? `在「${label}」中搜索…` : '搜索文章…';
            }}
            enterKeyHint="search"
            style={() => {
              const mobile = Boolean(read(isMobile));
              const padRight = 20 + (scopeToggle.get() ? 20 : 0) + (query.get() ? 20 : 0);
              return {
                width: '100%',
                padding: mobile ? '10px 28px 10px 32px' : `6px ${padRight}px 6px 30px`,
                fontSize: mobile ? 'var(--text-xl)' : 'var(--text-md)',
                color: 'var(--text-primary)',
                background: 'var(--bg)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-md)',
                boxShadow: 'var(--shadow-xs)',
                outline: 'none',
                transition: 'border-color 0.15s',
              };
            }}
          />
          <div
            style={() => ({
              position: 'absolute',
              right: read(isMobile) ? '24px' : '18px',
              display: 'flex',
              alignItems: 'center',
              gap: '2px',
            })}
          >
            {() =>
              query.get() ? (
                <button
                  type="button"
                  onClick={clearSearch}
                  title="清除"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    color: 'var(--text-tertiary)',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    padding: '2px',
                  }}
                >
                  <Icon icon={X} size={14} />
                </button>
              ) : null
            }
            {() =>
              scopeToggle.get() ? (
                <button
                  type="button"
                  onClick={() => {
                    onToggleSearchScope?.();
                    inputEl?.focus();
                  }}
                  title={() =>
                    read(scopedSearch) ? `在「${read(scopeLabel)}」中搜索` : '全局搜索'
                  }
                  aria-pressed={() => Boolean(read(scopedSearch))}
                  style={() => ({
                    display: 'flex',
                    alignItems: 'center',
                    color: read(scopedSearch) ? 'var(--accent)' : 'var(--text-tertiary)',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    padding: '2px',
                  })}
                >
                  <Icon
                    icon={Filter}
                    size={14}
                    style={() => ({ fill: read(scopedSearch) ? 'var(--accent)' : 'none' })}
                  />
                </button>
              ) : null
            }
          </div>
        </form>
      )}

      {/* Nav */}
      <nav
        style={() => ({
          flex: 1,
          overflowY: 'auto',
          padding: read(isMobile) ? '8px 0 12px' : '6px 0 12px',
        })}
      >
        <SectionLabel>智能订阅</SectionLabel>

        <NavItem
          isMobile={isMobile}
          label="今日"
          icon={<Icon icon={Calendar} size={iconSize} strokeWidth={1.75} />}
          iconColor="var(--icon-today)"
          selected={() => highlight.get().type === 'today'}
          onClick={() => onSelectView({ type: 'today' })}
        />
        <NavItem
          isMobile={isMobile}
          label="全部"
          icon={<Icon icon={FileText} size={iconSize} strokeWidth={1.75} />}
          iconColor="var(--text-secondary)"
          selected={() => highlight.get().type === 'all'}
          onClick={() => onSelectView({ type: 'all' })}
        />
        <NavItem
          isMobile={isMobile}
          label="收藏"
          icon={<Icon icon={Star} size={iconSize} strokeWidth={1.75} />}
          iconColor="var(--star)"
          selected={() => highlight.get().type === 'starred'}
          onClick={() => onSelectView({ type: 'starred' })}
        />
        <NavItem
          isMobile={isMobile}
          label="播客"
          icon={<Icon icon={Podcast} size={iconSize} strokeWidth={1.75} />}
          iconColor="var(--icon-podcast)"
          selected={() => highlight.get().type === 'podcast'}
          onClick={() => onSelectView({ type: 'podcast' })}
        />
        <NavItem
          isMobile={isMobile}
          label="最近阅读"
          icon={<Icon icon={History} size={iconSize} strokeWidth={1.75} />}
          iconColor="var(--text-secondary)"
          selected={() => highlight.get().type === 'history'}
          onClick={() => onSelectView({ type: 'history' })}
        />

        {() =>
          hasCollections.get() ? (
            <SectionLabel style={{ marginTop: '20px' }}>
              {() => `合集 (${read(collections).length})`}
            </SectionLabel>
          ) : null
        }
        <For each={() => read(collections)} key={(c) => c.id}>
          {(collection) => (
            <NavItem
              isMobile={isMobile}
              label={() => collection.get().name}
              icon={<Icon icon={Folder} size={iconSize} strokeWidth={1.75} />}
              iconColor="var(--icon-collection)"
              selected={() =>
                highlight.get().type === 'collection' &&
                highlight.get().collectionId === collection.get().id
              }
              onClick={() => onSelectView({ type: 'collection', collection: collection.peek() })}
            />
          )}
        </For>

        {() =>
          hasActiveFeeds.get() ? (
            <SectionLabel style={{ marginTop: '20px' }}>
              {() => `订阅源 (${activeFeeds.get().length})`}
            </SectionLabel>
          ) : null
        }
        <For each={activeFeeds} key={(f) => f.id}>
          {(feed) => (
            <NavItem
              isMobile={isMobile}
              label={() => feed.get().name}
              icon={<FeedIcon url={() => feed.get().url} />}
              selected={() =>
                highlight.get().type === 'feed' && highlight.get().feedId === feed.get().id
              }
              onClick={() => onSelectView({ type: 'feed', feed: feed.peek() })}
            />
          )}
        </For>

        {() =>
          hasArchivedFeeds.get() ? (
            <>
              <button
                type="button"
                onClick={() => archivedOpen.update((v) => !v)}
                aria-expanded={() => archivedOpen.get()}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  marginTop: '20px',
                  padding: '4px 16px 6px',
                  fontSize: 'var(--text-xs)',
                  fontWeight: 'var(--weight-semibold)',
                  letterSpacing: '0.06em',
                  color: 'var(--text-tertiary)',
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                {() =>
                  archivedOpen.get() ? (
                    <Icon icon={ChevronDown} size={11} />
                  ) : (
                    <Icon icon={ChevronRight} size={11} />
                  )
                }
                <span>{() => `已归档 (${archivedFeeds.get().length})`}</span>
              </button>
              {() =>
                archivedOpen.get() ? (
                  <For each={archivedFeeds} key={(f) => f.id}>
                    {(feed) => (
                      <NavItem
                        isMobile={isMobile}
                        label={() => feed.get().name}
                        icon={<FeedIcon url={() => feed.get().url} />}
                        selected={() =>
                          highlight.get().type === 'feed' &&
                          highlight.get().feedId === feed.get().id
                        }
                        muted
                        onClick={() => onSelectView({ type: 'feed', feed: feed.peek() })}
                      />
                    )}
                  </For>
                ) : null
              }
            </>
          ) : null
        }
      </nav>

      {/* Footer — desktop only */}
      {() =>
        !read(isMobile) ? (
          <div
            style={{
              borderTop: '1px solid var(--border-light)',
              padding: '10px 14px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <span
              style={{
                fontSize: 'var(--text-xs)',
                color: 'var(--text-tertiary)',
                letterSpacing: '0.04em',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {__BUILD_DATE__}
            </span>
            {onOpenSettings && (
              <IconBtn onClick={onOpenSettings} title="设置">
                <Icon icon={SlidersHorizontal} size={15} strokeWidth={1.75} />
              </IconBtn>
            )}
          </div>
        ) : null
      }
    </aside>
  );
}

interface IconBtnProps {
  onClick: () => void;
  title: string;
  children?: ChildValue;
}

function IconBtn({ onClick, title, children }: IconBtnProps) {
  return (
    <button
      onClick={onClick}
      title={title}
      aria-label={title}
      style={{
        color: 'var(--text-tertiary)',
        padding: '6px',
        borderRadius: 'var(--radius-md)',
        transition: 'color 0.15s, background 0.15s',
        background: 'none',
        border: 'none',
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
      }}
      className="hover-accent-bg"
    >
      {children}
    </button>
  );
}

interface SectionLabelProps {
  children?: ChildValue;
  style?: Record<string, string | number | undefined>;
}

function SectionLabel({ children, style }: SectionLabelProps) {
  return (
    <div
      style={{
        padding: '4px 16px 6px',
        fontSize: 'var(--text-xs)',
        fontWeight: 'var(--weight-semibold)',
        letterSpacing: '0.06em',
        color: 'var(--text-tertiary)',
        ...style,
      }}
    >
      {children}
    </div>
  );
}

interface NavItemProps {
  label: MaybeReactive<string>;
  icon?: ChildValue;
  iconColor?: string;
  count?: number;
  selected: MaybeReactive<boolean>;
  muted?: boolean;
  onClick: () => void;
  isMobile?: MaybeReactive<boolean>;
}

function NavItem(
  { label, icon, iconColor, count, selected, muted, onClick, isMobile }: NavItemProps,
  _ctx: Context,
) {
  const isHighlighted = computed(() => Boolean(read(selected)) && !read(isMobile));
  return (
    <button
      onClick={onClick}
      style={() => {
        const mobile = Boolean(read(isMobile));
        const hl = isHighlighted.get();
        return {
          width: mobile ? '100%' : 'calc(100% - 16px)',
          margin: mobile ? 0 : '1px 8px',
          display: 'flex',
          alignItems: 'center',
          padding: mobile ? '12px 16px' : '6px 10px',
          gap: mobile ? '12px' : '10px',
          ...(mobile ? {} : { borderRadius: 'var(--radius-md)' }),
          background: hl ? 'var(--bg-selected)' : 'transparent',
          color: hl
            ? 'var(--text-primary)'
            : muted
              ? 'var(--text-tertiary)'
              : 'var(--text-secondary)',
          opacity: muted && !hl ? 0.8 : 1,
          fontSize: mobile ? 'var(--text-xl)' : 'var(--text-md)',
          fontWeight: hl ? 'var(--weight-medium)' : 'var(--weight-regular)',
          textAlign: 'left',
          border: 'none',
          cursor: 'default',
          transition: 'background 0.12s, color 0.12s',
          borderBottom: mobile ? '1px solid var(--border-light)' : 'none',
        };
      }}
      className={() => (!isHighlighted.get() && !read(isMobile) ? 'hover-bg' : '')}
    >
      {icon && (
        <span style={{ color: iconColor, display: 'flex', alignItems: 'center', flexShrink: 0 }}>
          {icon}
        </span>
      )}
      <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {() => read(label)}
      </span>
      {count != null && count > 0 && (
        <span
          style={() => ({
            fontSize: 'var(--text-sm)',
            color: isHighlighted.get() ? 'var(--accent)' : 'var(--text-tertiary)',
            fontWeight: 'var(--weight-medium)',
            flexShrink: 0,
          })}
        >
          {count > 999 ? '999+' : count}
        </span>
      )}
    </button>
  );
}
