import {
  useState,
  useEffect,
  useRef,
  useCallback,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

import { AudioContext } from './AudioContext';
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
import { useStore } from './store';
import type { AudioCtxValue, Article, MobilePage } from './types';
import { emptyTextOf, searchTabOf, viewTitle } from './viewTitle';

// Mobile panels are mirrored into browser history, so iOS's edge-swipe and Android
// back walk them. On iOS, only an unsolicited `popstate` (native edge-swipe) skips
// the CSS slide; forward pushes and in-app ← (`history.go`) still animate because
// WebKit runs no gesture animation for them. Design:
// docs/plan-mobile-back-navigation.md.
const PANEL_SLIDE_TRANSITION = IS_IOS_WEBKIT
  ? 'transform 0.32s cubic-bezier(0.32, 0.72, 0, 1)'
  : 'transform 0.28s cubic-bezier(0.4, 0, 0.2, 1)';
const PANEL_DIM_TRANSITION = IS_IOS_WEBKIT ? 'opacity 0.32s ease' : 'opacity 0.28s ease';

function clearBackGesture(el: HTMLElement | null) {
  if (!el) return;
  delete el.dataset.backGesturing;
  el.style.removeProperty('--back-progress');
}

export default function App() {
  const [authed, setAuthed] = useState<boolean | null>(null); // null=checking, false=unauthed, true=authed
  const isMobile = useIsMobile();
  const [mobilePage, setMobilePage] = useState<MobilePage>('feeds');
  // Suppresses the CSS slide on the render driven by a native iOS edge-swipe so it
  // does not play a second animation over WebKit's gesture.
  const [instantPanel, setInstantPanel] = useState(false);
  // Target of an in-flight programmatic `history.go(-steps)` (e.g. in-app ← tap),
  // distinguishing it from an iOS native edge-swipe when `popstate` arrives.
  const pendingPopTargetRef = useRef<MobilePage | null>(null);
  // The current panel path lives on the history entry, not in React state, so
  // callbacks captured in earlier renders still see where the user actually is.
  const navigateMobile = (page: MobilePage) => {
    const path = readMobilePath(window.history.state);
    const current = path[path.length - 1];
    if (page === current) return;
    if (PANEL_DEPTH[page] < PANEL_DEPTH[current]) {
      // Shallower: walk the history. The panel changes in the popstate listener,
      // so the arrow, the iOS edge-swipe and Android back all land in one place.
      if (pendingPopTargetRef.current === page) return;
      const steps = stepsBackTo(path, page);
      if (steps > 0) {
        pendingPopTargetRef.current = page;
        window.history.go(-steps);
      }
      return;
    }
    pendingPopTargetRef.current = null;
    window.history.pushState(pathTo(path, page), '');
    setInstantPanel(false);
    setMobilePage(page);
  };
  // One modal manages both 订阅源 and 合集; `sub` opens it straight into the add
  // form, which is what keeps the toolbar's + a one-click path.
  const [manage, setManage] = useState<{
    tab: ManageTab;
    sub?: 'add-feed';
    initialUrl?: string;
  } | null>(null);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [readingMode, setReadingMode] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => localStorage.getItem('sidebar-collapsed') === '1',
  );
  const [currentEpisode, setCurrentEpisode] = useState<Article | null>(null);
  const engineRef = useRef<AudioEngine | null>(null);
  if (engineRef.current === null) {
    const bridge = getNativeBridge();
    engineRef.current = bridge ? new NativeAudioEngine(bridge) : new HtmlAudioEngine();
  }
  const engine = engineRef.current;
  const subscribeEngine = useCallback((cb: () => void) => engine.subscribe(cb), [engine]);
  const isPlaying = useSyncExternalStore(subscribeEngine, () => engine.getSnapshot().isPlaying);
  const isBuffering = useSyncExternalStore(subscribeEngine, () => engine.getSnapshot().isBuffering);
  const readerRef = useRef<HTMLDivElement>(null);
  const mobilePanelsRef = useRef<HTMLDivElement>(null);

  // Every mobile panel change that goes backwards arrives here: the in-app arrow,
  // iOS edge-swipe, Android back. Entries are normalized to the root on mount so a
  // reload that lands on a deep entry does not render it under a fresh 订阅源.
  useEffect(() => {
    window.history.replaceState(pathTo([], 'feeds'), '');
    const onPop = (e: PopStateEvent) => {
      const expected = pendingPopTargetRef.current;
      pendingPopTargetRef.current = null;
      clearBackGesture(mobilePanelsRef.current);
      const next = readMobilePage(e.state);
      setInstantPanel(IS_IOS_WEBKIT && expected !== next);
      setMobilePage(next);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const {
    feeds,
    collections,
    articles,
    selectedView,
    selectedArticle,
    loadingArticles,
    init,
    refreshFeedTimes,
    selectView,
    search,
    selectArticle,
    fetchArticleById,
    toggleStar,
    addFeed,
    importFeeds,
    deleteFeed,
    updateFeed,
    addCollection,
    updateCollection,
    deleteCollection,
    loadArticles,
    lastListView,
    scopedSearch,
    toggleSearchScope,
    listMode,
    setListMode,
    setSearchTab,
    llmReady,
  } = useStore();

  useEffect(() => {
    if (manage) void refreshFeedTimes();
  }, [manage, refreshFeedTimes]);

  // Label for the scopable base view (Starred / a feed). Null ⇒ not scopable ⇒ no toggle.
  const scopeLabel =
    lastListView.type === 'starred'
      ? 'Starred'
      : lastListView.type === 'feed'
        ? (lastListView.feed?.name ?? null)
        : null;

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (isMobile) return;
      if (manage || showSettingsModal) return;
      const target = e.target as HTMLElement;
      const tag = target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable)
        return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') {
        if (readingMode) {
          e.preventDefault();
          setReadingMode(false);
        }
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const idx = articles.findIndex((a) => a.id === selectedArticle?.id);
        const next = idx === -1 ? articles[0] : articles[idx + 1];
        if (next) selectArticle(next);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const idx = articles.findIndex((a) => a.id === selectedArticle?.id);
        if (idx > 0) selectArticle(articles[idx - 1]);
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [articles, selectedArticle, manage, showSettingsModal, isMobile, selectArticle, readingMode]);

  // Never leave the reader stuck fullscreen with nothing to show
  useEffect(() => {
    if (!selectedArticle) setReadingMode(false);
  }, [selectedArticle]);

  useEffect(() => {
    localStorage.setItem('sidebar-collapsed', sidebarCollapsed ? '1' : '0');
  }, [sidebarCollapsed]);

  const toggleSidebar = () => setSidebarCollapsed((v) => !v);

  useEffect(() => {
    readerRef.current?.focus({ preventScroll: true });
  }, [selectedArticle?.id]);

  useEffect(() => {
    // hydrateProgress fills the in-memory playback-position map from SQLite. It has
    // to happen up front because the resume seek in handlePlay is synchronous —
    // see lib/playbackProgress.ts.
    const start = () => {
      init();
      loadArticles({ type: 'today' });
      void hydrateProgress();
    };
    fetch('/api/auth-check')
      .then((r) => r.json())
      .then((data) => {
        setAuthed(data.authed);
        if (data.authed) start();
      })
      .catch(() => {
        setAuthed(true);
        start();
      });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const openArticleById = useCallback(
    async (id: string) => {
      const article = await fetchArticleById(id);
      if (!article) return;
      selectArticle(article);
      // Arriving from the root, put 列表 under the article so ← returns to the list
      // the user had loaded, as it always has on Android. Without it the stack
      // would be [feeds, article] and ← would skip straight to 订阅源.
      if (readMobilePath(window.history.state).at(-1) === 'feeds') navigateMobile('list');
      navigateMobile('article');
    },
    [fetchArticleById, selectArticle],
  );

  // Push deep link. A notification names one article, and it is usually not in
  // whatever list the app has loaded, so it is fetched by id. Two arrival paths:
  // `?article=<id>` when the tap cold-started the app, and a service-worker
  // message when a window was already open (see client/public/push-sw.js —
  // messaging rather than navigating keeps podcast playback and scroll alive).
  // Nothing in the normal browsing path runs through here.
  //
  // The article opens on its own, over whichever list is already loaded: the view
  // behind it is deliberately left alone, so closing the article returns the user
  // exactly where the notification interrupted them.
  useEffect(() => {
    if (authed !== true) return;

    const params = new URLSearchParams(window.location.search);
    const initial = params.get('article');
    if (initial) {
      // Strip the param straight away: leaving it would re-open the article on
      // every reload, and it would follow anything the user bookmarks or shares.
      params.delete('article');
      const rest = params.toString();
      // Keep the history state: nulling it would orphan the panel path the entry carries.
      window.history.replaceState(
        window.history.state,
        '',
        window.location.pathname + (rest ? `?${rest}` : ''),
      );
      void openArticleById(initial);
    }

    const onMessage = (e: MessageEvent) => {
      const data = e.data as { type?: string; id?: unknown } | null;
      if (data?.type === 'open-article' && typeof data.id === 'string') {
        void openArticleById(data.id);
      }
    };
    navigator.serviceWorker?.addEventListener('message', onMessage);
    // addEventListener alone does not start delivery — messages posted to this
    // client stay queued until either `onmessage` is assigned or this is called,
    // so without it a tap on an already-open app would just focus the window.
    navigator.serviceWorker?.startMessages();
    return () => navigator.serviceWorker?.removeEventListener('message', onMessage);
  }, [authed, openArticleById]);

  useEffect(() => {
    if (engine instanceof HtmlAudioEngine) engine.attach();
    return () => engine.destroy();
  }, [engine]);

  // Android WebView shell integration: synchronously push whether the app has
  // in-app navigation depth to consume a system back gesture (required for
  // Android 14+ Predictive Back), and register `window.__foNative` callbacks.
  const canGoBack = isMobile
    ? mobilePage !== 'feeds' || manage !== null || showSettingsModal
    : manage !== null || showSettingsModal || readingMode;

  useEffect(() => {
    getNativeBridge()?.setCanGoBack(canGoBack);
  }, [canGoBack]);

  const nativeHandlersRef = useRef({
    onBack: () => {},
    onBackProgress: (_progress: number) => {},
    onBackCancel: () => {},
    onAudioState: (_state: NativeAudioState) => {},
    openArticle: (_articleId: string) => {},
    openAddFeed: (_url: string) => {},
    openView: (_view: NativeShortcutView) => {},
  });
  nativeHandlersRef.current = {
    onBack: () => {
      clearBackGesture(mobilePanelsRef.current);
      if (manage !== null || showSettingsModal) {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        return;
      }
      if (!isMobile && readingMode) {
        setReadingMode(false);
        return;
      }
      const visible = mobilePage === 'article' && !selectedArticle ? 'list' : mobilePage;
      if (visible === 'article') navigateMobile('list');
      else if (visible === 'list') navigateMobile('feeds');
    },
    onBackProgress: (progress) => {
      if (!isMobile || manage !== null || showSettingsModal) return;
      const visible = mobilePage === 'article' && !selectedArticle ? 'list' : mobilePage;
      if (PANEL_DEPTH[visible] <= 0) return;
      const el = mobilePanelsRef.current;
      if (!el) return;
      const clamped = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
      el.dataset.backGesturing = '1';
      el.style.setProperty('--back-progress', clamped.toFixed(3));
    },
    onBackCancel: () => {
      clearBackGesture(mobilePanelsRef.current);
    },
    onAudioState: (state) => {
      if (!(engine instanceof NativeAudioEngine)) return;
      engine.applyNativeState(state, (ep) => {
        if (!ep) {
          setCurrentEpisode(null);
          return;
        }
        setCurrentEpisode((prev) => {
          if (prev?.id === ep.id) return prev;
          const existing = useStore.getState().articles.find((a) => a.id === ep.id);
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
      setManage({ tab: 'feeds', sub: 'add-feed', initialUrl: url });
    },
    openView: (view) => {
      clearBackGesture(mobilePanelsRef.current);
      setManage(null);
      setShowSettingsModal(false);
      if (view === 'search') {
        if (isMobile) {
          navigateMobile('feeds');
        } else {
          if (readingMode) setReadingMode(false);
          if (sidebarCollapsed) {
            setSidebarCollapsed(false);
            localStorage.setItem('sidebar-collapsed', '0');
          }
        }
        requestAnimationFrame(() => {
          document.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
        });
        return;
      }
      if (view === 'today' || view === 'podcast' || view === 'starred') {
        selectView({ type: view });
        if (isMobile) navigateMobile('list');
      }
    },
  };

  useEffect(() => {
    const bridge = getNativeBridge();
    if (!bridge) return;
    return registerNativeCallbacks({
      onBack: () => nativeHandlersRef.current.onBack(),
      onBackProgress: (progress) => nativeHandlersRef.current.onBackProgress(progress),
      onBackCancel: () => nativeHandlersRef.current.onBackCancel(),
      onAudioState: (state) => nativeHandlersRef.current.onAudioState(state),
      openArticle: (articleId) => nativeHandlersRef.current.openArticle(articleId),
      openAddFeed: (url) => nativeHandlersRef.current.openAddFeed(url),
      openView: (view) => nativeHandlersRef.current.openView(view),
      onNativePushState: (enabled, error) => notifyNativePushState(enabled, error),
    });
  }, []);

  useEffect(() => {
    if (authed !== true) return;
    const bridge = getNativeBridge();
    if (!bridge) return;
    bridge.webReady();
    bridge.audioRequestState();
  }, [authed]);

  // Without `startAt` the button is a play/pause toggle for the current episode
  // and a "play from where I stopped" for any other. With it — a chapter timestamp
  // in the show notes — it is always "play from there": no toggle, no resume.
  const handlePlay = (article: Article, startAt?: number) => {
    engine.playEpisode(article, startAt);
    if (currentEpisode?.id !== article.id) {
      setCurrentEpisode(article);
    }
  };

  const handleTogglePlay = () => {
    engine.togglePlay();
  };

  const handleClosePlayer = () => {
    engine.stop();
    setCurrentEpisode(null);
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

  // Shared by both layouts: the 订阅源 tab is also the only place to switch a feed's
  // update notifications on, and phones are where those matter most.
  const manageModal = manage && (
    <ManageModal
      feeds={feeds}
      collections={collections}
      initialTab={manage.tab}
      initialSub={manage.sub}
      initialUrl={manage.initialUrl}
      onClose={() => setManage(null)}
      onAddFeed={addFeed}
      onImportFeeds={importFeeds}
      onDeleteFeed={deleteFeed}
      onUpdateFeed={updateFeed}
      onCreateCollection={addCollection}
      onUpdateCollection={updateCollection}
      onDeleteCollection={deleteCollection}
    />
  );

  if (authed === null)
    return <div style={{ height: 'var(--app-height, 100dvh)', background: 'var(--bg)' }} />;
  if (authed === false)
    return (
      <LoginForm
        onLogin={() => {
          setAuthed(true);
          init();
          loadArticles({ type: 'today' });
        }}
      />
    );

  if (isMobile) {
    // The store drops `selectedArticle` on every loadArticles (pull-to-refresh, a
    // view switch), which can outlive a panel that was showing it: 文章 with no
    // article renders an empty transparent pane on top of the list, which is
    // still parallax-shifted and dimmed as a parent panel — a broken-looking
    // frame. Clamp to the deepest panel that has something to draw; the next tap
    // on an article fills the reader back in.
    const visiblePage = mobilePage === 'article' && !selectedArticle ? 'list' : mobilePage;
    const depth = PANEL_DEPTH[visiblePage];

    // Every panel stays mounted; translateX drives visibility. A parent panel
    // (rel < 0) parallax-shifts left and dims behind the active panel, adding
    // depth during the slide without extra DOM layers. z-index = idx + 1 keeps
    // deeper panels above shallower ones so both push and pop read correctly.
    const panel = (idx: number, content: ReactNode) => {
      const rel = idx - depth;
      const tx = rel < 0 ? 'translateX(-25%)' : rel === 0 ? 'translateX(0)' : 'translateX(100%)';
      return (
        <div
          className="mobile-panel"
          data-rel={rel}
          style={{
            position: 'absolute',
            inset: 0,
            transform: tx,
            transition: instantPanel ? 'none' : PANEL_SLIDE_TRANSITION,
            // No `will-change`: WebKit composites a running transform transition
            // on its own, while a permanent hint pins every panel — and the
            // scroll container inside it — to a GPU layer for the app's lifetime,
            // which is what left panels with stale hit-test regions on iOS.
            zIndex: idx + 1,
          }}
        >
          {content}
          <div
            className="mobile-panel-dim"
            style={{
              position: 'absolute',
              inset: 0,
              background: 'rgba(28, 25, 23, 0.28)',
              pointerEvents: 'none',
              opacity: rel < 0 ? 1 : 0,
              transition: instantPanel ? 'none' : PANEL_DIM_TRANSITION,
            }}
          />
        </div>
      );
    };

    return (
      <AudioContext.Provider value={audioCtx}>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            height: 'var(--app-height, 100dvh)',
            overflow: 'hidden',
            background: 'var(--bg)',
          }}
        >
          <div
            ref={mobilePanelsRef}
            className="mobile-panels"
            style={{ flex: 1, overflow: 'hidden', position: 'relative' }}
          >
            {panel(
              0,
              <FeedsPage
                onOpenAddModal={() => setManage({ tab: 'feeds', sub: 'add-feed' })}
                onOpenManageModal={() => setManage({ tab: 'feeds' })}
                onNavigate={navigateMobile}
              />,
            )}
            {panel(1, <ListPage onNavigate={navigateMobile} />)}
            {panel(2, <ReaderPage onNavigate={navigateMobile} />)}
          </div>
          {currentEpisode && (
            <PodcastPlayer
              episode={currentEpisode}
              engine={engine}
              isPlaying={isPlaying}
              isBuffering={isBuffering}
              onTogglePlay={handleTogglePlay}
              onClose={handleClosePlayer}
            />
          )}
        </div>
        {manageModal}
      </AudioContext.Provider>
    );
  }

  return (
    <AudioContext.Provider value={audioCtx}>
      <div
        style={{
          display: 'flex',
          height: 'var(--app-height, 100vh)',
          overflow: 'hidden',
          background: 'var(--bg)',
        }}
      >
        {!readingMode && !sidebarCollapsed && (
          <FeedSidebar
            feeds={feeds}
            collections={collections}
            selectedView={selectedView}
            onSelectView={selectView}
            onRefresh={() => loadArticles(selectedView)}
            onToggleSidebar={toggleSidebar}
            onOpenAddModal={() => setManage({ tab: 'feeds', sub: 'add-feed' })}
            onOpenManageModal={() => setManage({ tab: 'feeds' })}
            onOpenSettings={() => setShowSettingsModal(true)}
            onSearch={search}
            scopedSearch={scopedSearch}
            scopeLabel={scopeLabel}
            onToggleSearchScope={toggleSearchScope}
          />
        )}
        {!readingMode && (
          <ArticleList
            articles={articles}
            selectedArticle={selectedArticle}
            onSelectArticle={selectArticle}
            loading={loadingArticles}
            viewTitle={viewTitle(selectedView)}
            onRefresh={() => loadArticles(selectedView)}
            onPlay={handlePlay}
            currentEpisode={currentEpisode}
            isPlaying={isPlaying}
            isBuffering={isBuffering}
            sidebarCollapsed={sidebarCollapsed}
            onToggleSidebar={toggleSidebar}
            hideFeedName={selectedView.type === 'feed'}
            showModeToggle={selectedView.type === 'all' || selectedView.type === 'today'}
            listMode={listMode}
            onSetListMode={setListMode}
            searchTab={searchTabOf(selectedView)}
            onSetSearchTab={setSearchTab}
            topSlot={
              selectedView.type === 'trend' ? (
                <TrendChart />
              ) : selectedView.type === 'feed' && selectedView.feed?.archived ? (
                <ArchivedBanner
                  onUnarchive={() => updateFeed(selectedView.feed!.id, { archived: false })}
                />
              ) : undefined
            }
            emptyText={emptyTextOf(selectedView)}
          />
        )}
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
            article={selectedArticle}
            onToggleStar={toggleStar}
            onPlay={handlePlay}
            currentEpisode={currentEpisode}
            isPlaying={isPlaying}
            isBuffering={isBuffering}
            scrollRef={readerRef}
            readingMode={readingMode}
            onToggleReadingMode={() => setReadingMode((v) => !v)}
            aiReady={llmReady}
          />
          {currentEpisode && (
            <PodcastPlayer
              episode={currentEpisode}
              engine={engine}
              isPlaying={isPlaying}
              isBuffering={isBuffering}
              onTogglePlay={handleTogglePlay}
              onClose={handleClosePlayer}
            />
          )}
        </div>
        {manageModal}
        {showSettingsModal && <SettingsModal onClose={() => setShowSettingsModal(false)} />}
      </div>
    </AudioContext.Provider>
  );
}
