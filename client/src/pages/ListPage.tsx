import { computed, type Context } from 'underreact';

import { useAudio } from '../AudioContext';
import ArchivedBanner from '../components/ArchivedBanner';
import ArticleList from '../components/ArticleList';
import TrendChart from '../components/TrendChart';
import { store } from '../store';
import type { Article, MobilePage } from '../types';
import { emptyTextOf, searchTabOf, viewTitle } from '../viewTitle';

interface ListPageProps {
  onNavigate: (page: MobilePage) => void;
}

export default function ListPage({ onNavigate }: ListPageProps, ctx: Context) {
  const { currentEpisode, isPlaying, isBuffering, onPlay } = useAudio(ctx);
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

  const handleSelectArticle = (article: Article) => {
    store.selectArticle(article);
    onNavigate('article');
  };

  return (
    <ArticleList
      isMobile
      onBack={() => onNavigate('feeds')}
      articles={store.articles}
      selectedArticle={store.selectedArticle}
      onSelectArticle={handleSelectArticle}
      loading={store.loadingArticles}
      viewTitle={() => viewTitle(store.selectedView.get())}
      onRefresh={() => store.loadArticles(store.selectedView.peek())}
      onPlay={onPlay}
      currentEpisode={currentEpisode}
      isPlaying={isPlaying}
      isBuffering={isBuffering}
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
            <ArchivedBanner onUnarchive={() => store.updateFeed(feedId, { archived: false })} />
          );
        }
        return null;
      }}
      emptyText={() => emptyTextOf(store.selectedView.get())}
    />
  );
}
