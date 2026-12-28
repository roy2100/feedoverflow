import {
  AlignLeft,
  Check,
  ChevronLeft,
  Copy,
  ExternalLink,
  Image,
  ImageOff,
  Languages,
  Loader2,
  Maximize2,
  Mic,
  Minimize2,
  MoreHorizontal,
  Pause,
  Play,
  Sparkles,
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
import { fromExternal } from 'underreact/x/context';
import { Icon } from 'underreact/x/icon';

import { aiParagraphs, isMostlyHan, requestArticleAI } from '../lib/articleAI';
import type { AIKind } from '../lib/articleAI';
import { decodeEntities } from '../lib/decodeEntities';
import { getNativeBridge } from '../lib/nativeBridge';
import { hasProgress, subscribeProgress } from '../lib/playbackProgress';
import { parseTimestamp, splitTimestamps } from '../lib/timestamps';
import type { Article } from '../types';

type FullContent = null | 'loading' | { html: string } | { error: string };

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

function formatMetaDate(dateStr: string | number): string {
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  const year = d.getFullYear() === new Date().getFullYear() ? '' : `${d.getFullYear()}年`;
  return `${year}${d.getMonth() + 1}月${d.getDate()}日 ${hhmm(d)}`;
}

function formatUpdated(pubDate: string | number, updatedAt: string | number): string {
  const pub = new Date(pubDate);
  const upd = new Date(updatedAt);
  if (isNaN(upd.getTime())) return '';
  if (!isNaN(pub.getTime()) && isSameDay(pub, upd)) return hhmm(upd);
  return formatMetaDate(updatedAt);
}

function splitAuthors(author: string): string[] {
  return author
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function formatAuthor(author: string): string {
  return splitAuthors(author).join(' · ');
}

interface ActionItem {
  key: string;
  icon: ChildValue;
  label: string;
  onSelect: () => void;
  active?: boolean;
  disabled?: boolean;
  holdOpenMs?: number;
}

function ActionMenu(
  { items, iconSize }: { items: MaybeReactive<ActionItem[]>; iconSize: number },
  ctx: Context,
) {
  const open = signal(false);
  let wrapEl: HTMLDivElement | null = null;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;

  ctx.defer(() => {
    if (closeTimer) clearTimeout(closeTimer);
  });

  ctx.watch(open, (isOpen, onCleanup) => {
    if (!isOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!wrapEl?.contains(e.target as Node)) open.set(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      open.set(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    onCleanup(() => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    });
  });

  const select = (item: ActionItem) => {
    item.onSelect();
    if (closeTimer) clearTimeout(closeTimer);
    if (item.holdOpenMs) {
      closeTimer = setTimeout(() => open.set(false), item.holdOpenMs);
    } else {
      open.set(false);
    }
  };

  return (
    <div
      ref={(el) => (wrapEl = el as HTMLDivElement | null)}
      style={{ position: 'relative', display: 'flex' }}
    >
      <button
        onClick={() => open.update((v) => !v)}
        aria-label="更多操作"
        aria-haspopup="menu"
        aria-expanded={open}
        title="更多操作"
        style={() => ({
          background: 'none',
          border: 'none',
          cursor: 'pointer',
          color: open.get() ? 'var(--accent)' : 'var(--text-tertiary)',
          display: 'flex',
          alignItems: 'center',
          padding: iconSize > 15 ? '6px' : '4px',
          borderRadius: 'var(--radius-sm)',
          transition: 'color 0.15s',
        })}
        className="hover-accent"
      >
        <Icon icon={MoreHorizontal} size={iconSize} strokeWidth={1.5} />
      </button>
      {() =>
        open.get() ? (
          <div
            role="menu"
            style={{
              position: 'absolute',
              top: 'calc(100% + 6px)',
              right: 0,
              minWidth: '156px',
              padding: '6px',
              background: 'var(--bg-reader)',
              border: '1px solid var(--border-light)',
              borderRadius: 'var(--radius-lg)',
              boxShadow: '0 12px 32px rgba(0,0,0,0.14), 0 2px 8px rgba(0,0,0,0.06)',
              zIndex: 30,
              animation: 'fadeIn 0.12s ease',
            }}
          >
            {() =>
              read(items).map((item) => (
                <button
                  role="menuitem"
                  disabled={item.disabled}
                  onClick={() => select(item)}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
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
                  className={item.disabled ? '' : 'hover-bg'}
                >
                  {item.icon}
                  {item.label}
                  {item.active && (
                    <Icon
                      icon={Check}
                      size={12}
                      strokeWidth={2}
                      class="lucide-check"
                      style={{ marginLeft: 'auto', color: 'var(--accent)' }}
                    />
                  )}
                </button>
              ))
            }
          </div>
        ) : null
      }
    </div>
  );
}

interface ArticleReaderProps {
  isMobile?: MaybeReactive<boolean>;
  onBack?: () => void;
  article: MaybeReactive<Article | null>;
  onToggleStar: (article: Article) => void;
  onPlay: (article: Article, startAt?: number) => void;
  currentEpisode: MaybeReactive<Article | null>;
  isPlaying: MaybeReactive<boolean>;
  isBuffering: MaybeReactive<boolean>;
  scrollRef?: (el: HTMLDivElement | null) => void;
  readingMode?: MaybeReactive<boolean>;
  onToggleReadingMode?: () => void;
  aiReady?: MaybeReactive<boolean>;
}

export default function ArticleReader(
  {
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
  }: ArticleReaderProps,
  ctx: Context,
) {
  const fullContent = signal<FullContent>(null);
  const initialArticle = read(article);
  const rssContent = signal<string | null>(initialArticle?.content || null);
  const textOnly = signal(localStorage.getItem('text-only') === '1');
  const copyState = signal<'idle' | 'done' | 'fail'>('idle');
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  let scrollEl: HTMLDivElement | null = null;
  let contentEl: HTMLDivElement | null = null;
  const summary = signal<AIState>(null);
  const translation = signal<AIState>(null);
  const showTranslation = signal(false);
  let aiAbort: AbortController | null = null;
  let contentReqToken = 0;

  // Branches subscribe to identity/primitive fields; object updates keep the reader mounted.
  const articleId = computed(() => read(article)?.id);
  const currentArticle = () => read(article)!;
  const starred = computed(() => Boolean(read(article)?.isStarred));
  const link = computed(() => read(article)?.link ?? '');
  const feedName = computed(() => read(article)?.feedName ?? '');
  const title = computed(() => decodeEntities(read(article)?.title ?? ''));
  const titleZh = computed(() => read(article)?.titleZh?.trim() ?? '');
  const hasTitleZh = computed(() => Boolean(titleZh.get()));
  const author = computed(() => formatAuthor(read(article)?.author ?? ''));
  const pubDate = computed(() => read(article)?.pubDate ?? '');
  const pubDateLabel = computed(() => formatMetaDate(pubDate.get()));
  const updatedAt = computed(() => read(article)?.updatedAt);
  const updatedLabel = computed(() => {
    const updated = updatedAt.get();
    return updated ? formatUpdated(pubDate.get(), updated) : '';
  });
  const hasAudio = computed(() => Boolean(read(article)?.audioUrl));
  const audioDuration = computed(() => read(article)?.audioDuration ?? '');
  const hasSummary = computed(() => summary.get() !== null);
  const translationVisible = computed(() => showTranslation.get() && translation.get() !== null);

  ctx.watch(textOnly, (v) => {
    localStorage.setItem('text-only', v ? '1' : '0');
  });

  ctx.defer(() => {
    if (copyTimer) clearTimeout(copyTimer);
    aiAbort?.abort();
  });

  // Reset per-article state and fetch RSS body when article.id changes.
  ctx.watch(
    articleId,
    () => {
      copyState.set('idle');
      if (copyTimer) clearTimeout(copyTimer);
      aiAbort?.abort();
      aiAbort = null;
      summary.set(null);
      translation.set(null);
      showTranslation.set(false);
      fullContent.set(null);
      if (scrollEl) scrollEl.scrollTop = 0;

      const cur = read(article);
      const token = ++contentReqToken;
      if (!cur) {
        rssContent.set(null);
        return;
      }
      if (cur.content) {
        rssContent.set(cur.content);
      } else {
        rssContent.set(null);
        fetch(`/api/articles/${cur.id}/content?feedId=${cur.feedId}`)
          .then((r) => r.json())
          .then((d) => {
            if (!ctx.signal.aborted && token === contentReqToken) {
              rssContent.set(d.content || '');
            }
          })
          .catch(() => {
            if (!ctx.signal.aborted && token === contentReqToken) {
              rssContent.set('');
            }
          });
      }
    },
    { immediate: true },
  );

  ctx.watch(fullContent, () => {
    translation.set(null);
    showTranslation.set(false);
  });

  const fullHtml = computed(() => {
    const fc = fullContent.get();
    return fc && fc !== 'loading' && 'html' in fc ? fc.html : null;
  });
  const fullError = computed(() => {
    const fc = fullContent.get();
    return fc && fc !== 'loading' && 'error' in fc ? fc.error : null;
  });

  const rawContent = computed(() => {
    const cur = read(article);
    return fullHtml.get() || rssContent.get() || cur?.summary || '';
  });

  const aiSource = computed(() => {
    const raw = rawContent.get();
    return /<[a-z][\s\S]*>/i.test(raw) ? htmlToPlainText(raw) : decodeEntities(raw);
  });

  const bodyIsHan = computed(() => isMostlyHan(aiSource.get()));

  const runAI = async (kind: AIKind) => {
    const cur = read(article);
    if (!cur) return;
    const target = kind === 'summary' ? summary : translation;
    const src = aiSource.peek();
    if (!src.trim()) {
      target.set({ status: 'error', text: '', error: '没有可处理的正文' });
      return;
    }
    aiAbort?.abort();
    const ac = new AbortController();
    aiAbort = ac;
    target.set({ status: 'loading', text: '' });
    if (kind === 'translation') showTranslation.set(true);
    try {
      const res = await requestArticleAI(
        cur.id,
        kind,
        src,
        (piece) => {
          if (ac.signal.aborted) return;
          target.update((s) => ({
            status: 'loading',
            text: s?.text ? `${s.text}\n\n${piece}` : piece,
          }));
        },
        ac.signal,
      );
      if (ac.signal.aborted) return;
      target.update((s) => ({ status: 'done', text: s?.text ?? '', model: res.model }));
    } catch (err) {
      if (ac.signal.aborted) return;
      target.update((s) => ({
        status: 'error',
        text: s?.text ?? '',
        error: (err as Error).message,
      }));
    }
  };

  const applyHtmlBody = (el: HTMLDivElement, html: string, hasAudio: boolean) => {
    el.innerHTML = html;
    el.querySelectorAll('img').forEach((img) => {
      img.loading = 'lazy';
      img.decoding = 'async';
      const w = Number(img.getAttribute('width'));
      const h = Number(img.getAttribute('height'));
      if (w > 0 && h > 0) img.style.aspectRatio = `${w} / ${h}`;
    });
    el.querySelectorAll('a[href]').forEach((a) => {
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
    });
    if (hasAudio) linkifyTimestamps(el);
  };

  const handleBodyClick = (e: MouseEvent) => {
    const cur = read(article);
    if (!cur) return;
    const target = e.target as Element;
    const btn = target.closest<HTMLElement>('button[data-seek]');
    if (btn) {
      const seconds = Number(btn.dataset.seek);
      if (Number.isFinite(seconds)) onPlay(cur, seconds);
      return;
    }

    const img = target.closest<HTMLImageElement>('img');
    if (!img) return;
    const bridge = getNativeBridge();
    if (typeof bridge?.openImageViewer !== 'function') return;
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
    const cur = read(article);
    if (!cur?.link) return;
    fullContent.set('loading');
    try {
      const r = await fetch(`/api/fetch-content?url=${encodeURIComponent(cur.link)}`);
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'failed');
      fullContent.set({ html: data.content });
    } catch (err) {
      fullContent.set({ error: (err as Error).message });
    }
  };

  const handleCopy = async () => {
    const cur = read(article);
    if (!cur) return;
    const body = htmlToPlainText(rawContent.peek());
    const text = [decodeEntities(cur.title), body, cur.link && `原文：${cur.link}`]
      .filter(Boolean)
      .join('\n\n');
    if (copyTimer) clearTimeout(copyTimer);
    copyState.set((await copyText(text)) ? 'done' : 'fail');
    copyTimer = setTimeout(() => copyState.set('idle'), 1800);
  };

  let progressVersion = 0;
  const progressTick = fromExternal(ctx, subscribeProgress, () => ++progressVersion);
  const canResume = computed(() => {
    progressTick.get();
    const cur = read(article);
    return cur ? hasProgress(cur.id) : false;
  });

  const menuIcon = 14;
  const menuItems = computed<ActionItem[]>(() => {
    const isLoadingContent = rssContent.get() === null;
    const cs = copyState.get();
    const tOnly = textOnly.get();
    const sum = summary.get();
    const showTr = showTranslation.get();
    const rMode = Boolean(read(readingMode));

    const items: ActionItem[] = [
      {
        key: 'copy',
        icon:
          cs === 'done' ? (
            <Icon
              icon={Check}
              size={menuIcon}
              strokeWidth={1.5}
              style={{ color: 'var(--accent)' }}
            />
          ) : (
            <Icon icon={Copy} size={menuIcon} strokeWidth={1.5} />
          ),
        label: cs === 'done' ? '已复制' : cs === 'fail' ? '复制失败' : '复制全文',
        onSelect: () => void handleCopy(),
        disabled: isLoadingContent,
        holdOpenMs: 1000,
      },
      {
        key: 'text-only',
        icon: tOnly ? (
          <Icon icon={ImageOff} size={menuIcon} strokeWidth={1.5} />
        ) : (
          <Icon icon={Image} size={menuIcon} strokeWidth={1.5} />
        ),
        label: '无图模式',
        active: tOnly,
        onSelect: () => textOnly.update((v) => !v),
      },
    ];
    if (read(aiReady)) {
      items.push({
        key: 'summary',
        icon: <Icon icon={Sparkles} size={menuIcon} strokeWidth={1.5} />,
        label: 'AI 摘要',
        active: !!sum,
        disabled: isLoadingContent,
        onSelect: () => (summary.peek() ? summary.set(null) : void runAI('summary')),
      });
      if (!bodyIsHan.get()) {
        items.push({
          key: 'translation',
          icon: <Icon icon={Languages} size={menuIcon} strokeWidth={1.5} />,
          label: '翻译正文',
          active: showTr,
          disabled: isLoadingContent,
          onSelect: () => {
            const tr = translation.peek();
            if (tr && tr.status !== 'error') showTranslation.update((v) => !v);
            else void runAI('translation');
          },
        });
      }
    }
    if (onToggleReadingMode) {
      items.push({
        key: 'reading-mode',
        icon: rMode ? (
          <Icon icon={Minimize2} size={menuIcon} strokeWidth={1.5} />
        ) : (
          <Icon icon={Maximize2} size={menuIcon} strokeWidth={1.5} />
        ),
        label: '专注阅读',
        active: rMode,
        onSelect: onToggleReadingMode,
      });
    }
    return items;
  });

  return (
    <>
      {() => {
        const id = articleId.get();
        if (!id) {
          if (read(isMobile)) return null;
          return (
            <div
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'var(--bg-reader)',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <svg width="48" height="48" viewBox="0 0 48 48" fill="none" opacity="0.15">
                <rect
                  x="8"
                  y="10"
                  width="32"
                  height="28"
                  rx="3"
                  stroke="#141210"
                  stroke-width="2"
                />
                <path
                  d="M14 18h20M14 24h20M14 30h12"
                  stroke="#141210"
                  stroke-width="2"
                  stroke-linecap="round"
                />
              </svg>
              <p style={{ fontSize: 'var(--text-md)', color: 'var(--text-tertiary)' }}>
                选择一篇文章开始阅读
              </p>
            </div>
          );
        }

        const mobile = Boolean(read(isMobile));

        return (
          <div
            ref={(el) => {
              scrollEl = el as HTMLDivElement | null;
              scrollRef?.(scrollEl);
            }}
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
              height: mobile ? '100%' : undefined,
            }}
          >
            {mobile && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  padding: '0 12px',
                  height: '52px',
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
                  文章列表
                </button>
                <div style={{ flex: 1 }} />
                <button
                  onClick={() => onToggleStar(currentArticle())}
                  aria-label={() => (starred.get() ? '取消收藏' : '收藏')}
                  style={() => ({
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: starred.get() ? '#F5C518' : 'var(--text-tertiary)',
                    display: 'flex',
                    alignItems: 'center',
                    padding: '6px',
                    borderRadius: 'var(--radius-sm)',
                  })}
                >
                  <Icon
                    icon={Star}
                    size={18}
                    strokeWidth={1.5}
                    style={() => ({ fill: starred.get() ? '#F5C518' : 'none' })}
                  />
                </button>
                <ActionMenu items={menuItems} iconSize={18} />
                {() =>
                  link.get() ? (
                    <a
                      href={link}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="原文"
                      title="原文"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        color: 'var(--accent)',
                        textDecoration: 'none',
                        padding: '6px',
                      }}
                    >
                      <Icon icon={ExternalLink} size={18} strokeWidth={1.5} />
                    </a>
                  ) : null
                }
              </div>
            )}

            <div
              style={() => ({
                maxWidth: read(readingMode) ? '820px' : '680px',
                width: '100%',
                margin: '0 auto',
                padding: mobile ? '24px 20px 72px' : '48px clamp(28px, 5%, 56px) 80px',
              })}
            >
              {() =>
                feedName.get() ? (
                  <div
                    style={{
                      fontSize: 'var(--text-xs)',
                      fontWeight: 'var(--weight-semibold)',
                      letterSpacing: '0.08em',
                      textTransform: 'uppercase',
                      color: 'var(--accent)',
                      marginBottom: '12px',
                    }}
                  >
                    {feedName}
                  </div>
                ) : null
              }

              <h1
                style={() => ({
                  fontFamily: 'var(--font-serif)',
                  fontSize: mobile ? 'var(--text-display)' : 'clamp(22px, 3vw, 28px)',
                  fontWeight: 'var(--weight-semibold)',
                  lineHeight: 1.32,
                  color: 'var(--text-primary)',
                  marginBottom: hasTitleZh.get() ? '6px' : '12px',
                  letterSpacing: '-0.02em',
                })}
              >
                {() => decodeEntities(titleZh.get()) || title.get()}
              </h1>
              {() =>
                hasTitleZh.get() ? (
                  <div
                    style={{
                      fontSize: mobile ? 'var(--text-md)' : 'var(--text-prose)',
                      lineHeight: 1.5,
                      color: 'var(--text-secondary)',
                      opacity: 0.85,
                      marginBottom: '12px',
                    }}
                  >
                    {title}
                  </div>
                ) : null
              }

              {/* Meta */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: mobile ? '10px' : '16px',
                  marginBottom: '20px',
                  paddingBottom: '10px',
                  borderBottom: '1px solid var(--border-light)',
                  flexWrap: mobile ? 'wrap' : 'nowrap',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    flexWrap: mobile ? 'wrap' : 'nowrap',
                    gap: '4px 10px',
                    minWidth: 0,
                    overflow: 'hidden',
                    flex: '1 1 auto',
                  }}
                >
                  {() =>
                    author.get() ? (
                      <span
                        title={author}
                        style={{
                          fontSize: 'var(--text-md)',
                          color: 'var(--text-secondary)',
                          fontWeight: 'var(--weight-medium)',
                          letterSpacing: '0.01em',
                          minWidth: 0,
                          flexShrink: 100,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {author}
                      </span>
                    ) : null
                  }
                  {() =>
                    pubDateLabel.get() ? (
                      <span title={() => formatFullDate(pubDate.get())} style={metaDateStyle}>
                        {pubDateLabel}
                      </span>
                    ) : null
                  }
                  {() =>
                    updatedLabel.get() ? (
                      <span
                        title={() => `内容更新于 ${formatFullDate(updatedAt.get()!)}`}
                        style={metaDateStyle}
                      >
                        更新于 {updatedLabel}
                      </span>
                    ) : null
                  }
                </div>

                {!mobile && (
                  <div
                    style={{
                      marginLeft: 'auto',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      flexShrink: 0,
                    }}
                  >
                    <button
                      onClick={() => onToggleStar(currentArticle())}
                      title={() => (starred.get() ? '取消收藏' : '收藏')}
                      style={() => ({
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        color: starred.get() ? '#F5C518' : 'var(--text-tertiary)',
                        display: 'flex',
                        alignItems: 'center',
                        padding: '4px',
                        borderRadius: 'var(--radius-sm)',
                        transition: 'color 0.15s',
                      })}
                      className="hover-star"
                    >
                      <Icon
                        icon={Star}
                        size={15}
                        strokeWidth={1.5}
                        style={() => ({ fill: starred.get() ? '#F5C518' : 'none' })}
                      />
                    </button>
                    <ActionMenu items={menuItems} iconSize={15} />
                    {() =>
                      link.get() ? (
                        <div
                          style={{
                            width: '1px',
                            height: '16px',
                            background: 'var(--border)',
                            margin: '0 2px',
                            flexShrink: 0,
                          }}
                        />
                      ) : null
                    }
                    {() => {
                      const fc = fullContent.get();
                      if (link.get() && !fc) {
                        return (
                          <button
                            onClick={() => void handleFetchFull()}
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
                            <Icon icon={AlignLeft} size={11} />
                            全文
                          </button>
                        );
                      }
                      if (fc === 'loading') {
                        return (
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
                                width: '11px',
                                height: '11px',
                                border: '1.5px solid var(--border)',
                                borderTopColor: 'var(--accent)',
                                borderRadius: '50%',
                                display: 'inline-block',
                                animation: 'spin 0.8s linear infinite',
                              }}
                            />
                            加载中…
                          </span>
                        );
                      }
                      if (fullHtml.get()) {
                        return (
                          <button
                            onClick={() => fullContent.set(null)}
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
                            <Icon icon={Check} size={11} />
                            全文
                          </button>
                        );
                      }
                      return null;
                    }}
                    {() =>
                      link.get() ? (
                        <a
                          href={link}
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
                          <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
                            <path
                              d="M2 10L10 2M10 2H5M10 2v5"
                              stroke="currentColor"
                              stroke-width="1.5"
                              stroke-linecap="round"
                              stroke-linejoin="round"
                            />
                          </svg>
                          原文
                        </a>
                      ) : null
                    }
                  </div>
                )}

                {mobile &&
                  (() => {
                    const fc = fullContent.get();
                    if (link.get() && !fc) {
                      return (
                        <button
                          onClick={() => void handleFetchFull()}
                          style={{
                            fontSize: 'var(--text-sm)',
                            color: 'var(--text-tertiary)',
                            background: 'none',
                            border: '1px solid var(--border)',
                            borderRadius: 'var(--radius-sm)',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '4px 8px',
                          }}
                        >
                          <Icon icon={AlignLeft} size={11} />
                          全文
                        </button>
                      );
                    }
                    if (fc === 'loading') {
                      return (
                        <span
                          style={{
                            fontSize: 'var(--text-sm)',
                            color: 'var(--text-tertiary)',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                          }}
                        >
                          <span
                            style={{
                              width: '11px',
                              height: '11px',
                              border: '1.5px solid var(--border)',
                              borderTopColor: 'var(--accent)',
                              borderRadius: '50%',
                              display: 'inline-block',
                              animation: 'spin 0.8s linear infinite',
                            }}
                          />
                          加载中…
                        </span>
                      );
                    }
                    if (fullHtml.get()) {
                      return (
                        <button
                          onClick={() => fullContent.set(null)}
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
                            gap: '4px',
                          }}
                        >
                          <Icon icon={Check} size={11} />
                          全文
                        </button>
                      );
                    }
                    return null;
                  })}
              </div>

              {/* Podcast play button */}
              {() =>
                hasAudio.get() ? (
                  <div
                    style={{
                      marginBottom: '28px',
                      padding: '14px 16px',
                      background: 'var(--bg-surface-subtle)',
                      borderRadius: 'var(--radius-lg)',
                      border: '1px solid var(--border-light)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                    }}
                  >
                    <Icon
                      icon={Mic}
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
                      播客{() => (audioDuration.get() ? ` · ${audioDuration.get()}` : '')}
                    </span>
                    <button
                      onClick={() => onPlay(currentArticle())}
                      style={{
                        marginLeft: 'auto',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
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
                      {() => {
                        const isCur = read(currentEpisode)?.id === id;
                        if (isCur && read(isBuffering)) {
                          return (
                            <>
                              <Icon
                                icon={Loader2}
                                size={11}
                                strokeWidth={2}
                                style={{ animation: 'spin 0.8s linear infinite' }}
                              />{' '}
                              加载中
                            </>
                          );
                        }
                        if (isCur && read(isPlaying)) {
                          return (
                            <>
                              <Icon icon={Pause} size={11} strokeWidth={2} /> 暂停
                            </>
                          );
                        }
                        if (isCur || canResume.get()) {
                          return (
                            <>
                              <Icon icon={Play} size={11} strokeWidth={2} /> 继续
                            </>
                          );
                        }
                        return (
                          <>
                            <Icon icon={Play} size={11} strokeWidth={2} /> 播放
                          </>
                        );
                      }}
                    </button>
                  </div>
                ) : null
              }

              {() =>
                hasSummary.get() ? (
                  <AISummaryBlock
                    state={summary}
                    onClose={() => summary.set(null)}
                    onRetry={() => void runAI('summary')}
                  />
                ) : null
              }

              {/* Content */}
              {() => {
                if (translationVisible.get()) {
                  return (
                    <TranslationView
                      state={translation}
                      onShowOriginal={() => showTranslation.set(false)}
                      onRetry={() => void runAI('translation')}
                    />
                  );
                }
                const fErr = fullError.get();
                if (fErr) {
                  return (
                    <div
                      style={{
                        fontSize: 'var(--text-md)',
                        color: 'var(--text-tertiary)',
                        padding: '20px 0',
                      }}
                    >
                      加载失败：{fErr}。
                      <button
                        onClick={() => fullContent.set(null)}
                        style={{
                          marginLeft: '8px',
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
                  );
                }
                if (rssContent.get() === null) {
                  return (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '20px 0',
                        color: 'var(--text-tertiary)',
                        fontSize: 'var(--text-md)',
                      }}
                    >
                      <span
                        style={{
                          width: '12px',
                          height: '12px',
                          border: '1.5px solid var(--border)',
                          borderTopColor: 'var(--accent)',
                          borderRadius: '50%',
                          display: 'inline-block',
                          animation: 'spin 0.8s linear infinite',
                        }}
                      />
                      加载中…
                    </div>
                  );
                }
                const raw = rawContent.get();
                const hasHtml = /<[a-z][\s\S]*>/i.test(raw);
                const withAudio = hasAudio.get();
                if (hasHtml) {
                  const html = textOnly.get() ? stripMedia(sanitizeHtml(raw)) : sanitizeHtml(raw);
                  return (
                    <div
                      ref={(el) => {
                        contentEl = el as HTMLDivElement | null;
                        if (contentEl) applyHtmlBody(contentEl, html, withAudio);
                      }}
                      className="rss-article"
                      style={articleContentStyle}
                      onClick={handleBodyClick}
                    />
                  );
                }
                return (
                  <div
                    className="rss-article"
                    style={articleContentStyle}
                    onClick={handleBodyClick}
                  >
                    {decodeEntities(raw)
                      .split('\n')
                      .filter(Boolean)
                      .map((p) => (
                        <p>{withAudio ? renderTimestamps(p) : p}</p>
                      ))}
                  </div>
                );
              }}
            </div>
          </div>
        );
      }}
    </>
  );
}

