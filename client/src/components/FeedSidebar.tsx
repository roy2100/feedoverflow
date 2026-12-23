import {
  RefreshCw,
  Plus,
  Calendar,
  Star,
  FileText,
  Podcast,
  History,
  Rss,
  Folder,
  SquarePen,
  SlidersHorizontal,
  PanelLeft,
  Search,
  Filter,
  X,
  ChevronRight,
  ChevronDown,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { faviconDomain } from '../faviconDomain';
import type { Collection, Feed, View } from '../types';

function FeedIcon({ url }: { url: string }) {
  const [failed, setFailed] = useState(false);
  const domain = faviconDomain(url);
  if (failed || !domain) {
    return <Rss size={15} strokeWidth={1.75} style={{ color: 'var(--text-tertiary)' }} />;
  }
  return (
    <img
      src={`/api/favicon?domain=${domain}`}
      alt=""
      width={16}
      height={16}
      style={{ borderRadius: 'var(--radius-xs)', objectFit: 'contain', flexShrink: 0 }}
      onError={() => setFailed(true)}
    />
  );
}

interface FeedSidebarProps {
  isMobile?: boolean;
  feeds: Feed[];
  collections: Collection[];
  selectedView: View;
  onSelectView: (view: View) => void;
  onRefresh: () => void;
  onToggleSidebar?: (() => void) | null;
  onOpenAddModal: () => void;
  onOpenManageModal?: (() => void) | null;
  onOpenSettings?: (() => void) | null;
  onSearch?: (query: string) => void;
  // Scoped-search toggle (desktop only). `scopeLabel` is non-null only when the base view is
  // scopable (Starred / a feed); the toggle button renders only then.
  scopedSearch?: boolean;
  scopeLabel?: string | null;
  onToggleSearchScope?: () => void;
}

export default function FeedSidebar({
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
}: FeedSidebarProps) {
  const [query, setQuery] = useState('');
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const isComposing = useRef(false);

  // Keep the box in sync when search is exited from elsewhere (e.g. a feed click).
  useEffect(() => {
    if (selectedView.type !== 'search' && selectedView.type !== 'trend') setQuery('');
  }, [selectedView.type]);

  // Clear the debounce timer on unmount to avoid calling `onSearch` after the component is gone.
  useEffect(() => {
    return () => {
      if (debounce.current) clearTimeout(debounce.current);
    };
  }, []);

  const debouncedSearch = (value: string) => {
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(() => onSearch?.(value.trim()), 250);
  };

  const handleChange = (value: string) => {
    setQuery(value);
    if (isMobile) return; // mobile searches on submit to avoid sliding away mid-typing
    if (isComposing.current) return; // don't search while IME composing
    debouncedSearch(value);
  };

  const handleCompositionStart = () => {
    isComposing.current = true;
  };

  const handleCompositionEnd = (e: React.CompositionEvent<HTMLInputElement>) => {
    isComposing.current = false;
    if (isMobile) return;
    debouncedSearch(e.currentTarget.value);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (debounce.current) clearTimeout(debounce.current);
    onSearch?.(query.trim());
  };

  const clearSearch = () => {
    setQuery('');
    if (debounce.current) clearTimeout(debounce.current);
    onSearch?.('');
  };

  // Scope toggle shows only on desktop and only when the base view is scopable (scopeLabel set).
  const scopeToggle = !isMobile && !!onToggleSearchScope && !!scopeLabel;

  // During a scoped search, keep the scoped base row (Starred / a feed) highlighted in the
  // sidebar — otherwise the selection would visually disappear while searching.
  const scoped = selectedView.type === 'search' ? selectedView.scope : undefined;
  const hlType = scoped ? scoped.kind : selectedView.type;
  const hlFeedId = scoped?.kind === 'feed' ? scoped.feedId : selectedView.feed?.id;
  const hlCollectionId = scoped ? undefined : selectedView.collection?.id;

  const activeFeeds = feeds.filter((f) => !f.archived);
  const archivedFeeds = feeds.filter((f) => f.archived);
  const [archivedOpen, setArchivedOpen] = useState(false);

  // Auto-expand the archived section whenever an archived feed is selected so
  // the highlighted row stays visible in the nav.
  useEffect(() => {
    if (hlType === 'feed' && hlFeedId && archivedFeeds.some((f) => f.id === hlFeedId)) {
      setArchivedOpen(true);
    }
  }, [hlType, hlFeedId, archivedFeeds]);

  return (
    <aside
      style={{
        width: isMobile ? '100%' : 260,
        flexShrink: 0,
        background: 'var(--bg-panel)',
        borderRight: isMobile ? 'none' : '1px solid var(--border)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        height: isMobile ? '100%' : undefined,
        animation: 'slideIn 0.2s ease',
      }}
    >
      {/* Header */}
      <div
        style={{
          padding: isMobile ? '16px 16px 14px' : '16px 14px 12px',
          borderBottom: isMobile ? '1px solid var(--border-light)' : 'none',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {!isMobile && onToggleSidebar && (
            <IconBtn onClick={onToggleSidebar} title="收起侧边栏">
              <PanelLeft size={15} strokeWidth={1.75} />
            </IconBtn>
          )}
          <span
            style={{
              fontSize: 'var(--text-xl)',
              fontWeight: 'var(--weight-semibold)',
              letterSpacing: '-0.01em',
              color: isMobile ? 'var(--text-primary)' : 'var(--text-tertiary)',
            }}
          >
            订阅
          </span>
        </div>
        <div style={{ display: 'flex', gap: isMobile ? 8 : 2 }}>
          <IconBtn onClick={onRefresh} title="刷新">
            <RefreshCw size={isMobile ? 17 : 15} strokeWidth={1.75} />
          </IconBtn>
          {/* Not a gear: the gear is 设置 in the footer, and two of them meant two
              different things. This one manages content — 订阅源 and 合集. */}
          {onOpenManageModal && (
            <IconBtn onClick={onOpenManageModal} title="管理订阅源与合集">
              <SquarePen size={isMobile ? 17 : 15} strokeWidth={1.75} />
            </IconBtn>
          )}
          <IconBtn onClick={onOpenAddModal} title="添加订阅">
            <Plus size={isMobile ? 17 : 15} strokeWidth={1.75} />
          </IconBtn>
        </div>
      </div>

      {/* Search */}
      {onSearch && (
        <form
          onSubmit={handleSubmit}
          style={{
            padding: isMobile ? '12px 16px 6px' : '2px 12px 12px',
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <Search
            size={13}
            style={{
              position: 'absolute',
              left: isMobile ? 28 : 22,
              color: 'var(--text-tertiary)',
              pointerEvents: 'none',
            }}
          />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => handleChange(e.target.value)}
            onCompositionStart={handleCompositionStart}
            onCompositionEnd={handleCompositionEnd}
            placeholder={scopedSearch && scopeLabel ? `在「${scopeLabel}」中搜索…` : '搜索文章…'}
            enterKeyHint="search"
            style={{
              width: '100%',
              padding: isMobile
                ? '10px 28px 10px 32px'
                : `6px ${20 + (scopeToggle ? 20 : 0) + (query ? 20 : 0)}px 6px 30px`,
              fontSize: isMobile ? 'var(--text-xl)' : 'var(--text-md)',
              color: 'var(--text-primary)',
              background: 'var(--bg)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-md)',
              boxShadow: 'var(--shadow-xs)',
              outline: 'none',
              transition: 'border-color 0.15s',
            }}
          />
          <div
            style={{
              position: 'absolute',
              right: isMobile ? 24 : 18,
              display: 'flex',
              alignItems: 'center',
              gap: 2,
            }}
          >
            {query && (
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
                  padding: 2,
                }}
              >
                <X size={14} />
              </button>
            )}
            {scopeToggle && (
              <button
                type="button"
                onClick={() => {
                  onToggleSearchScope?.();
                  inputRef.current?.focus();
                }}
                title={scopedSearch ? `在「${scopeLabel}」中搜索` : '全局搜索'}
                aria-pressed={scopedSearch}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  color: scopedSearch ? 'var(--accent)' : 'var(--text-tertiary)',
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  padding: 2,
                }}
              >
                <Filter size={14} fill={scopedSearch ? 'var(--accent)' : 'none'} />
              </button>
            )}
          </div>
        </form>
      )}

      {/* Nav */}
      <nav style={{ flex: 1, overflowY: 'auto', padding: isMobile ? '8px 0 12px' : '6px 0 12px' }}>
        {!isMobile && <SectionLabel>智能订阅</SectionLabel>}
        {isMobile && <SectionLabel>智能订阅</SectionLabel>}

        <NavItem
          isMobile={isMobile}
          label="今日"
          icon={<Calendar size={isMobile ? 17 : 15} strokeWidth={1.75} />}
          iconColor="var(--icon-today)"
          selected={hlType === 'today'}
          onClick={() => onSelectView({ type: 'today' })}
        />
        <NavItem
          isMobile={isMobile}
          label="全部"
          icon={<FileText size={isMobile ? 17 : 15} strokeWidth={1.75} />}
          iconColor="var(--text-secondary)"
          selected={hlType === 'all'}
          onClick={() => onSelectView({ type: 'all' })}
        />
        <NavItem
          isMobile={isMobile}
          label="收藏"
          icon={<Star size={isMobile ? 17 : 15} strokeWidth={1.75} />}
          iconColor="var(--star)"
          selected={hlType === 'starred'}
          onClick={() => onSelectView({ type: 'starred' })}
        />
        <NavItem
          isMobile={isMobile}
          label="播客"
          icon={<Podcast size={isMobile ? 17 : 15} strokeWidth={1.75} />}
          iconColor="var(--icon-podcast)"
          selected={hlType === 'podcast'}
          onClick={() => onSelectView({ type: 'podcast' })}
        />
        <NavItem
          isMobile={isMobile}
          label="最近阅读"
          icon={<History size={isMobile ? 17 : 15} strokeWidth={1.75} />}
          iconColor="var(--text-secondary)"
          selected={hlType === 'history'}
          onClick={() => onSelectView({ type: 'history' })}
        />

        {/* Collections — saved streams merging several feeds. Purely a list, like
            订阅源 below: creating and editing them lives in the 管理 modal's 合集
            tab, so an empty section has nothing to offer and doesn't render. */}
        {collections.length > 0 && (
          <SectionLabel style={{ marginTop: 20 }}>合集 ({collections.length})</SectionLabel>
        )}
        {collections.map((collection) => (
          <NavItem
            key={collection.id}
            isMobile={isMobile}
            label={collection.name}
            icon={<Folder size={isMobile ? 17 : 15} strokeWidth={1.75} />}
            iconColor="var(--icon-collection)"
            selected={hlType === 'collection' && hlCollectionId === collection.id}
            onClick={() => onSelectView({ type: 'collection', collection })}
          />
        ))}

        {/* Feed list */}
        {activeFeeds.length > 0 && (
          <SectionLabel style={{ marginTop: 20 }}>订阅源 ({activeFeeds.length})</SectionLabel>
        )}
        {activeFeeds.map((feed) => {
          const isSelected = hlType === 'feed' && hlFeedId === feed.id;
          return (
            <NavItem
              key={feed.id}
              isMobile={isMobile}
              label={feed.name}
              icon={<FeedIcon url={feed.url} />}
              selected={isSelected}
              onClick={() => onSelectView({ type: 'feed', feed })}
            />
          );
        })}

        {/* Archived feeds — collapsed by default to keep the daily reading list quiet. */}
        {archivedFeeds.length > 0 && (
          <>
            <button
              type="button"
              onClick={() => setArchivedOpen((v) => !v)}
              aria-expanded={archivedOpen}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                marginTop: 20,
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
              {archivedOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
              <span>已归档 ({archivedFeeds.length})</span>
            </button>
            {archivedOpen &&
              archivedFeeds.map((feed) => {
                const isSelected = hlType === 'feed' && hlFeedId === feed.id;
                return (
                  <NavItem
                    key={feed.id}
                    isMobile={isMobile}
                    label={feed.name}
                    icon={<FeedIcon url={feed.url} />}
                    selected={isSelected}
                    muted
                    onClick={() => onSelectView({ type: 'feed', feed })}
                  />
                );
              })}
          </>
        )}
      </nav>

      {/* Footer — desktop only */}
      {!isMobile && (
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
              <SlidersHorizontal size={15} strokeWidth={1.75} />
            </IconBtn>
          )}
        </div>
      )}
    </aside>
  );
}

