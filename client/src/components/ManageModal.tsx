import { ArrowLeft, X } from 'lucide';
import { computed, read, signal, type Context, type MaybeReactive } from 'underreact';
import { Icon } from 'underreact/x/icon';

import type { Collection, CollectionRule, Feed, FeedPatch } from '../types';
import AddFeedPanel from './AddFeedPanel';
import { CollectionEditor, CollectionList } from './CollectionsPanel';
import FeedsPanel from './FeedsPanel';
import ModalOverlay from './ModalOverlay';

export type ManageTab = 'feeds' | 'collections';

/** The one-level-deep view a tab can push. `''` as a collection id means "new". */
type Sub = { kind: 'add-feed'; initialUrl?: string } | { kind: 'collection'; id: string };

interface ManageModalProps {
  feeds: MaybeReactive<Feed[]>;
  collections: MaybeReactive<Collection[]>;
  initialTab?: ManageTab;
  /** Entry straight into a sub-view — the toolbar's + opens the add form directly. */
  initialSub?: 'add-feed';
  /** Pre-filled feed URL (e.g. from Android ACTION_SEND share intent). */
  initialUrl?: MaybeReactive<string | undefined>;
  onClose: () => void;
  onAddFeed: (input: { url: string }) => Promise<void>;
  onImportFeeds: (newFeeds: Feed[]) => void;
  onDeleteFeed: (feedId: string) => Promise<void>;
  onUpdateFeed: (feedId: string, patch: FeedPatch) => Promise<void>;
  onCreateCollection: (input: { name: string; rules: CollectionRule[] }) => Promise<void>;
  onUpdateCollection: (
    id: string,
    patch: { name?: string; rules?: CollectionRule[] },
  ) => Promise<void>;
  onDeleteCollection: (id: string) => Promise<void>;
}

