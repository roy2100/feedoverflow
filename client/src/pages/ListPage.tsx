import { useAudio } from '../AudioContext';
import ArchivedBanner from '../components/ArchivedBanner';
import ArticleList from '../components/ArticleList';
import TrendChart from '../components/TrendChart';
import { useStore } from '../store';
import type { Article, MobilePage } from '../types';
import { emptyTextOf, searchTabOf, viewTitle } from '../viewTitle';

interface ListPageProps {
  onNavigate: (page: MobilePage) => void;
}

export default function ListPage({ onNavigate }: ListPageProps) {
  const {
    articles,
    selectedView,
    selectedArticle,
    loadingArticles,
    selectArticle,
    loadArticles,
    listMode,
    setListMode,
    setSearchTab,
    updateFeed,
  } = useStore();
  const { currentEpisode, isPlaying, isBuffering, onPlay } = useAudio();

  const handleSelectArticle = (article: Article) => {
    selectArticle(article);
    onNavigate('article');
  };

  return (
    <ArticleList
      isMobile
      onBack={() => onNavigate('feeds')}
      articles={articles}
      selectedArticle={selectedArticle}
      onSelectArticle={handleSelectArticle}
      loading={loadingArticles}
      viewTitle={viewTitle(selectedView)}
      onRefresh={() => loadArticles(selectedView)}
      onPlay={onPlay}
      currentEpisode={currentEpisode}
      isPlaying={isPlaying}
      isBuffering={isBuffering}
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
  );
}
