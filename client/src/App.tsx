import { useState, useEffect, useRef, lazy, Suspense, type ReactNode } from 'react';

import { AudioContext } from './AudioContext';
import ArchivedBanner from './components/ArchivedBanner';
import ArticleList from './components/ArticleList';
import ArticleReader from './components/ArticleReader';
import FeedSidebar from './components/FeedSidebar';
import LoginForm from './components/LoginForm';
import type { ManageTab } from './components/ManageModal';
import TrendChart from './components/TrendChart';
import { useIsMobile } from './hooks/useIsMobile';
import {
  clearProgress,
  hydrate as hydrateProgress,
  loadProgress,
  saveProgress,
} from './lib/playbackProgress';
import FeedsPage from './pages/FeedsPage';
import ListPage from './pages/ListPage';
import ReaderPage from './pages/ReaderPage';
import { useStore } from './store';
import type { AudioCtxValue, Article, MobilePage } from './types';
import { emptyTextOf, searchTabOf, viewTitle } from './viewTitle';

// Panel nesting depth (订阅源 → 列表 → 文章) — what the slide animation reads.
// Deliberately *not* mirrored into browser history: iOS's edge-swipe is a native,
// gesture-driven animation of a history navigation that we would then animate a
// second time from `popstate`, and the two cannot be kept in sync (WebKit reports
// the pop after the fact — no gesture start, progress, or cancel). That coupling
// was the single cause of a long run of iOS-only rendering bugs. The cost of
// dropping it is that the edge-swipe no longer goes back; the in-app ← arrow does.
// Rationale: docs/plan-drop-mobile-history.md.
const PANEL_DEPTH: Record<MobilePage, number> = { feeds: 0, list: 1, article: 2 };

const ManageModal = lazy(() => import('./components/ManageModal'));
const SettingsModal = lazy(() => import('./components/SettingsModal'));
const PodcastPlayer = lazy(() => import('./components/PodcastPlayer'));

