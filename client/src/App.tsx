import { computed, signal, type ChildValue, type Context } from 'underreact';
import { fromExternal } from 'underreact/x/context';

import { provideAudio } from './AudioContext';
import ArchivedBanner from './components/ArchivedBanner';
import ArticleList from './components/ArticleList';
import ArticleReader from './components/ArticleReader';
import FeedSidebar from './components/FeedSidebar';
import LoginForm from './components/LoginForm';
import ManageModal, { type ManageTab } from './components/ManageModal';
import PodcastPlayer from './components/PodcastPlayer';
import SettingsModal from './components/SettingsModal';
import TrendChart from './components/TrendChart';
import { useIsMobile } from './hooks/useIsMobile';
import { useSwipeBack } from './hooks/useSwipeBack';
import { HtmlAudioEngine, NativeAudioEngine, type AudioEngine } from './lib/audioEngine';
import {
  IS_IOS_WEBKIT,
  PANEL_DEPTH,
  pathTo,
  readMobilePage,
  readMobilePath,
  stepsBackTo,
} from './lib/mobileHistory';
import {
  getNativeBridge,
  notifyNativePushState,
  registerNativeCallbacks,
  type NativeAudioState,
  type NativeShortcutView,
} from './lib/nativeBridge';
import { hydrate as hydrateProgress } from './lib/playbackProgress';
import FeedsPage from './pages/FeedsPage';
import ListPage from './pages/ListPage';
import ReaderPage from './pages/ReaderPage';
import { store } from './store';
import type { Article, AudioCtxValue, MobilePage } from './types';
import { emptyTextOf, searchTabOf, viewTitle } from './viewTitle';

const PANEL_SLIDE_TRANSITION = 'transform 0.32s cubic-bezier(0.32, 0.72, 0, 1)';
const PANEL_DIM_TRANSITION = 'opacity 0.32s ease';

function clearBackGesture(el: HTMLElement | null) {
  if (!el) return;
  delete el.dataset.backGesturing;
  el.style.removeProperty('--back-progress');
  el.style.removeProperty('--back-travel');
}

