import {
  Star,
  ExternalLink,
  AlignLeft,
  Mic,
  Play,
  Pause,
  ChevronLeft,
  Maximize2,
  Minimize2,
  Image,
  ImageOff,
  Check,
  Copy,
  MoreHorizontal,
  Loader2,
  Sparkles,
  Languages,
  X,
} from 'lucide-react';
import { useState, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';

import { aiParagraphs, isMostlyHan, requestArticleAI } from '../lib/articleAI';
import type { AIKind } from '../lib/articleAI';
import { decodeEntities } from '../lib/decodeEntities';
import { getNativeBridge } from '../lib/nativeBridge';
import { hasProgress, subscribeProgress } from '../lib/playbackProgress';
import { parseTimestamp, splitTimestamps } from '../lib/timestamps';
import type { Article } from '../types';

// null = nothing fetched, 'loading' = in flight, object = result (full HTML or an error)
type FullContent = null | 'loading' | { html: string } | { error: string };

// One on-demand AI output (摘要 or 译文). `text` accumulates while streaming, so a
// failure mid-translation keeps the paragraphs that did arrive on screen next to
// the error rather than throwing them away.
type AIState = null | {
  status: 'loading' | 'done' | 'error';
  text: string;
  error?: string;
  model?: string;
};

function formatFullDate(dateStr: string | number): string {
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleString('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function hhmm(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

// Meta-row date: drops the year for the current year ("7月27日 18:13"), which is what
// makes the row fit — two unshrinkable full dates crowd the byline out entirely on a
// narrow reader pane. Full precision stays in the title tooltip.
function formatMetaDate(dateStr: string | number): string {
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  const year = d.getFullYear() === new Date().getFullYear() ? '' : `${d.getFullYear()}年`;
  return `${year}${d.getMonth() + 1}月${d.getDate()}日 ${hhmm(d)}`;
}

// A content update on the publication day repeats the date verbatim; show only the
// time in that case.
function formatUpdated(pubDate: string | number, updatedAt: string | number): string {
  const pub = new Date(pubDate);
  const upd = new Date(updatedAt);
  if (isNaN(upd.getTime())) return '';
  if (!isNaN(pub.getTime()) && isSameDay(pub, upd)) return hhmm(upd);
  return formatMetaDate(updatedAt);
}

// Split a comma-separated byline into trimmed names (handles ASCII + full-width commas).
function splitAuthors(author: string): string[] {
  return author
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// Normalize a byline ("A,B,C" → "A · B · C") so multi-author feeds read cleanly.
// No name-count cap: the byline renders in full and the flex row truncates it with a
// CSS ellipsis only when it genuinely runs out of width. The full list stays available
// via the title tooltip.
function formatAuthor(author: string): string {
  return splitAuthors(author).join(' · ');
}

interface ActionItem {
  key: string;
  icon: React.ReactNode;
  label: string;
  onSelect: () => void;
  /** Renders a ✓ on the right — for the toggles, whose state is otherwise invisible. */
  active?: boolean;
  disabled?: boolean;
  /** Keep the menu open this long after the click, so an item can show its own result. */
  holdOpenMs?: number;
}

// Overflow menu for the reader's low-frequency actions. Copy/无图/专注 are all rare
// (无图 is a preference you set once), and each cost a permanent icon slot in a row
// that has to share its width with the byline. Folded into one ⋯ they also get real
// labels instead of hover-only tooltips.
function ActionMenu({ items, iconSize }: { items: ActionItem[]; iconSize: number }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => () => clearTimeout(closeTimer.current), []);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    // Capture phase + stopPropagation so Esc closes the menu without also reaching
    // App's document-level handler, which would exit 专注阅读 in the same keystroke.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  const select = (item: ActionItem) => {
    item.onSelect();
    clearTimeout(closeTimer.current);
    if (item.holdOpenMs) {
      closeTimer.current = setTimeout(() => setOpen(false), item.holdOpenMs);
    } else {
      setOpen(false);
    }
  };

  return (
    <div ref={wrapRef} style={{ position: 'relative', display: 'flex' }}>
      <button
        onClick={() => setOpen((v) => !v)}
        aria-label="更多操作"
        aria-haspopup="menu"
        aria-expanded={open}
        title="更多操作"
        style={{
          background: 'none',
          border: 'none',
          cursor: 'pointer',
          color: open ? 'var(--accent)' : 'var(--text-tertiary)',
          display: 'flex',
          alignItems: 'center',
          padding: iconSize > 15 ? 6 : 4,
          borderRadius: 'var(--radius-sm)',
          transition: 'color 0.15s',
        }}
        className="hover-accent"
      >
        <MoreHorizontal size={iconSize} strokeWidth={1.5} />
      </button>
      {open && (
        <div
          role="menu"
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            right: 0,
            minWidth: 156,
            padding: 6,
            background: 'var(--bg-reader)',
            border: '1px solid var(--border-light)',
            borderRadius: 'var(--radius-lg)',
            boxShadow: '0 12px 32px rgba(0,0,0,0.14), 0 2px 8px rgba(0,0,0,0.06)',
            zIndex: 30,
            animation: 'fadeIn 0.12s ease',
          }}
        >
          {items.map((item) => (
            <button
              key={item.key}
              role="menuitem"
              disabled={item.disabled}
              onClick={() => select(item)}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '8px 10px',
                fontSize: 'var(--text-md)',
                textAlign: 'left',
                whiteSpace: 'nowrap',
                background: 'none',
                border: 'none',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-tertiary)',
                opacity: item.disabled ? 0.4 : 1,
                cursor: item.disabled ? 'default' : 'pointer',
                transition: 'background 0.12s',
              }}
              className={item.disabled ? undefined : 'hover-bg'}
            >
              {item.icon}
              {item.label}
              {item.active && (
                <Check
                  size={12}
                  strokeWidth={2}
                  style={{ marginLeft: 'auto', color: 'var(--accent)' }}
                />
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

interface ArticleReaderProps {
  isMobile?: boolean;
  onBack?: () => void;
  article: Article | null;
  onToggleStar: (article: Article) => void;
  onPlay: (article: Article, startAt?: number) => void;
  currentEpisode: Article | null;
  isPlaying: boolean;
  isBuffering: boolean;
  scrollRef?: React.RefObject<HTMLDivElement>;
  readingMode?: boolean;
  onToggleReadingMode?: () => void;
  /** An LLM endpoint is configured — shows the AI 摘要 / 翻译正文 actions. */
  aiReady?: boolean;
}

export default function ArticleReader({
  isMobile,
  onBack,
  article,
  onToggleStar,
  onPlay,
  currentEpisode,
  isPlaying,
  isBuffering,
  scrollRef,
  readingMode,
  onToggleReadingMode,
  aiReady,
}: ArticleReaderProps) {
  const [fullContent, setFullContent] = useState<FullContent>(null);
  // null = loading, string = done (may be empty)
  // Initialise with article.content so starred articles avoid a spinner flash on mount
  const [rssContent, setRssContent] = useState<string | null>(() => article?.content || null);
  // 无图模式 — strips images/media from the article body for distraction-free reading.
  // Display-only and self-contained (unlike readingMode, which changes the App layout).
  const [textOnly, setTextOnly] = useState(() => localStorage.getItem('text-only') === '1');
  // Transient feedback for the copy button; reset by a timer we own so switching
  // articles mid-flash can't leave a stale "已复制".
  const [copyState, setCopyState] = useState<'idle' | 'done' | 'fail'>('idle');
  const copyTimer = useRef<ReturnType<typeof setTimeout>>();
  const contentRef = useRef<HTMLDivElement>(null);
  const [summary, setSummary] = useState<AIState>(null);
  const [translation, setTranslation] = useState<AIState>(null);
  const [showTranslation, setShowTranslation] = useState(false);
  // One in-flight AI request at a time; switching articles aborts it.
  const aiAbort = useRef<AbortController | null>(null);

  useEffect(() => {
    localStorage.setItem('text-only', textOnly ? '1' : '0');
  }, [textOnly]);

  useEffect(() => {
    setCopyState('idle');
    clearTimeout(copyTimer.current);
    aiAbort.current?.abort();
    aiAbort.current = null;
    setSummary(null);
    setTranslation(null);
    setShowTranslation(false);
  }, [article?.id]);

  // Loading 全文 (or restoring the RSS body) changes what a translation is *of*, so
  // the old one is dropped rather than shown against a different original. The
  // server keeps it, so asking again is a replay, not a re-run. The summary stays:
  // a summary of the article is still a summary of the article.
  useEffect(() => {
    setTranslation(null);
    setShowTranslation(false);
  }, [fullContent]);

  useEffect(() => () => aiAbort.current?.abort(), []);

  // The plain text the AI actions send — whatever the reader is showing, flattened
  // the same way 复制全文 does. Memoized: htmlToPlainText parses the whole body.
  const aiSource = useMemo(() => {
    const extracted =
      fullContent && fullContent !== 'loading' && 'html' in fullContent ? fullContent.html : '';
    const raw = extracted || rssContent || article?.summary || '';
    return /<[a-z][\s\S]*>/i.test(raw) ? htmlToPlainText(raw) : decodeEntities(raw);
  }, [fullContent, rssContent, article?.summary]);
  const bodyIsHan = useMemo(() => isMostlyHan(aiSource), [aiSource]);

  const runAI = async (kind: AIKind) => {
    if (!article) return;
    const setter = kind === 'summary' ? setSummary : setTranslation;
    if (!aiSource.trim()) {
      setter({ status: 'error', text: '', error: '没有可处理的正文' });
      return;
    }
    aiAbort.current?.abort();
    const ac = new AbortController();
    aiAbort.current = ac;
    setter({ status: 'loading', text: '' });
    if (kind === 'translation') setShowTranslation(true);
    try {
      const res = await requestArticleAI(
        article.id,
        kind,
        aiSource,
        (piece) => {
          if (ac.signal.aborted) return;
          setter((s) => ({ status: 'loading', text: s?.text ? `${s.text}\n\n${piece}` : piece }));
        },
        ac.signal,
      );
      if (ac.signal.aborted) return;
      setter((s) => ({ status: 'done', text: s?.text ?? '', model: res.model }));
    } catch (err) {
      if (ac.signal.aborted) return;
      setter((s) => ({ status: 'error', text: s?.text ?? '', error: (err as Error).message }));
    }
  };

  useEffect(() => () => clearTimeout(copyTimer.current), []);

  useEffect(() => {
    setFullContent(null);
    if (!article) {
      setRssContent(null);
      return;
    }
    if (article.content) {
      // starred articles already carry content from article_states
      setRssContent(article.content);
    } else {
      setRssContent(null);
      fetch(`/api/articles/${article.id}/content?feedId=${article.feedId}`)
        .then((r) => r.json())
        .then((d) => setRssContent(d.content || ''))
        .catch(() => setRssContent(''));
    }
  }, [article?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Post-process rendered article images: lazy-load + decode off the main
  // thread, and reserve vertical space ahead of load to avoid text reflow.
  // When the source markup carries width/height, we pin the intrinsic
  // aspect-ratio so the browser lays out the (still responsive) box before
  // the bytes arrive — no jump when the image finally paints.
  useEffect(() => {
    const root = contentRef.current;
    if (!root) return;
    root.querySelectorAll('img').forEach((img) => {
      img.loading = 'lazy';
      img.decoding = 'async';
      const w = Number(img.getAttribute('width'));
      const h = Number(img.getAttribute('height'));
      if (w > 0 && h > 0) img.style.aspectRatio = `${w} / ${h}`;
    });
    // Feed-supplied links navigate in-place by default. In an iOS standalone
    // PWA that leaves the app's own webview and returns via back-navigation,
    // which triggers a WebKit layout bug (blank strip at the bottom). Forcing
    // a new tab/external browser sidesteps that navigation entirely.
    root.querySelectorAll('a[href]').forEach((a) => {
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
    });
    // Chapter timestamps in show notes become seek buttons. Done on the DOM
    // rather than on the HTML string so a `12:34` inside an href can't match.
    // React resets innerHTML whenever the body changes, which drops these buttons
    // and re-runs this effect, so the pass never sees its own output.
    if (article?.audioUrl) linkifyTimestamps(root);
  }, [article?.id, article?.audioUrl, rssContent, fullContent, textOnly]);

  // One handler for both body branches: the HTML walker and the React fallback
  // both emit `<button data-seek>`, so the click reads the offset off the element.
  const handleBodyClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!article) return;
    const target = e.target as Element;
    const btn = target.closest<HTMLElement>('button[data-seek]');
    if (btn) {
      const seconds = Number(btn.dataset.seek);
      if (Number.isFinite(seconds)) onPlay(article, seconds);
      return;
    }

    const img = target.closest<HTMLImageElement>('img');
    if (!img) return;
    const bridge = getNativeBridge();
    if (typeof bridge?.openImageViewer !== 'function') return;
    // Skip tiny inline icons/tracking pixels that are not meaningful to zoom.
    if (
      img.naturalWidth > 0 &&
      img.naturalHeight > 0 &&
      img.naturalWidth <= 32 &&
      img.naturalHeight <= 32
    ) {
      return;
    }
    const anchor = img.closest<HTMLAnchorElement>('a[href]');
    const rawSrc = img.currentSrc || img.src;
    if (!rawSrc) return;
    if (anchor) {
      const href = anchor.href;
      const isImageHref =
        href === rawSrc || /\.(?:png|jpe?g|webp|gif|avif)(?:[?#].*)?$/i.test(href);
      if (!isImageHref) return;
      e.preventDefault();
      bridge.openImageViewer(href, img.alt || '');
      return;
    }
    bridge.openImageViewer(rawSrc, img.alt || '');
  };

  const handleFetchFull = async () => {
    if (!article?.link) return;
    setFullContent('loading');
    try {
      const r = await fetch(`/api/fetch-content?url=${encodeURIComponent(article.link)}`);
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'failed');
      setFullContent({ html: data.content });
    } catch (err) {
      setFullContent({ error: (err as Error).message });
    }
  };

  // Copies whatever the reader is currently showing — the extracted 全文 when it has
  // been loaded, otherwise the RSS body — as plain text, with the title and source URL
  // so a pasted article keeps its provenance.
  const handleCopy = async () => {
    if (!article) return;
    const extracted =
      fullContent && fullContent !== 'loading' && 'html' in fullContent ? fullContent.html : '';
    const body = htmlToPlainText(extracted || rssContent || article.summary || '');
    const text = [decodeEntities(article.title), body, article.link && `原文：${article.link}`]
      .filter(Boolean)
      .join('\n\n');
    clearTimeout(copyTimer.current);
    setCopyState((await copyText(text)) ? 'done' : 'fail');
    copyTimer.current = setTimeout(() => setCopyState('idle'), 1800);
  };

  // Subscribed rather than read straight off the map: the positions arrive from
  // SQLite one fetch after the first paint, so a reader already open would keep
  // offering 播放 on an episode it could resume.
  const canResume = useSyncExternalStore(subscribeProgress, () =>
    article ? hasProgress(article.id) : false,
  );

  if (!article) {
    if (isMobile) return null;
    return (
      <div
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--bg-reader)',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        <svg width="48" height="48" viewBox="0 0 48 48" fill="none" opacity="0.15">
          <rect x="8" y="10" width="32" height="28" rx="3" stroke="#141210" strokeWidth="2" />
          <path
            d="M14 18h20M14 24h20M14 30h12"
            stroke="#141210"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
        <p style={{ fontSize: 'var(--text-md)', color: 'var(--text-tertiary)' }}>
          选择一篇文章开始阅读
        </p>
      </div>
    );
  }

  const fullHtml =
    fullContent && fullContent !== 'loading' && 'html' in fullContent ? fullContent.html : null;
  const fullError =
    fullContent && fullContent !== 'loading' && 'error' in fullContent ? fullContent.error : null;

  const isLoadingContent = rssContent === null;
  const rawContent = fullHtml || rssContent || article.summary || '';
  const hasHtml = /<[a-z][\s\S]*>/i.test(rawContent);

  const menuIcon = 14;
  const menuItems: ActionItem[] = [
    {
      key: 'copy',
      icon:
        copyState === 'done' ? (
          <Check size={menuIcon} strokeWidth={1.5} style={{ color: 'var(--accent)' }} />
        ) : (
          <Copy size={menuIcon} strokeWidth={1.5} />
        ),
      label: copyState === 'done' ? '已复制' : copyState === 'fail' ? '复制失败' : '复制全文',
      onSelect: handleCopy,
      disabled: isLoadingContent,
      // Stay open long enough for the label to report the result — closing on click
      // would take the only feedback the action has with it.
      holdOpenMs: 1000,
    },
    {
      key: 'text-only',
      icon: textOnly ? (
        <ImageOff size={menuIcon} strokeWidth={1.5} />
      ) : (
        <Image size={menuIcon} strokeWidth={1.5} />
      ),
      label: '无图模式',
      active: textOnly,
      onSelect: () => setTextOnly((v) => !v),
    },
  ];
  if (aiReady) {
    menuItems.push({
      key: 'summary',
      icon: <Sparkles size={menuIcon} strokeWidth={1.5} />,
      label: 'AI 摘要',
      active: !!summary,
      disabled: isLoadingContent,
      // A second click dismisses; the server keeps the text, so a third is instant.
      onSelect: () => (summary ? setSummary(null) : void runAI('summary')),
    });
    if (!bodyIsHan) {
      menuItems.push({
        key: 'translation',
        icon: <Languages size={menuIcon} strokeWidth={1.5} />,
        label: '翻译正文',
        active: showTranslation,
        disabled: isLoadingContent,
        onSelect: () => {
          if (translation && translation.status !== 'error') setShowTranslation((v) => !v);
          else void runAI('translation');
        },
      });
    }
  }
  if (onToggleReadingMode) {
    menuItems.push({
      key: 'reading-mode',
      icon: readingMode ? (
        <Minimize2 size={menuIcon} strokeWidth={1.5} />
      ) : (
        <Maximize2 size={menuIcon} strokeWidth={1.5} />
      ),
      label: '专注阅读',
      active: readingMode,
      onSelect: onToggleReadingMode,
    });
  }

  return (
    <div
      ref={scrollRef}
      key={article.id}
      tabIndex={-1}
      className="reader-selectable"
      style={{
        flex: 1,
        background: 'var(--bg-reader)',
        overflowY: 'auto',
        outline: 'none',
        overflowX: 'hidden',
        WebkitOverflowScrolling: 'touch',
        animation: 'fadeIn 0.2s ease',
        display: 'flex',
        flexDirection: 'column',
        height: isMobile ? '100%' : undefined,
      }}
    >
      {/* Mobile back header */}
      {isMobile && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            padding: '0 12px',
            height: 52,
            flexShrink: 0,
            borderBottom: '1px solid var(--border-light)',
            background: 'var(--bg-reader)',
            position: 'sticky',
            top: 0,
            zIndex: 10,
          }}
        >
          <button
            onClick={onBack}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 2,
              color: 'var(--accent)',
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              padding: '6px 8px 6px 0',
              fontSize: 'var(--text-xl)',
              flexShrink: 0,
            }}
          >
            <ChevronLeft size={20} strokeWidth={2} />
            文章列表
          </button>
          <div style={{ flex: 1 }} />
          <button
            onClick={() => onToggleStar(article)}
            aria-label={article.isStarred ? '取消收藏' : '收藏'}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: article.isStarred ? '#F5C518' : 'var(--text-tertiary)',
              display: 'flex',
              alignItems: 'center',
              padding: 6,
              borderRadius: 'var(--radius-sm)',
            }}
          >
            <Star size={18} fill={article.isStarred ? '#F5C518' : 'none'} strokeWidth={1.5} />
          </button>
          <ActionMenu items={menuItems} iconSize={18} />
          {article.link && (
            <a
              href={article.link}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="原文"
              title="原文"
              style={{
                display: 'flex',
                alignItems: 'center',
                color: 'var(--accent)',
                textDecoration: 'none',
                padding: 6,
              }}
            >
              <ExternalLink size={18} strokeWidth={1.5} />
            </a>
          )}
        </div>
      )}

      <div
        style={{
          maxWidth: readingMode ? 820 : 680,
          width: '100%',
          margin: '0 auto',
          // Horizontal padding scales with the pane: a fixed 48px eats a third of a
          // narrow (un-maximized) reader column, so it only reaches 48 once the pane
          // is wide enough to spare it.
          padding: isMobile ? '24px 20px 72px' : '48px clamp(28px, 5%, 56px) 80px',
        }}
      >
        {/* Feed name */}
        {article.feedName && (
          <div
            style={{
              fontSize: 'var(--text-xs)',
              fontWeight: 'var(--weight-semibold)',
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: 'var(--accent)',
              marginBottom: 12,
            }}
          >
            {article.feedName}
          </div>
        )}

        {/* Title — translation first when there is one, original underneath. The
            reader is where a bad machine translation is most worth catching, so the
            original is always present, never replaced. */}
        <h1
          style={{
            fontFamily: 'var(--font-serif)',
            fontSize: isMobile ? 'var(--text-display)' : 'clamp(22px, 3vw, 28px)',
            fontWeight: 'var(--weight-semibold)',
            lineHeight: 1.32,
            color: 'var(--text-primary)',
            marginBottom: article.titleZh?.trim() ? 6 : 12,
            letterSpacing: '-0.02em',
          }}
        >
          {decodeEntities(article.titleZh?.trim() || article.title)}
        </h1>
        {article.titleZh?.trim() && (
          <div
            style={{
              fontSize: isMobile ? 'var(--text-md)' : 'var(--text-prose)',
              lineHeight: 1.5,
              color: 'var(--text-secondary)',
              opacity: 0.85,
              marginBottom: 12,
            }}
          >
            {decodeEntities(article.title)}
          </div>
        )}

        {/* Meta */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: isMobile ? 10 : 16,
            // The body's own line-height (1.85) already adds ~7px of half-leading above
            // the first line, so the visual gap under the rule reads larger than this.
            marginBottom: 20,
            paddingBottom: 10,
            borderBottom: '1px solid var(--border-light)',
            // Desktop keeps byline and actions on one line: with `wrap`, flex breaks
            // lines on content size *before* shrinking, so the actions group jumped to
            // its own row even though the byline can truncate. `nowrap` lets it shrink.
            flexWrap: isMobile ? 'wrap' : 'nowrap',
          }}
        >
          {/* Byline + date — one group so actions stay aligned right */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              flexWrap: isMobile ? 'wrap' : 'nowrap',
              gap: '4px 10px',
              minWidth: 0,
              overflow: 'hidden',
              flex: '1 1 auto',
            }}
          >
            {article.author && (
              <span
                title={formatAuthor(article.author)}
                style={{
                  fontSize: 'var(--text-md)',
                  color: 'var(--text-secondary)',
                  fontWeight: 'var(--weight-medium)',
                  letterSpacing: '0.01em',
                  // minWidth: 0 overrides the automatic minimum size, without which a
                  // nowrap span refuses to shrink and would push the actions out.
                  minWidth: 0,
                  // Outweighs the dates' shrink factor, so the byline (which has a
                  // tooltip) absorbs the squeeze and the dates only give way once it
                  // is fully collapsed.
                  flexShrink: 100,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {formatAuthor(article.author)}
              </span>
            )}
            {formatMetaDate(article.pubDate) && (
              <span title={formatFullDate(article.pubDate)} style={metaDateStyle}>
                {formatMetaDate(article.pubDate)}
              </span>
            )}
            {article.updatedAt && formatUpdated(article.pubDate, article.updatedAt) && (
              <span title={`内容更新于 ${formatFullDate(article.updatedAt)}`} style={metaDateStyle}>
                更新于 {formatUpdated(article.pubDate, article.updatedAt)}
              </span>
            )}
          </div>
          {/* Desktop-only actions */}
          {!isMobile && (
            <div
              style={{
                marginLeft: 'auto',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                flexShrink: 0,
              }}
            >
              <button
                onClick={() => onToggleStar(article)}
                title={article.isStarred ? '取消收藏' : '收藏'}
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: article.isStarred ? '#F5C518' : 'var(--text-tertiary)',
                  display: 'flex',
                  alignItems: 'center',
                  padding: 4,
                  borderRadius: 'var(--radius-sm)',
                  transition: 'color 0.15s',
                }}
                className="hover-star"
              >
                <Star size={15} fill={article.isStarred ? '#F5C518' : 'none'} strokeWidth={1.5} />
              </button>
              <ActionMenu items={menuItems} iconSize={15} />
              {article.link && (
                <div
                  style={{
                    width: 1,
                    height: 16,
                    background: 'var(--border)',
                    margin: '0 2px',
                    flexShrink: 0,
                  }}
                />
              )}
              {article.link && !fullContent && (
                <button
                  onClick={handleFetchFull}
                  title="从原始网页提取全文"
                  style={{
                    ...textActionStyle,
                    background: 'none',
                    color: 'var(--text-tertiary)',
                    fontWeight: 'var(--weight-medium)',
                    padding: '4px 10px',
                    borderRadius: 'var(--radius-md)',
                  }}
                  className="hover-bg-strong"
                >
                  <AlignLeft size={11} />
                  全文
                </button>
              )}
              {fullContent === 'loading' && (
                <span
                  style={{
                    ...textActionStyle,
                    color: 'var(--text-tertiary)',
                    padding: '4px 10px',
                    cursor: 'default',
                  }}
                >
                  <span
                    style={{
                      width: 11,
                      height: 11,
                      border: '1.5px solid var(--border)',
                      borderTopColor: 'var(--accent)',
                      borderRadius: '50%',
                      display: 'inline-block',
                      animation: 'spin 0.8s linear infinite',
                    }}
                  />
                  加载中…
                </span>
              )}
              {fullHtml && (
                <button
                  onClick={() => setFullContent(null)}
                  title="恢复 RSS 原文"
                  style={{
                    ...textActionStyle,
                    background: 'none',
                    color: 'var(--accent)',
                    fontWeight: 'var(--weight-medium)',
                    padding: '4px 10px',
                    borderRadius: 'var(--radius-md)',
                  }}
                  className="hover-bg-strong"
                >
                  <Check size={11} />
                  全文
                </button>
              )}
              {article.link && (
                <a
                  href={article.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    ...textActionStyle,
                    color: 'var(--accent)',
                    padding: '4px 10px',
                    borderRadius: 'var(--radius-md)',
                  }}
                  className="hover-bg"
                >
                  {/* Icon first, matching 全文 — both text actions read icon → label. */}
                  <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
                    <path
                      d="M2 10L10 2M10 2H5M10 2v5"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  原文
                </a>
              )}
            </div>
          )}
          {/* Mobile: load full content button */}
          {isMobile && article.link && !fullContent && (
            <button
              onClick={handleFetchFull}
              style={{
                fontSize: 'var(--text-sm)',
                color: 'var(--text-tertiary)',
                background: 'none',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-sm)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                padding: '4px 8px',
              }}
            >
              <AlignLeft size={11} />
              全文
            </button>
          )}
          {isMobile && fullContent === 'loading' && (
            <span
              style={{
                fontSize: 'var(--text-sm)',
                color: 'var(--text-tertiary)',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <span
                style={{
                  width: 11,
                  height: 11,
                  border: '1.5px solid var(--border)',
                  borderTopColor: 'var(--accent)',
                  borderRadius: '50%',
                  display: 'inline-block',
                  animation: 'spin 0.8s linear infinite',
                }}
              />
              加载中…
            </span>
          )}
          {isMobile && fullHtml && (
            <button
              onClick={() => setFullContent(null)}
              title="恢复 RSS 原文"
              style={{
                fontSize: 'var(--text-sm)',
                color: 'var(--accent)',
                background: 'none',
                border: '1px solid var(--accent)',
                borderRadius: 'var(--radius-sm)',
                cursor: 'pointer',
                padding: '4px 8px',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <Check size={11} />
              全文
            </button>
          )}
        </div>

        {/* Podcast play button */}
        {article.audioUrl && (
          <div
            style={{
              marginBottom: 28,
              padding: '14px 16px',
              background: 'var(--bg-surface-subtle)',
              borderRadius: 'var(--radius-lg)',
              border: '1px solid var(--border-light)',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <Mic
              size={14}
              strokeWidth={2}
              style={{ color: 'var(--accent-light)', flexShrink: 0 }}
            />
            <span
              style={{
                fontSize: 'var(--text-sm)',
                color: 'var(--text-tertiary)',
                fontWeight: 'var(--weight-medium)',
              }}
            >
              播客{article.audioDuration ? ` · ${article.audioDuration}` : ''}
            </span>
            <button
              onClick={() => onPlay(article)}
              style={{
                marginLeft: 'auto',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                fontSize: 'var(--text-sm)',
                fontWeight: 'var(--weight-medium)',
                color: 'var(--accent)',
                padding: '6px 12px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--accent)',
                background: 'none',
                cursor: 'pointer',
                transition: 'background 0.12s',
                flexShrink: 0,
              }}
              className="hover-bg"
            >
              {currentEpisode?.id === article.id && isBuffering ? (
                <>
                  <Loader2
                    size={11}
                    strokeWidth={2}
                    style={{ animation: 'spin 0.8s linear infinite' }}
                  />{' '}
                  加载中
                </>
              ) : currentEpisode?.id === article.id && isPlaying ? (
                <>
                  <Pause size={11} strokeWidth={2} /> 暂停
                </>
              ) : currentEpisode?.id === article.id || canResume ? (
                <>
                  <Play size={11} strokeWidth={2} /> 继续
                </>
              ) : (
                <>
                  <Play size={11} strokeWidth={2} /> 播放
                </>
              )}
            </button>
          </div>
        )}

        {summary && (
          <AISummaryBlock
            state={summary}
            onClose={() => setSummary(null)}
            onRetry={() => void runAI('summary')}
          />
        )}

        {/* Content */}
        {showTranslation && translation ? (
          <TranslationView
            state={translation}
            onShowOriginal={() => setShowTranslation(false)}
            onRetry={() => void runAI('translation')}
          />
        ) : fullError ? (
          <div
            style={{ fontSize: 'var(--text-md)', color: 'var(--text-tertiary)', padding: '20px 0' }}
          >
            加载失败：{fullError}。
            <button
              onClick={() => setFullContent(null)}
              style={{
                marginLeft: 8,
                color: 'var(--accent)',
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                fontSize: 'var(--text-md)',
              }}
            >
              重置
            </button>
          </div>
        ) : isLoadingContent ? (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '20px 0',
              color: 'var(--text-tertiary)',
              fontSize: 'var(--text-md)',
            }}
          >
            <span
              style={{
                width: 12,
                height: 12,
                border: '1.5px solid var(--border)',
                borderTopColor: 'var(--accent)',
                borderRadius: '50%',
                display: 'inline-block',
                animation: 'spin 0.8s linear infinite',
              }}
            />
            加载中…
          </div>
        ) : hasHtml ? (
          <div
            ref={contentRef}
            className="rss-article"
            style={articleContentStyle}
            onClick={handleBodyClick}
            dangerouslySetInnerHTML={{
              __html: textOnly ? stripMedia(sanitizeHtml(rawContent)) : sanitizeHtml(rawContent),
            }}
          />
        ) : (
          // Timestamps here are React elements, not the walker: React owns these
          // text nodes and would keep updating a node the walker had detached.
          <div className="rss-article" style={articleContentStyle} onClick={handleBodyClick}>
            {decodeEntities(rawContent)
              .split('\n')
              .filter(Boolean)
              .map((p, i) => (
                <p key={i}>{article.audioUrl ? renderTimestamps(p) : p}</p>
              ))}
          </div>
        )}
      </div>
    </div>
  );
}

// Text under these never gets a seek button: a button can't nest in a link, and a
// clock inside code is data, not a chapter.
const NO_SEEK_ANCESTOR = 'a, button, pre, code, script, style';

function seekButton(doc: Document, text: string, seconds: number): HTMLButtonElement {
  const btn = doc.createElement('button');
  btn.type = 'button';
  btn.dataset.seek = String(seconds);
  btn.title = '跳转到此处播放';
  btn.textContent = text;
  return btn;
}

/**
 * A link whose whole text is one clock — `(<a href="youtube…&t=155s">02:35</a>) Intro`,
 * the shape Substack and most hosts emit for chapters — is a chapter link pointing
 * at another player. Ours is the one playing, so the link becomes the seek button
 * outright; a clock among other words (`<a>12:34 in the video</a>`) stays a link.
 * Brackets hugging the link from the sibling text nodes are pulled into the chip.
 */
function unwrapChapterLinks(root: HTMLElement): void {
  const doc = root.ownerDocument;
  for (const a of Array.from(root.querySelectorAll('a'))) {
    if (a.parentElement?.closest(NO_SEEK_ANCESTOR)) continue;
    const seconds = parseTimestamp(a.textContent ?? '');
    if (seconds === null) continue;
    let label = (a.textContent ?? '').trim();
    const prev = a.previousSibling;
    const next = a.nextSibling;
    if (prev instanceof Text && next instanceof Text) {
      const open = prev.data.at(-1);
      const close = next.data[0];
      if ((open === '(' && close === ')') || (open === '[' && close === ']')) {
        prev.data = prev.data.slice(0, -1);
        next.data = next.data.slice(1);
        label = open + label + close;
      }
    }
    a.replaceWith(seekButton(doc, label, seconds));
  }
}

/** Replaces timestamp runs in `root`'s text nodes with seek buttons, in place. */
export function linkifyTimestamps(root: HTMLElement): void {
  const doc = root.ownerDocument;
  unwrapChapterLinks(root);
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  // Collect first: splicing while walking would revisit the inserted text nodes.
  const targets: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n as Text;
    if (!text.parentElement?.closest(NO_SEEK_ANCESTOR)) targets.push(text);
  }
  for (const node of targets) {
    const segments = splitTimestamps(node.data);
    if (!segments.some((s) => s.seconds !== undefined)) continue;
    const frag = doc.createDocumentFragment();
    for (const seg of segments) {
      frag.appendChild(
        seg.seconds === undefined
          ? doc.createTextNode(seg.text)
          : seekButton(doc, seg.text, seg.seconds),
      );
    }
    node.replaceWith(frag);
  }
}

/** The React-side twin of linkifyTimestamps, for the plain-text body. */
function renderTimestamps(text: string): React.ReactNode {
  const segments = splitTimestamps(text);
  if (!segments.some((s) => s.seconds !== undefined)) return text;
  return segments.map((seg, i) =>
    seg.seconds === undefined ? (
      seg.text
    ) : (
      <button key={i} type="button" data-seek={seg.seconds} title="跳转到此处播放">
        {seg.text}
      </button>
    ),
  );
}

// Tags removed in 无图模式 — images and other non-text "content-irrelevant" elements.
const MEDIA_SELECTOR =
  'img, picture, source, figure, figcaption, video, audio, iframe, embed, object, svg';

// Strip media via the browser-native DOM parser (robust against nested/malformed markup,
// no dependency). Falls back to the input where DOMParser is unavailable (non-browser).
export function stripMedia(html: string): string {
  if (typeof DOMParser === 'undefined') return html;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll(MEDIA_SELECTOR).forEach((el) => el.remove());
  // Feeds wrap images in their own <p>/<div>/<figure>. Removing the image leaves the
  // wrapper behind as a blank block that still claims its margins — a gap in the text
  // with nothing in it. Drop wrappers that hold nothing but whitespace once the media
  // is gone. Repeat so nested wrappers (<div><p><img></p></div>) collapse fully.
  for (let pass = 0; pass < 3; pass++) {
    const empties = doc.body.querySelectorAll<HTMLElement>('p, div, blockquote, li');
    let removed = 0;
    empties.forEach((el) => {
      if (!el.textContent?.trim() && !el.querySelector(MEDIA_SELECTOR + ', br, hr, input')) {
        el.remove();
        removed++;
      }
    });
    if (!removed) break;
  }
  return doc.body.innerHTML;
}

// Block-level tags that must end up on their own line in the copied plain text.
// Everything else (spans, links, emphasis) stays inline, as it reads on screen.
const BLOCK_SELECTOR =
  'p, div, section, article, h1, h2, h3, h4, h5, h6, li, blockquote, pre, tr, figure, figcaption, table';

// Flatten article HTML to plain text for the clipboard. Uses the DOM parser rather
// than a tag-stripping regex so entities decode and nested markup can't leak through;
// falls back to a naive strip where DOMParser is unavailable (non-browser).
export function htmlToPlainText(html: string): string {
  if (!html) return '';
  if (typeof DOMParser === 'undefined') {
    return normalizeText(html.replace(/<[^>]*>/g, ''));
  }
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script, style, noscript').forEach((el) => el.remove());
  doc.querySelectorAll('br').forEach((el) => el.replaceWith('\n'));
  // A trailing newline per block is enough: normalizeText collapses the runs that
  // nested wrappers produce, so paragraphs end up separated by exactly one blank line.
  doc.querySelectorAll(BLOCK_SELECTOR).forEach((el) => el.append('\n\n'));
  // Cells would otherwise run together into one unreadable word.
  doc.querySelectorAll('td, th').forEach((el) => el.append('\t'));
  return normalizeText(doc.body.textContent || '');
}

// Trim per line, drop the blank-line runs that nested block wrappers leave behind,
// and normalize the non-breaking spaces feeds are full of.
function normalizeText(text: string): string {
  return text
    .replace(/\u00a0/g, ' ')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/, '').replace(/^[ \t]+/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// navigator.clipboard is unavailable in insecure contexts (plain-HTTP LAN access) and
// can reject when the document isn't focused, so keep the legacy path as a fallback.
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the textarea path
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, ta.value.length); // iOS ignores select() alone
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

function sanitizeHtml(html: string): string {
  return (
    html
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/on\w+="[^"]*"/gi, '')
      .replace(/on\w+='[^']*'/gi, '')
      // Drop inline style attributes. Feed HTML (esp. WeChat/公众号-pasted articles)
      // ships every element with hardcoded typography — fixed font-size/line-height,
      // letter-spacing, font-family, text-align: justify, pixel widths — and, worse,
      // baked-in `color: rgba(0,0,0,.9)` / `background-color: #fff` that render as
      // black-on-dark in dark mode. Stripping them lets the reader's own .rss-article
      // stylesheet fully govern, so every article reads consistently and theme-correctly.
      // (Emphasis via <b>/<strong>/<i>/<em>/<h2>… tags survives and gets themed.)
      .replace(/\sstyle\s*=\s*"[^"]*"/gi, '')
      .replace(/\sstyle\s*=\s*'[^']*'/gi, '')
      // Spacer paragraphs — <p><br></p>, <p>&nbsp;</p> — are how many feeds fake a blank
      // line. Against our own paragraph rhythm they render as an unexplained hole in the
      // column, so drop them and let .rss-article's margins do the spacing.
      .replace(/<p[^>]*>(?:\s|&nbsp;|&#160;|<br\s*\/?>)*<\/p>/gi, '')
  );
}

function AISpinner({ label }: { label: string }) {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        fontSize: 'var(--text-md)',
        color: 'var(--text-tertiary)',
      }}
    >
      <span
        style={{
          width: 11,
          height: 11,
          border: '1.5px solid var(--border)',
          borderTopColor: 'var(--accent)',
          borderRadius: '50%',
          display: 'inline-block',
          animation: 'spin 0.8s linear infinite',
        }}
      />
      {label}
    </span>
  );
}

