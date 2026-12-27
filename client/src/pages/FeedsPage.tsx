import type { Context } from 'underreact';

import FeedSidebar from '../components/FeedSidebar';
import { store } from '../store';
import type { MobilePage, View } from '../types';

interface FeedsPageProps {
  onOpenAddModal: () => void;
  onOpenManageModal: () => void;
  onNavigate: (page: MobilePage) => void;
}

export default function FeedsPage(
  { onOpenAddModal, onOpenManageModal, onNavigate }: FeedsPageProps,
  _ctx: Context,
) {
  const handleSelectView = (view: View) => {
    store.selectView(view);
    onNavigate('list');
  };

  const handleSearch = (query: string) => {
    store.search(query);
    onNavigate('list');
  };

  return (
    <FeedSidebar
      isMobile
      feeds={store.feeds}
      collections={store.collections}
      selectedView={store.selectedView}
      onSelectView={handleSelectView}
      onRefresh={() => store.loadArticles(store.selectedView.peek())}
      onOpenAddModal={onOpenAddModal}
      onOpenManageModal={onOpenManageModal}
      onOpenSettings={null}
      onSearch={handleSearch}
    />
  );
}