const NO_SEEK_ANCESTOR = 'a, button, pre, code, script, style';

function seekButton(doc: Document, text: string, seconds: number): HTMLButtonElement {
  const btn = doc.createElement('button');
  btn.type = 'button';
  btn.dataset.seek = String(seconds);
  btn.title = '跳转到此处播放';
  btn.textContent = text;
  return btn;
}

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

export function linkifyTimestamps(root: HTMLElement): void {
  const doc = root.ownerDocument;
  unwrapChapterLinks(root);
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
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

function renderTimestamps(text: string): ChildValue {
  const segments = splitTimestamps(text);
  if (!segments.some((s) => s.seconds !== undefined)) return text;
  return segments.map((seg) =>
    seg.seconds === undefined ? (
      seg.text
    ) : (
      <button type="button" data-seek={seg.seconds} title="跳转到此处播放">
        {seg.text}
      </button>
    ),
  );
}

const MEDIA_SELECTOR =
  'img, picture, source, figure, figcaption, video, audio, iframe, embed, object, svg';

export function stripMedia(html: string): string {
  if (typeof DOMParser === 'undefined') return html;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll(MEDIA_SELECTOR).forEach((el) => el.remove());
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

const BLOCK_SELECTOR =
  'p, div, section, article, h1, h2, h3, h4, h5, h6, li, blockquote, pre, tr, figure, figcaption, table';

export function htmlToPlainText(html: string): string {
  if (!html) return '';
  if (typeof DOMParser === 'undefined') {
    return normalizeText(html.replace(/<[^>]*>/g, ''));
  }
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script, style, noscript').forEach((el) => el.remove());
  doc.querySelectorAll('br').forEach((el) => el.replaceWith('\n'));
  doc.querySelectorAll(BLOCK_SELECTOR).forEach((el) => el.append('\n\n'));
  doc.querySelectorAll('td, th').forEach((el) => el.append('\t'));
  return normalizeText(doc.body.textContent || '');
}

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
    ta.setSelectionRange(0, ta.value.length);
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

function sanitizeHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/on\w+="[^"]*"/gi, '')
    .replace(/on\w+='[^']*'/gi, '')
    .replace(/\sstyle\s*=\s*"[^"]*"/gi, '')
    .replace(/\sstyle\s*=\s*'[^']*'/gi, '')
    .replace(/<p[^>]*>(?:\s|&nbsp;|&#160;|<br\s*\/?>)*<\/p>/gi, '');
}

function AISpinner({ label }: { label: MaybeReactive<string> }) {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        fontSize: 'var(--text-md)',
        color: 'var(--text-tertiary)',
      }}
    >
      <span
        style={{
          width: '11px',
          height: '11px',
          border: '1.5px solid var(--border)',
          borderTopColor: 'var(--accent)',
          borderRadius: '50%',
          display: 'inline-block',
          animation: 'spin 0.8s linear infinite',
        }}
      />
      {() => read(label)}
    </span>
  );
}