const aiSmallButton: React.CSSProperties = {
  fontSize: 'var(--text-sm)',
  color: 'var(--accent)',
  background: 'none',
  border: 'none',
  cursor: 'pointer',
  padding: 0,
};

// The 摘要 sits above the body in its own box: it is *about* the article, not part
// of it, and the box is what keeps a reader from mistaking a model's précis for
// the author's opening paragraph. Lines the model wrote as「- 」bullets render as a
// list; everything else as paragraphs.
function AISummaryBlock({
  state,
  onClose,
  onRetry,
}: {
  state: NonNullable<AIState>;
  onClose: () => void;
  onRetry: () => void;
}) {
  const lines = state.text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  return (
    <section
      aria-label="AI 摘要"
      style={{
        marginBottom: 28,
        padding: '16px 20px',
        background: 'var(--bg-surface-subtle)',
        borderRadius: 'var(--radius-lg)',
        border: '1px solid var(--border-light)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
        <Sparkles
          size={14}
          strokeWidth={2}
          style={{ color: 'var(--accent-light)', flexShrink: 0 }}
        />
        <span
          style={{
            fontSize: 'var(--text-md)',
            color: 'var(--text-tertiary)',
            fontWeight: 'var(--weight-semibold)',
          }}
        >
          AI 摘要{state.model ? ` · ${state.model}` : ''}
        </span>
        <button
          onClick={onClose}
          aria-label="关闭摘要"
          style={{
            marginLeft: 'auto',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            color: 'var(--text-tertiary)',
            display: 'flex',
            padding: 4,
            borderRadius: 'var(--radius-sm)',
          }}
          className="hover-bg"
        >
          <X size={14} strokeWidth={1.5} />
        </button>
      </div>
      {state.status === 'loading' && !state.text ? (
        <AISpinner label="生成中…" />
      ) : (
        <div style={{ fontSize: 'var(--text-lg)', lineHeight: 1.75, color: 'var(--text-primary)' }}>
          {lines.map((line, i) =>
            /^[-•·]\s*/.test(line) ? (
              <div key={i} style={{ display: 'flex', gap: 10, margin: '6px 0' }}>
                <span style={{ color: 'var(--text-tertiary)', flexShrink: 0 }}>•</span>
                <span>{line.replace(/^[-•·]\s*/, '')}</span>
              </div>
            ) : (
              <p key={i} style={{ margin: '0 0 8px' }}>
                {line}
              </p>
            ),
          )}
        </div>
      )}
      {state.status === 'error' && (
        <div style={{ fontSize: 'var(--text-md)', color: 'var(--text-tertiary)', marginTop: 6 }}>
          {state.error}
          <button onClick={onRetry} style={{ ...aiSmallButton, marginLeft: 8 }}>
            重试
          </button>
        </div>
      )}
    </section>
  );
}

// The translation *replaces* the body rather than interleaving with it — a
// paragraph-by-paragraph bilingual view doubles the scroll and reads as neither
// language. The original is one click away and the menu item stays checked while
// the translation is up.
function TranslationView({
  state,
  onShowOriginal,
  onRetry,
}: {
  state: NonNullable<AIState>;
  onShowOriginal: () => void;
  onRetry: () => void;
}) {
  const paragraphs = aiParagraphs(state.text);
  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          fontSize: 'var(--text-sm)',
          color: 'var(--text-tertiary)',
          marginBottom: 16,
        }}
      >
        <Languages
          size={13}
          strokeWidth={2}
          style={{ color: 'var(--accent-light)', flexShrink: 0 }}
        />
        <span style={{ fontWeight: 'var(--weight-medium)' }}>
          译文{state.model ? ` · ${state.model}` : ''}
        </span>
        <button onClick={onShowOriginal} style={{ ...aiSmallButton, marginLeft: 'auto' }}>
          查看原文
        </button>
      </div>
      <div className="rss-article" style={articleContentStyle} lang="zh-CN">
        {paragraphs.map((p, i) => (
          <p key={i}>{p}</p>
        ))}
      </div>
      {state.status === 'loading' && (
        <div style={{ padding: '8px 0 20px' }}>
          <AISpinner label={paragraphs.length ? '翻译中…' : '翻译中，长文需要几分钟…'} />
        </div>
      )}
      {state.status === 'error' && (
        <div
          style={{
            fontSize: 'var(--text-md)',
            color: 'var(--text-tertiary)',
            padding: '8px 0 20px',
          }}
        >
          {state.error}
          <button onClick={onRetry} style={{ ...aiSmallButton, marginLeft: 8 }}>
            重试
          </button>
        </div>
      )}
    </div>
  );
}

