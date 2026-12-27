import type { Context } from 'underreact';

import { useAudio } from '../AudioContext';
import ArticleReader from '../components/ArticleReader';
import { store } from '../store';
import type { MobilePage } from '../types';

interface ReaderPageProps {
  onNavigate: (page: MobilePage) => void;
}

export default function ReaderPage({ onNavigate }: ReaderPageProps, ctx: Context) {
  const { currentEpisode, isPlaying, isBuffering, onPlay } = useAudio(ctx);

  return (
    <>
      {() => {
        const article = store.selectedArticle.get();
        if (!article) return null;
        return (
          <ArticleReader
            isMobile
            onBack={() => onNavigate('list')}
            article={store.selectedArticle}
            onToggleStar={store.toggleStar}
            onPlay={onPlay}
            currentEpisode={currentEpisode}
            isPlaying={isPlaying}
            isBuffering={isBuffering}
            aiReady={store.llmReady}
          />
        );
      }}
    </>
  );
}