interface IconBtnProps {
  onClick: () => void;
  title: string;
  children: React.ReactNode;
}

function IconBtn({ onClick, title, children }: IconBtnProps) {
  return (
    <button
      onClick={onClick}
      title={title}
      aria-label={title}
      style={{
        color: 'var(--text-tertiary)',
        padding: 6,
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
  children: React.ReactNode;
  style?: React.CSSProperties;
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
  label: string;
  icon?: React.ReactNode;
  iconColor?: string;
  count?: number;
  selected: boolean;
  muted?: boolean;
  onClick: () => void;
  isMobile?: boolean;
}

function NavItem({
  label,
  icon,
  iconColor,
  count,
  selected,
  muted,
  onClick,
  isMobile,
}: NavItemProps) {
  // Desktop only: with three panes on screen the highlight says which view the list and
  // reader panes are showing. Mobile is one pane at a time, so on the way back there is
  // nothing left for it to point at — it just marks the row you came from, which you
  // already know. `selected` still drives the desktop styling; mobile drops the visuals.
  const hl = selected && !isMobile;
  return (
    <button
      onClick={onClick}
      style={{
        width: isMobile ? '100%' : 'calc(100% - 16px)',
        margin: isMobile ? 0 : '1px 8px',
        display: 'flex',
        alignItems: 'center',
        padding: isMobile ? '12px 16px' : '6px 10px',
        gap: isMobile ? 12 : 10,
        ...(isMobile ? {} : { borderRadius: 'var(--radius-md)' }),
        background: hl ? 'var(--bg-selected)' : 'transparent',
        color: hl
          ? 'var(--text-primary)'
          : muted
            ? 'var(--text-tertiary)'
            : 'var(--text-secondary)',
        opacity: muted && !hl ? 0.8 : 1,
        fontSize: isMobile ? 'var(--text-xl)' : 'var(--text-md)',
        fontWeight: hl ? 'var(--weight-medium)' : 'var(--weight-regular)',
        textAlign: 'left',
        border: 'none',
        cursor: 'default',
        transition: 'background 0.12s, color 0.12s',
        borderBottom: isMobile ? '1px solid var(--border-light)' : 'none',
      }}
      className={!hl && !isMobile ? 'hover-bg' : undefined}
    >
      {icon && (
        <span style={{ color: iconColor, display: 'flex', alignItems: 'center', flexShrink: 0 }}>
          {icon}
        </span>
      )}
      <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {label}
      </span>
      {count != null && count > 0 && (
        <span
          style={{
            fontSize: 'var(--text-sm)',
            color: hl ? 'var(--accent)' : 'var(--text-tertiary)',
            fontWeight: 'var(--weight-medium)',
            flexShrink: 0,
          }}
        >
          {count > 999 ? '999+' : count}
        </span>
      )}
    </button>
  );
}