export default function App(_props: Record<string, never>, ctx: Context) {
  const authed = signal(true);
  const isMobile = useIsMobile(ctx);
  const mobilePage = signal<MobilePage>('feeds');
  const instantPanel = signal(false);
  let pendingPopTarget: MobilePage | null = null;

  const navigateMobile = (page: MobilePage) => {
    if (IS_IOS_WEBKIT) {
      instantPanel.set(false);
      mobilePage.set(page);
      return;
    }
    const path = readMobilePath(window.history.state);
    const current = path[path.length - 1];
    if (page === current) return;
    if (PANEL_DEPTH[page] < PANEL_DEPTH[current]) {
      if (pendingPopTarget === page) return;
      const steps = stepsBackTo(path, page);
      if (steps > 0) {
        pendingPopTarget = page;
        window.history.go(-steps);
      }
      return;
    }
    pendingPopTarget = null;
    window.history.pushState(pathTo(path, page), '');
    instantPanel.set(false);
    mobilePage.set(page);
  };

  const manage = signal<{
    tab: ManageTab;
    sub?: 'add-feed';
    initialUrl?: string;
  } | null>(null);
  const showSettingsModal = signal(false);
  const readingMode = signal(false);
  const sidebarCollapsed = signal(localStorage.getItem('sidebar-collapsed') === '1');
  const currentEpisode = signal<Article | null>(null);
  const hasEpisode = computed(() => currentEpisode.get() !== null);
  const hasManageModal = computed(() => manage.get() !== null);
  const topSlotMode = computed(() => {
    const view = store.selectedView.get();
    return view.type === 'trend'
      ? 'trend'
      : view.type === 'feed' && view.feed?.archived
        ? 'archived'
        : 'none';
  });
  const archivedFeedId = computed(() => {
    const view = store.selectedView.get();
    return view.type === 'feed' && view.feed?.archived ? view.feed.id : undefined;
  });

  const bridge = getNativeBridge();
  const engine: AudioEngine = bridge ? new NativeAudioEngine(bridge) : new HtmlAudioEngine();
  if (engine instanceof HtmlAudioEngine) engine.attach();
  ctx.defer(() => engine.destroy());

  const isPlaying = fromExternal(
    ctx,
    (cb) => engine.subscribe(cb),
    () => engine.getSnapshot().isPlaying,
  );
  const isBuffering = fromExternal(
    ctx,
    (cb) => engine.subscribe(cb),
    () => engine.getSnapshot().isBuffering,
  );

  let readerEl: HTMLDivElement | null = null;
  const mobilePanelsEl = signal<HTMLDivElement | null>(null);

  ctx.watch(isMobile, (m) => {
    if (!m) mobilePanelsEl.set(null);
  });

  // On non-iOS (Android PWA / WebView), every backward panel change lands here.
  if (!IS_IOS_WEBKIT) {
    window.history.replaceState(pathTo([], 'feeds'), '');
    const onPop = (e: PopStateEvent) => {
      pendingPopTarget = null;
      clearBackGesture(mobilePanelsEl.peek());
      instantPanel.set(Boolean(e.hasUAVisualTransition));
      mobilePage.set(readMobilePage(e.state));
    };
    window.addEventListener('popstate', onPop);
    ctx.defer(() => window.removeEventListener('popstate', onPop));
  }

  ctx.watch(manage, (m) => {
    if (m) void store.refreshFeedTimes();
  });

  const scopeLabel = computed(() => {
    const last = store.lastListView.get();
    if (last.type === 'starred') return 'Starred';
    if (last.type === 'feed') return last.feed?.name ?? null;
    return null;
  });

  const onKeyDown = (e: KeyboardEvent) => {
    if (isMobile.peek()) return;
    if (manage.peek() || showSettingsModal.peek()) return;
    const target = e.target as HTMLElement;
    const tag = target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape') {
      if (readingMode.peek()) {
        e.preventDefault();
        readingMode.set(false);
      }
      return;
    }
    const list = store.articles.peek();
    const cur = store.selectedArticle.peek();
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const idx = list.findIndex((a) => a.id === cur?.id);
      const next = idx === -1 ? list[0] : list[idx + 1];
      if (next) store.selectArticle(next);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const idx = list.findIndex((a) => a.id === cur?.id);
      if (idx > 0) store.selectArticle(list[idx - 1]);
    }
  };
  document.addEventListener('keydown', onKeyDown);
  ctx.defer(() => document.removeEventListener('keydown', onKeyDown));

  ctx.watch(store.selectedArticle, (article) => {
    if (!article) readingMode.set(false);
  });

  ctx.watch(
    sidebarCollapsed,
    (collapsed) => {
      localStorage.setItem('sidebar-collapsed', collapsed ? '1' : '0');
    },
    { immediate: true },
  );

  const toggleSidebar = () => sidebarCollapsed.update((v) => !v);

  ctx.watch(
    () => store.selectedArticle.get()?.id,
    () => {
      readerEl?.focus({ preventScroll: true });
    },
  );

  // Start immediately; an expired session switches the shell to login.
  const onAuthRequired = () => authed.set(false);
  window.addEventListener('auth-required', onAuthRequired);
  ctx.defer(() => window.removeEventListener('auth-required', onAuthRequired));
  const start = () => {
    void store.init();
    void store.loadArticles({ type: 'today' });
    void hydrateProgress();
  };
  start();
  let loggedIn = false;
  fetch('/api/auth-check')
    .then((r) => r.json())
    .then((data) => {
      if (!ctx.signal.aborted && !loggedIn && !data.authed) authed.set(false);
    })
    .catch(() => {});

  const openArticleById = async (id: string) => {
    const article = await store.fetchArticleById(id);
    if (!article || ctx.signal.aborted || !authed.peek()) return false;
    store.selectArticle(article);
    if (!IS_IOS_WEBKIT && readMobilePath(window.history.state).at(-1) === 'feeds') {
      navigateMobile('list');
    }
    navigateMobile('article');
    return true;
  };

  // Push deep link (cold start `?article=<id>` + SW message).
  ctx.watch(
    authed,
    (isAuthed, onCleanup) => {
      if (isAuthed !== true) return;

      const params = new URLSearchParams(window.location.search);
      const initial = params.get('article');
      if (initial) {
        void openArticleById(initial).then((opened) => {
          if (!opened) return;
          const current = new URLSearchParams(window.location.search);
          if (current.get('article') !== initial) return;
          current.delete('article');
          const rest = current.toString();
          window.history.replaceState(
            window.history.state,
            '',
            window.location.pathname + (rest ? `?${rest}` : '') + window.location.hash,
          );
        });
      }

      const onMessage = (e: MessageEvent) => {
        const data = e.data as { type?: string; id?: unknown } | null;
        if (data?.type === 'open-article' && typeof data.id === 'string') {
          void openArticleById(data.id);
        }
      };
      navigator.serviceWorker?.addEventListener('message', onMessage);
      navigator.serviceWorker?.startMessages();
      onCleanup(() => navigator.serviceWorker?.removeEventListener('message', onMessage));
    },
    { immediate: true },
  );

  const visibleMobilePage = computed<MobilePage>(() => {
    const page = mobilePage.get();
    return page === 'article' && !store.selectedArticle.get() ? 'list' : page;
  });

  const canGoBack = computed(() =>
    isMobile.get()
      ? mobilePage.get() !== 'feeds' || manage.get() !== null || showSettingsModal.get()
      : manage.get() !== null || showSettingsModal.get() || readingMode.get(),
  );

  ctx.watch(
    canGoBack,
    (v) => {
      getNativeBridge()?.setCanGoBack(v);
    },
    { immediate: true },
  );

  if (bridge) {
    const unregister = registerNativeCallbacks({
      onBack: () => {
        clearBackGesture(mobilePanelsEl.peek());
        if (manage.peek() !== null || showSettingsModal.peek()) {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          return;
        }
        if (!isMobile.peek() && readingMode.peek()) {
          readingMode.set(false);
          return;
        }
        const visible = visibleMobilePage.peek();
        if (visible === 'article') navigateMobile('list');
        else if (visible === 'list') navigateMobile('feeds');
      },
      onBackProgress: (progress) => {
        if (!isMobile.peek() || manage.peek() !== null || showSettingsModal.peek()) return;
        const visible = visibleMobilePage.peek();
        if (PANEL_DEPTH[visible] <= 0) return;
        const el = mobilePanelsEl.peek();
        if (!el) return;
        const clamped = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
        el.dataset.backGesturing = '1';
        el.style.setProperty('--back-progress', clamped.toFixed(3));
      },
      onBackCancel: () => {
        clearBackGesture(mobilePanelsEl.peek());
      },
      onAudioState: (state: NativeAudioState) => {
        if (!(engine instanceof NativeAudioEngine)) return;
        engine.applyNativeState(state, (ep) => {
          if (!ep) {
            currentEpisode.set(null);
            return;
          }
          currentEpisode.update((prev) => {
            if (prev?.id === ep.id) return prev;
            const existing = store.articles.peek().find((a) => a.id === ep.id);
            if (existing) return existing;
            return {
              id: ep.id,
              feedId: '',
              feedName: ep.feedName,
              title: ep.title,
              summary: '',
              content: '',
              link: '',
              pubDate: '',
              author: '',
              audioUrl: ep.audioUrl,
              audioDuration: ep.audioDuration,
              isStarred: false,
            };
          });
        });
      },
      openArticle: (articleId) => {
        void openArticleById(articleId);
      },
      openAddFeed: (url) => {
        manage.set({ tab: 'feeds', sub: 'add-feed', initialUrl: url });
      },
      openView: (view: NativeShortcutView) => {
        clearBackGesture(mobilePanelsEl.peek());
        manage.set(null);
        showSettingsModal.set(false);
        if (view === 'search') {
          if (isMobile.peek()) {
            navigateMobile('feeds');
          } else {
            if (readingMode.peek()) readingMode.set(false);
            if (sidebarCollapsed.peek()) {
              sidebarCollapsed.set(false);
              localStorage.setItem('sidebar-collapsed', '0');
            }
          }
          requestAnimationFrame(() => {
            document.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
          });
          return;
        }
        if (view === 'today' || view === 'podcast' || view === 'starred') {
          store.selectView({ type: view });
          if (isMobile.peek()) navigateMobile('list');
        }
      },
      onNativePushState: (enabled, error) => notifyNativePushState(enabled, error),
    });
    ctx.defer(unregister);
  }

  ctx.watch(
    authed,
    (isAuthed) => {
      if (isAuthed !== true) return;
      const b = getNativeBridge();
      if (!b) return;
      b.webReady();
      b.audioRequestState();
    },
    { immediate: true },
  );

  const handlePlay = (article: Article, startAt?: number) => {
    engine.playEpisode(article, startAt);
    if (currentEpisode.peek()?.id !== article.id) {
      currentEpisode.set(article);
    }
  };

  const handleTogglePlay = () => {
    engine.togglePlay();
  };

  const handleClosePlayer = () => {
    engine.stop();
    currentEpisode.set(null);
  };

  const audioCtx: AudioCtxValue = {
    engine,
    currentEpisode,
    isPlaying,
    isBuffering,
    onPlay: handlePlay,
    onTogglePlay: handleTogglePlay,
    onClosePlayer: handleClosePlayer,
  };
  provideAudio(ctx, audioCtx);

  useSwipeBack(ctx, {
    container: mobilePanelsEl,
    enabled: () => IS_IOS_WEBKIT && isMobile.get() && authed.get() === true,
    canGoBack: () =>
      PANEL_DEPTH[visibleMobilePage.get()] > 0 && manage.get() === null && !showSettingsModal.get(),
    onBack: () => navigateMobile(visibleMobilePage.peek() === 'article' ? 'list' : 'feeds'),
  });

  const renderManageModal = () => {
    if (!hasManageModal.get()) return null;
    const { tab, sub } = manage.peek()!;
    return (
      <ManageModal
        feeds={store.feeds}
        collections={store.collections}
        initialTab={tab}
        initialSub={sub}
        initialUrl={() => manage.get()?.initialUrl}
        onClose={() => manage.set(null)}
        onAddFeed={store.addFeed}
        onImportFeeds={store.importFeeds}
        onDeleteFeed={store.deleteFeed}
        onUpdateFeed={store.updateFeed}
        onCreateCollection={store.addCollection}
        onUpdateCollection={store.updateCollection}
        onDeleteCollection={store.deleteCollection}
      />
    );
  };

  const renderPlayer = () => {
    if (!hasEpisode.get()) return null;
    const ep = currentEpisode.peek()!;
    return (
      <PodcastPlayer
        episode={() => currentEpisode.get() ?? ep}
        engine={engine}
        isPlaying={isPlaying}
        isBuffering={isBuffering}
        onTogglePlay={handleTogglePlay}
        onClose={handleClosePlayer}
      />
    );
  };

  const renderMobilePanel = (idx: number, content: ChildValue) => (
    <div
      className="mobile-panel"
      data-rel={() => idx - PANEL_DEPTH[visibleMobilePage.get()]}
      style={() => {
        const rel = idx - PANEL_DEPTH[visibleMobilePage.get()];
        const tx = rel < 0 ? 'translateX(-25%)' : rel === 0 ? 'translateX(0)' : 'translateX(100%)';
        return {
          position: 'absolute',
          inset: 0,
          transform: tx,
          transition: instantPanel.get() ? 'none' : PANEL_SLIDE_TRANSITION,
          zIndex: idx + 1,
        };
      }}
    >
      {content}
      <div
        className="mobile-panel-dim"
        style={() => {
          const rel = idx - PANEL_DEPTH[visibleMobilePage.get()];
          return {
            position: 'absolute',
            inset: 0,
            background: 'rgba(28, 25, 23, 0.28)',
            pointerEvents: 'none',
            opacity: rel < 0 ? 1 : 0,
            transition: instantPanel.get() ? 'none' : PANEL_DIM_TRANSITION,
          };
        }}
      />
    </div>
  );

  return (
    <>
      {() => {
        const auth = authed.get();
        if (auth === false) {
          return (
            <LoginForm
              onLogin={() => {
                loggedIn = true;
                start();
                authed.set(true);
              }}
            />
          );
        }

        if (isMobile.get()) {
          return (
            <>
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  height: '100%',
                  overflow: 'hidden',
                  background: 'var(--bg)',
                }}
              >
                <div
                  ref={(el) => mobilePanelsEl.set(el as HTMLDivElement | null)}
                  className="mobile-panels"
                  style={{ flex: 1, overflow: 'hidden', position: 'relative' }}
                >
                  {renderMobilePanel(
                    0,
                    <FeedsPage
                      onOpenAddModal={() => manage.set({ tab: 'feeds', sub: 'add-feed' })}
                      onOpenManageModal={() => manage.set({ tab: 'feeds' })}
                      onNavigate={navigateMobile}
                    />,
                  )}
                  {renderMobilePanel(1, <ListPage onNavigate={navigateMobile} />)}
                  {renderMobilePanel(2, <ReaderPage onNavigate={navigateMobile} />)}
                </div>
                {renderPlayer}
              </div>
              {renderManageModal}
            </>
          );
        }

        return (
          <div
            style={{
              display: 'flex',
              height: '100%',
              overflow: 'hidden',
              background: 'var(--bg)',
            }}
          >
            {() =>
              !readingMode.get() && !sidebarCollapsed.get() ? (
                <FeedSidebar
                  feeds={store.feeds}
                  collections={store.collections}
                  selectedView={store.selectedView}
                  onSelectView={store.selectView}
                  onRefresh={() => store.loadArticles(store.selectedView.peek())}
                  onToggleSidebar={toggleSidebar}
                  onOpenAddModal={() => manage.set({ tab: 'feeds', sub: 'add-feed' })}
                  onOpenManageModal={() => manage.set({ tab: 'feeds' })}
                  onOpenSettings={() => showSettingsModal.set(true)}
                  onSearch={store.search}
                  scopedSearch={store.scopedSearch}
                  scopeLabel={scopeLabel}
                  onToggleSearchScope={store.toggleSearchScope}
                />
              ) : null
            }
            {() =>
              !readingMode.get() ? (
                <ArticleList
                  articles={store.articles}
                  selectedArticle={store.selectedArticle}
                  onSelectArticle={store.selectArticle}
                  loading={store.loadingArticles}
                  viewTitle={() => viewTitle(store.selectedView.get())}
                  onRefresh={() => store.loadArticles(store.selectedView.peek())}
                  onPlay={handlePlay}
                  currentEpisode={currentEpisode}
                  isPlaying={isPlaying}
                  isBuffering={isBuffering}
                  sidebarCollapsed={sidebarCollapsed}
                  onToggleSidebar={toggleSidebar}
                  hideFeedName={() => store.selectedView.get().type === 'feed'}
                  showModeToggle={() => {
                    const t = store.selectedView.get().type;
                    return t === 'all' || t === 'today';
                  }}
                  listMode={store.listMode}
                  onSetListMode={store.setListMode}
                  searchTab={() => searchTabOf(store.selectedView.get())}
                  onSetSearchTab={store.setSearchTab}
                  topSlot={() => {
                    const mode = topSlotMode.get();
                    if (mode === 'trend') return <TrendChart />;
                    const feedId = archivedFeedId.get();
                    if (mode === 'archived' && feedId) {
                      return (
                        <ArchivedBanner
                          onUnarchive={() => store.updateFeed(feedId, { archived: false })}
                        />
                      );
                    }
                    return null;
                  }}
                  emptyText={() => emptyTextOf(store.selectedView.get())}
                />
              ) : null
            }
            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                minWidth: 0,
                overflow: 'hidden',
              }}
            >
              <ArticleReader
                article={store.selectedArticle}
                onToggleStar={store.toggleStar}
                onPlay={handlePlay}
                currentEpisode={currentEpisode}
                isPlaying={isPlaying}
                isBuffering={isBuffering}
                scrollRef={(el) => (readerEl = el)}
                readingMode={readingMode}
                onToggleReadingMode={() => readingMode.update((v) => !v)}
                aiReady={store.llmReady}
              />
              {renderPlayer}
            </div>
            {renderManageModal}
            {() =>
              showSettingsModal.get() ? (
                <SettingsModal onClose={() => showSettingsModal.set(false)} />
              ) : null
            }
          </div>
        );
      }}
    </>
  );
}