const aiSmallButton = {
  fontSize: 'var(--text-sm)',
  color: 'var(--accent)',
  background: 'none',
  border: 'none',
  cursor: 'pointer',
  padding: 0,
};

function AISummaryBlock({
  state,
  onClose,
  onRetry,
}: {
  state: MaybeReactive<AIState>;
  onClose: () => void;
  onRetry: () => void;
}) {
  const lines = computed(() =>
    (read(state)?.text ?? '')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean),
  );
  const initialLoading = computed(() => read(state)?.status === 'loading' && !read(state)?.text);
  const failed = computed(() => read(state)?.status === 'error');
  return (
    <section
      aria-label="AI 摘要"
      style={{
        marginBottom: '28px',
        padding: '16px 20px',
        background: 'var(--bg-surface-subtle)',
        borderRadius: 'var(--radius-lg)',
        border: '1px solid var(--border-light)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
        <Icon
          icon={Sparkles}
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
          AI 摘要{() => (read(state)?.model ? ` · ${read(state)?.model}` : '')}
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
            padding: '4px',
            borderRadius: 'var(--radius-sm)',
          }}
          className="hover-bg"
        >
          <Icon icon={X} size={14} strokeWidth={1.5} />
        </button>
      </div>
      {() =>
        initialLoading.get() ? (
          <AISpinner label="生成中…" />
        ) : (
          <div
            style={{ fontSize: 'var(--text-lg)', lineHeight: 1.75, color: 'var(--text-primary)' }}
          >
            <For each={lines} key={(_, index) => index}>
              {(line) => {
                const bullet = computed(() => /^[-•·]\s*/.test(line.get()));
                return () =>
                  bullet.get() ? (
                    <div style={{ display: 'flex', gap: '10px', margin: '6px 0' }}>
                      <span style={{ color: 'var(--text-tertiary)', flexShrink: 0 }}>•</span>
                      <span>{() => line.get().replace(/^[-•·]\s*/, '')}</span>
                    </div>
                  ) : (
                    <p style={{ margin: '0 0 8px' }}>{line}</p>
                  );
              }}
            </For>
          </div>
        )
      }
      {() =>
        failed.get() ? (
          <div
            style={{ fontSize: 'var(--text-md)', color: 'var(--text-tertiary)', marginTop: '6px' }}
          >
            {() => read(state)?.error}
            <button onClick={onRetry} style={{ ...aiSmallButton, marginLeft: '8px' }}>
              重试
            </button>
          </div>
        ) : null
      }
    </section>
  );
}