// 全文 / 原文 share one borderless text-action look: a bordered chip next to four bare
// 15px icon buttons read as a third button language crammed into the same row. Only the
// color/opacity differ per state — the geometry is identical.
const textActionStyle: React.CSSProperties = {
  fontSize: 'var(--text-sm)',
  background: 'none',
  border: 'none',
  padding: 0,
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  textDecoration: 'none',
  whiteSpace: 'nowrap',
  transition: 'color 0.15s, background 0.15s, opacity 0.15s',
};

// Dates shrink last (flexShrink 1 against the byline's 100) and ellipsize rather than
// being chopped mid-glyph by the group's overflow: hidden.
const metaDateStyle: React.CSSProperties = {
  fontSize: 'var(--text-sm)',
  color: 'var(--text-tertiary)',
  whiteSpace: 'nowrap',
  minWidth: 0,
  flexShrink: 1,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
};

const articleContentStyle: React.CSSProperties = {
  fontFamily: 'var(--font-serif)',
  fontSize: 'var(--text-prose)',
  lineHeight: 1.85,
  color: 'var(--text-primary)',
};

if (typeof document !== 'undefined') {
  const id = 'rss-article-styles';
  if (!document.getElementById(id)) {
    const style = document.createElement('style');
    style.id = id;
    style.textContent = `
      .rss-article p { margin-bottom: 1.4em; }
      /* The meta rule above already sets the gap; a leading margin (or a heading's
         margin-top) would stack on top of it and open a blank band. */
      .rss-article > :first-child { margin-top: 0; }
      .rss-article > :last-child { margin-bottom: 0; }
      .rss-article h1, .rss-article h2, .rss-article h3 {
        font-family: var(--font-serif);
        font-weight: var(--weight-semibold);
        margin-top: 1.6em;
        margin-bottom: 0.6em;
        line-height: 1.3;
        color: var(--text-primary);
      }
      .rss-article h1 { font-size: 1.4em; }
      .rss-article h2 { font-size: 1.2em; }
      .rss-article h3 { font-size: 1.05em; }
      .rss-article a { color: var(--accent); text-decoration: underline; text-underline-offset: 3px; text-decoration-thickness: 1px; }
      .rss-article img, .rss-article video, .rss-article iframe, .rss-article embed { max-width: 100%; height: auto; }
      .rss-article img { border-radius: var(--radius-md); margin: 1.4em 0; }
      .rss-article table { max-width: 100%; overflow-x: auto; display: block; }
      .rss-article blockquote {
        border-left: 2px solid var(--accent);
        margin: 1.5em 0;
        padding: 0.25em 0 0.25em 1.25em;
        color: var(--text-secondary);
        font-style: italic;
      }
      .rss-article pre, .rss-article code {
        font-family: 'SF Mono', 'Fira Mono', monospace;
        font-size: 0.88em;
        background: var(--bg-panel);
        border-radius: var(--radius-xs);
      }
      .rss-article pre { padding: 1.1em 1.25em; border-radius: var(--radius-md); border: 1px solid var(--border-light); overflow-x: auto; margin: 1.2em 0; }
      .rss-article code { padding: 0.12em 0.35em; }
      /* Chapter timestamps in show notes. Borrows the inline-code chip so a clock
         reads as data, then colours it as an action. */
      .rss-article button[data-seek] {
        font: inherit;
        font-size: 0.88em;
        font-variant-numeric: tabular-nums;
        color: var(--accent);
        background: var(--bg-surface-subtle);
        border: 1px solid var(--border-light);
        border-radius: var(--radius-sm);
        padding: 0 0.35em;
        margin: 0;
        line-height: 1.5;
        cursor: pointer;
        transition: color 0.15s, border-color 0.15s;
      }
      .rss-article button[data-seek]:hover {
        color: var(--accent-light);
        border-color: var(--accent-light);
      }
      .rss-article ul, .rss-article ol { padding-left: 1.4em; margin: 0.8em 0; }
      .rss-article li { margin-bottom: 0.3em; }
      .rss-article figure { margin: 1.2em 0; }
      .rss-article figcaption { font-size: 0.85em; color: var(--text-tertiary); text-align: center; margin-top: 4px; }
    `;
    document.head.appendChild(style);
  }
}