export default function ManageModal(
  {
    feeds,
    collections,
    initialTab = 'feeds',
    initialSub,
    initialUrl,
    onClose,
    onAddFeed,
    onImportFeeds,
    onDeleteFeed,
    onUpdateFeed,
    onCreateCollection,
    onUpdateCollection,
    onDeleteCollection,
  }: ManageModalProps,
  ctx: Context,
) {
  const initialUrlVal = read(initialUrl);
  const tab = signal<ManageTab>(initialTab);
  const sub = signal<Sub | null>(
    initialSub ? { kind: initialSub, initialUrl: initialUrlVal } : null,
  );
  // True while the sub-view on screen is the one the modal *opened into*. Backing
  // out of that one closes the modal.
  const subIsEntry = signal<boolean>(!!initialSub);

  ctx.watch(
    () => read(initialUrl),
    (url) => {
      if (url !== undefined) {
        tab.set('feeds');
        sub.set({ kind: 'add-feed', initialUrl: url });
        subIsEntry.set(true);
      }
    },
    { immediate: true },
  );

  const openSub = (next: Sub) => {
    sub.set(next);
    subIsEntry.set(false);
  };

  const back = () => {
    if (subIsEntry.peek()) onClose();
    else sub.set(null);
  };

  // Escape unwinds a sub-view before the modal; the backdrop always closes outright.
  const onEscape = () => {
    if (sub.peek()) back();
    else onClose();
  };

  const subTitle = computed(() => {
    const s = sub.get();
    if (!s) return '';
    if (s.kind === 'add-feed') return '添加订阅源';
    return s.id ? '编辑合集' : '新建合集';
  });

  return (
    <ModalOverlay onClose={onClose} onEscape={onEscape}>
      <div
        style={{
          background: 'var(--bg-reader)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-lg)',
          width: 'min(560px, calc(100vw - 32px))',
          maxHeight: '80vh',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 24px 64px rgba(0,0,0,0.18), 0 4px 16px rgba(0,0,0,0.08)',
          animation: 'modalSlideUp 0.18s cubic-bezier(0.34,1.2,0.64,1)',
        }}
      >
        <div
          style={{
            padding: '16px 24px',
            borderBottom: '1px solid var(--border-light)',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            flexShrink: 0,
          }}
        >
          {() =>
            sub.get() ? (
              <>
                <button
                  onClick={back}
                  title={() => (subIsEntry.get() ? '关闭' : '返回')}
                  aria-label={() => (subIsEntry.get() ? '关闭' : '返回')}
                  style={{
                    width: '28px',
                    height: '28px',
                    marginLeft: '-6px',
                    borderRadius: 'var(--radius-sm)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: 'none',
                    color: 'var(--text-secondary)',
                    border: 'none',
                    cursor: 'pointer',
                    transition: 'background 0.12s',
                  }}
                  className="hover-bg"
                >
                  <Icon icon={ArrowLeft} size={15} />
                </button>
                <span
                  style={{
                    fontSize: 'var(--text-lg)',
                    fontWeight: 'var(--weight-semibold)',
                    color: 'var(--text-primary)',
                    flex: 1,
                  }}
                >
                  {subTitle}
                </span>
              </>
            ) : (
              <>
                <div
                  style={{
                    display: 'flex',
                    gap: '4px',
                    background: 'var(--bg-hover)',
                    borderRadius: 'var(--radius-md)',
                    padding: '4px',
                    flexShrink: 0,
                  }}
                >
                  {(
                    [
                      ['feeds', '订阅源'],
                      ['collections', '合集'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      onClick={() => tab.set(key)}
                      style={() => {
                        const active = tab.get() === key;
                        return {
                          padding: '4px 12px',
                          borderRadius: 'var(--radius-sm)',
                          fontSize: 'var(--text-md)',
                          fontWeight: 'var(--weight-medium)',
                          background: active ? 'var(--bg-reader)' : 'transparent',
                          color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                          border: 'none',
                          cursor: 'pointer',
                          boxShadow: active ? 'var(--shadow-xs)' : 'none',
                          transition: 'all 0.15s',
                        };
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <span style={{ flex: 1, fontSize: 'var(--text-sm)', color: 'var(--text-tertiary)' }}>
                  {() =>
                    `${tab.get() === 'feeds' ? read(feeds).length : read(collections).length} 个`
                  }
                </span>
              </>
            )
          }
          <button
            onClick={onClose}
            title="关闭"
            aria-label="关闭"
            style={{
              width: '28px',
              height: '28px',
              borderRadius: 'var(--radius-md)',
              background: 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--text-tertiary)',
              cursor: 'pointer',
              border: 'none',
              flexShrink: 0,
              transition: 'background 0.12s, color 0.12s',
            }}
            className="hover-primary-bg"
          >
            <Icon icon={X} size={15} strokeWidth={1.75} />
          </button>
        </div>

        {() => {
          const s = sub.get();
          if (s?.kind === 'add-feed') {
            return (
              <AddFeedPanel
                initialUrl={s.initialUrl}
                onAdd={onAddFeed}
                onImport={onImportFeeds}
                onDone={back}
              />
            );
          }
          if (s?.kind === 'collection') {
            const editing = s.id ? read(collections).find((c) => c.id === s.id) : undefined;
            return (
              <CollectionEditor
                collection={editing}
                feeds={feeds}
                onCancel={back}
                onSave={async (name, rules) => {
                  if (editing) await onUpdateCollection(editing.id, { name, rules });
                  else await onCreateCollection({ name, rules });
                  back();
                }}
              />
            );
          }
          if (tab.get() === 'feeds') {
            return (
              <FeedsPanel
                feeds={feeds}
                onDelete={onDeleteFeed}
                onUpdate={onUpdateFeed}
                onAdd={() => openSub({ kind: 'add-feed' })}
              />
            );
          }
          return (
            <CollectionList
              collections={collections}
              feeds={feeds}
              onEdit={(id) => openSub({ kind: 'collection', id })}
              onDelete={onDeleteCollection}
              onNew={() => openSub({ kind: 'collection', id: '' })}
            />
          );
        }}
      </div>
    </ModalOverlay>
  );
}