function TranslationView({
  state,
  onShowOriginal,
  onRetry,
}: {
  state: MaybeReactive<AIState>;
  onShowOriginal: () => void;
  onRetry: () => void;
}) {
  const paragraphs = computed(() => aiParagraphs(read(state)?.text ?? ''));
  const loading = computed(() => read(state)?.status === 'loading');
  const failed = computed(() => read(state)?.status === 'error');
  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          fontSize: 'var(--text-sm)',
          color: 'var(--text-tertiary)',
          marginBottom: '16px',
        }}
      >
        <Icon
          icon={Languages}
          size={13}
          strokeWidth={2}
          style={{ color: 'var(--accent-light)', flexShrink: 0 }}
        />
        <span style={{ fontWeight: 'var(--weight-medium)' }}>
          译文{() => (read(state)?.model ? ` · ${read(state)?.model}` : '')}
        </span>
        <button onClick={onShowOriginal} style={{ ...aiSmallButton, marginLeft: 'auto' }}>
          查看原文
        </button>
      </div>
      <div className="rss-article" style={articleContentStyle} lang="zh-CN">
        <For each={paragraphs} key={(_, index) => index}>
          {(paragraph) => <p>{paragraph}</p>}
        </For>
      </div>
      {() =>
        loading.get() ? (
          <div style={{ padding: '8px 0 20px' }}>
            <AISpinner
              label={() => (paragraphs.get().length ? '翻译中…' : '翻译中，长文需要几分钟…')}
            />
          </div>
        ) : null
      }
      {() =>
        failed.get() ? (
          <div
            style={{
              fontSize: 'var(--text-md)',
              color: 'var(--text-tertiary)',
              padding: '8px 0 20px',
            }}
          >
            {() => read(state)?.error}
            <button onClick={onRetry} style={{ ...aiSmallButton, marginLeft: '8px' }}>
              重试
            </button>
          </div>
        ) : null
      }
    </div>
  );
}

const textActionStyle = {
  fontSize: 'var(--text-sm)',
  background: 'none',
  border: 'none',
  padding: 0,
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  gap: '4px',
  textDecoration: 'none',
  whiteSpace: 'nowrap',
  transition: 'color 0.15s, background 0.15s, opacity 0.15s',
};

const metaDateStyle = {
  fontSize: 'var(--text-sm)',
  color: 'var(--text-tertiary)',
  whiteSpace: 'nowrap',
  minWidth: 0,
  flexShrink: 1,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
};

const articleContentStyle = {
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