export default function App() {
  const [authed, setAuthed] = useState<boolean | null>(null); // null=checking, false=unauthed, true=authed
  const isMobile = useIsMobile();
  const [mobilePage, navigateMobile] = useState<MobilePage>('feeds');
  // One modal manages both 订阅源 and 合集; `sub` opens it straight into the add
  // form, which is what keeps the toolbar's + a one-click path.
  const [manage, setManage] = useState<{ tab: ManageTab; sub?: 'add-feed' } | null>(null);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [readingMode, setReadingMode] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => localStorage.getItem('sidebar-collapsed') === '1',
  );
  const [currentEpisode, setCurrentEpisode] = useState<Article | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  if (audioRef.current === null) audioRef.current = new Audio();
  // The audio listeners below are attached once, so they reach the playing
  // episode through a ref instead of closing over stale state.
  const episodeRef = useRef<Article | null>(null);
  episodeRef.current = currentEpisode;
  // The resume seek that is still waiting for `loadedmetadata`. Kept so
  // switching episodes mid-load can cancel it — the listener is attached to the
  // element, not to a source, and would otherwise fire on the next episode.
  const pendingResumeRef = useRef<(() => void) | null>(null);
  const readerRef = useRef<HTMLDivElement>(null);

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

    const open = async (id: string) => {
      const article = await fetchArticleById(id);
      if (!article) return;
      selectArticle(article);
      navigateMobile('article');
    };

    const params = new URLSearchParams(window.location.search);
    const initial = params.get('article');
    if (initial) {
      // Strip the param straight away: leaving it would re-open the article on
      // every reload, and it would follow anything the user bookmarks or shares.
      params.delete('article');
      const rest = params.toString();
      window.history.replaceState(null, '', window.location.pathname + (rest ? `?${rest}` : ''));
      void open(initial);
    }

    const onMessage = (e: MessageEvent) => {
      const data = e.data as { type?: string; id?: unknown } | null;
      if (data?.type === 'open-article' && typeof data.id === 'string') void open(data.id);
    };
    navigator.serviceWorker?.addEventListener('message', onMessage);
    // addEventListener alone does not start delivery — messages posted to this
    // client stay queued until either `onmessage` is assigned or this is called,
    // so without it a tap on an already-open app would just focus the window.
    navigator.serviceWorker?.startMessages();
    return () => navigator.serviceWorker?.removeEventListener('message', onMessage);
  }, [authed]); // eslint-disable-line react-hooks/exhaustive-deps

  // Remembers where this episode got to. Called on pause/close/hide and every
  // few seconds while playing — the app can be killed in the background without
  // any event firing, so the periodic write is the one that usually survives.
  const persistProgress = () => {
    const audio = audioRef.current;
    const episode = episodeRef.current;
    if (audio && episode) saveProgress(episode.id, audio.currentTime, audio.duration);
  };

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onPlay = () => setIsPlaying(true);
    const onPause = () => {
      persistProgress();
      setIsPlaying(false);
      setIsBuffering(false);
    };
    const onEnded = () => {
      // Finished: drop the position so playing it again starts at the top.
      if (episodeRef.current) clearProgress(episodeRef.current.id);
      setIsPlaying(false);
      setIsBuffering(false);
    };
    // `waiting` fires while audio stalls to buffer; `playing` fires once real
    // playback (sound) begins — the gap between them is the blank-audio wait.
    const onWaiting = () => setIsBuffering(true);
    const onPlaying = () => setIsBuffering(false);

    let lastSaved = 0;
    const onTime = () => {
      if (Date.now() - lastSaved < 5000) return;
      lastSaved = Date.now();
      persistProgress();
    };
    // `visibilitychange` is the reliable one on iOS — backgrounding a PWA that
    // is then killed never fires `pagehide`, let alone `unload`.
    const onHide = () => {
      if (document.visibilityState === 'hidden') persistProgress();
    };

    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('timeupdate', onTime);
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', persistProgress);
    return () => {
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('timeupdate', onTime);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', persistProgress);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- listeners read refs, never state

  // Moves the element to `seconds`, clamped to the duration when the source has
  // reported one. currentTime can only be set once the source knows its length,
  // so before metadata the seek is parked on `pendingResumeRef` — the same hook
  // the resume uses, so switching episodes mid-load cancels it the same way.
  const seekWhenReady = (audio: HTMLAudioElement, seconds: number) => {
    if (pendingResumeRef.current) {
      audio.removeEventListener('loadedmetadata', pendingResumeRef.current);
      pendingResumeRef.current = null;
    }
    const apply = () => {
      pendingResumeRef.current = null;
      const max = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : Infinity;
      try {
        audio.currentTime = Math.max(0, Math.min(seconds, max));
      } catch {
        /* source refused the seek — play from the start */
      }
    };
    if (audio.readyState === HTMLMediaElement.HAVE_NOTHING) {
      pendingResumeRef.current = apply;
      audio.addEventListener('loadedmetadata', apply, { once: true });
    } else {
      apply();
    }
  };

  // Without `startAt` the button is a play/pause toggle for the current episode
  // and a "play from where I stopped" for any other. With it — a chapter timestamp
  // in the show notes — it is always "play from there": no toggle, no resume.
  const handlePlay = (article: Article, startAt?: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    if (currentEpisode?.id === article.id) {
      if (startAt !== undefined) {
        seekWhenReady(audio, startAt);
        if (!audio.paused) return;
      } else if (!audio.paused) {
        audio.pause();
        return;
      }
      setIsBuffering(true);
      audio.play().catch(console.error);
    } else {
      // Leaving an episode part-way: keep its position before the src swap
      // wipes currentTime.
      persistProgress();
      if (pendingResumeRef.current) {
        audio.removeEventListener('loadedmetadata', pendingResumeRef.current);
        pendingResumeRef.current = null;
      }
      audio.src = article.audioUrl;
      const resumeAt = startAt ?? loadProgress(article.id);
      if (resumeAt > 0) seekWhenReady(audio, resumeAt);
      setIsBuffering(true);
      audio.play().catch(console.error);
      setCurrentEpisode(article);
    }
  };

  const handleTogglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) audio.play().catch(console.error);
    else audio.pause();
  };

  const handleClosePlayer = () => {
    const audio = audioRef.current;
    if (audio) {
      // Save first: the `pause` event is queued, and by the time it runs both
      // the src and the episode are gone.
      persistProgress();
      audio.pause();
      audio.src = '';
    }
    setCurrentEpisode(null);
    setIsPlaying(false);
    setIsBuffering(false);
  };

  const audioCtx: AudioCtxValue = {
    audioRef,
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
    <Suspense fallback={null}>
      <ManageModal
        feeds={feeds}
        collections={collections}
        initialTab={manage.tab}
        initialSub={manage.sub}
        onClose={() => setManage(null)}
        onAddFeed={addFeed}
        onImportFeeds={importFeeds}
        onDeleteFeed={deleteFeed}
        onUpdateFeed={updateFeed}
        onCreateCollection={addCollection}
        onUpdateCollection={updateCollection}
        onDeleteCollection={deleteCollection}
      />
    </Suspense>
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
          style={{
            position: 'absolute',
            inset: 0,
            transform: tx,
            transition: 'transform 0.28s cubic-bezier(0.4, 0, 0.2, 1)',
            // No `will-change`: WebKit composites a running transform transition
            // on its own, while a permanent hint pins every panel — and the
            // scroll container inside it — to a GPU layer for the app's lifetime,
            // which is what left panels with stale hit-test regions on iOS.
            zIndex: idx + 1,
          }}
        >
          {content}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'rgba(28, 25, 23, 0.28)',
              pointerEvents: 'none',
              opacity: rel < 0 ? 1 : 0,
              transition: 'opacity 0.28s ease',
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
          <div style={{ flex: 1, overflow: 'hidden', position: 'relative' }}>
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
            <Suspense fallback={null}>
              <PodcastPlayer
                episode={currentEpisode}
                audioRef={audioRef}
                isPlaying={isPlaying}
                isBuffering={isBuffering}
                onTogglePlay={handleTogglePlay}
                onClose={handleClosePlayer}
              />
            </Suspense>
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
            <Suspense fallback={null}>
              <PodcastPlayer
                episode={currentEpisode}
                audioRef={audioRef}
                isPlaying={isPlaying}
                isBuffering={isBuffering}
                onTogglePlay={handleTogglePlay}
                onClose={handleClosePlayer}
              />
            </Suspense>
          )}
        </div>
        {manageModal}
        {showSettingsModal && (
          <Suspense fallback={null}>
            <SettingsModal onClose={() => setShowSettingsModal(false)} />
          </Suspense>
        )}
      </div>
    </AudioContext.Provider>
  );
}
