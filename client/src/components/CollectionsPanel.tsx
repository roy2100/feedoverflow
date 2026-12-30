import { Check, Folder, Pencil, Plus, Trash2 } from 'lucide';
import {
  For,
  computed,
  read,
  signal,
  type ChildValue,
  type Context,
  type MaybeReactive,
  type ReadonlySignal,
} from 'underreact';
import { Icon } from 'underreact/x/icon';

import { useIsMobile } from '../hooks/useIsMobile';
import type { Collection, CollectionRule, Feed } from '../types';

const EMPTY_RULE: CollectionRule = { feedId: '', include: '', exclude: '' };

function ruleSummary(rule: CollectionRule, feeds: Feed[]): string {
  const feed = rule.feedId ? feeds.find((f) => f.id === rule.feedId) : undefined;
  const source = rule.feedId
    ? feed
      ? `${feed.name}${feed.archived ? '（已归档）' : ''}`
      : '已删除的订阅源'
    : '全部订阅源';
  const parts = [source];
  if (rule.include) parts.push(`含「${rule.include}」`);
  if (rule.exclude) parts.push(`不含「${rule.exclude}」`);
  return parts.join(' · ');
}

export interface CollectionListProps {
  collections: MaybeReactive<Collection[]>;
  feeds: MaybeReactive<Feed[]>;
  onEdit: (id: string) => void;
  onDelete: (id: string) => Promise<void>;
  onNew: () => void;
}

export function CollectionList(
  { collections, feeds, onEdit, onDelete, onNew }: CollectionListProps,
  ctx: Context,
) {
  const isMobile = useIsMobile(ctx);
  const isEmpty = computed(() => read(collections).length === 0);
  return (
    <>
      <div style={{ overflowY: 'auto', flex: 1, padding: '8px 0 4px' }}>
        {() => {
          if (isEmpty.get()) {
            return (
              <p
                style={{
                  fontSize: 'var(--text-md)',
                  color: 'var(--text-tertiary)',
                  textAlign: 'center',
                  padding: '28px 24px',
                  lineHeight: 1.7,
                  margin: 0,
                }}
              >
                合集把多个订阅源合成一个文章流，
                <br />
                还可以按关键词只保留其中一类文章。
              </p>
            );
          }
          return (
            <For each={() => read(collections)} key={(c) => c.id}>
              {(c) => (
                <CollectionRow
                  collection={c}
                  feeds={feeds}
                  isMobile={isMobile}
                  onEdit={() => onEdit(c.peek().id)}
                  onDelete={() => onDelete(c.peek().id)}
                />
              )}
            </For>
          );
        }}
      </div>
      <div style={{ padding: '14px 20px', borderTop: '1px solid var(--border-light)' }}>
        <button
          onClick={onNew}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '8px 16px',
            borderRadius: 'var(--radius-md)',
            fontSize: 'var(--text-md)',
            fontWeight: 'var(--weight-medium)',
            background: 'var(--accent)',
            color: '#fff',
            border: 'none',
            cursor: 'pointer',
          }}
        >
          <Icon icon={Plus} size={14} strokeWidth={1.75} /> 新建合集
        </button>
      </div>
    </>
  );
}

interface CollectionRowProps {
  collection: ReadonlySignal<Collection>;
  feeds: MaybeReactive<Feed[]>;
  isMobile: ReadonlySignal<boolean>;
  onEdit: () => void;
  onDelete: () => Promise<void>;
}

function CollectionRow(
  { collection, feeds, isMobile, onEdit, onDelete }: CollectionRowProps,
  _ctx: Context,
) {
  const confirming = signal(false);

  return (
    <div
      onMouseLeave={() => confirming.set(false)}
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        padding: '8px 20px',
        gap: '10px',
      }}
    >
      <Icon
        icon={Folder}
        size={14}
        strokeWidth={1.75}
        style={{ color: 'var(--icon-collection)', flexShrink: 0, marginTop: '2px' }}
      />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 'var(--text-md)', color: 'var(--text-primary)' }}>
          {() => collection.get().name}
        </div>
        <div style={{ fontSize: 'var(--text-sm)', color: 'var(--text-tertiary)', lineHeight: 1.6 }}>
          {() => {
            const feedList = read(feeds);
            return collection.get().rules.map((r) => <div>{ruleSummary(r, feedList)}</div>);
          }}
        </div>
      </div>
      <div style={{ display: 'flex', gap: '4px', flexShrink: 0 }}>
        <RowBtn onClick={onEdit} title="编辑" color="var(--text-tertiary)" isMobile={isMobile}>
          <Icon icon={Pencil} size={11} />
        </RowBtn>
        <RowBtn
          onClick={() => {
            if (!confirming.peek()) {
              confirming.set(true);
              return;
            }
            confirming.set(false);
            void onDelete();
          }}
          title={() => (confirming.get() ? '再点一次确认删除' : '删除')}
          color={() => (confirming.get() ? 'var(--red)' : 'var(--text-tertiary)')}
          isMobile={isMobile}
          armed={confirming}
        >
          {() =>
            confirming.get() ? <Icon icon={Check} size={11} /> : <Icon icon={Trash2} size={11} />
          }
        </RowBtn>
      </div>
    </div>
  );
}

export interface CollectionEditorProps {
  collection?: Collection;
  feeds: MaybeReactive<Feed[]>;
  onCancel: () => void;
  onSave: (name: string, rules: CollectionRule[]) => Promise<void>;
}

interface RuleItem {
  key: number;
  rule: CollectionRule;
}

export function CollectionEditor(
  { collection, feeds, onCancel, onSave }: CollectionEditorProps,
  _ctx: Context,
) {
  let nextKey = 1;
  const name = signal(collection?.name ?? '');
  const rules = signal<RuleItem[]>(
    (collection?.rules.length ? collection.rules : [{ ...EMPTY_RULE }]).map((rule) => ({
      key: nextKey++,
      rule: { ...rule },
    })),
  );
  const error = signal('');
  const saving = signal(false);

  const patchRule = (key: number, patch: Partial<CollectionRule>) =>
    rules.update((rs) =>
      rs.map((item) => (item.key === key ? { ...item, rule: { ...item.rule, ...patch } } : item)),
    );

  const handleSave = async () => {
    const trimmed = rules
      .peek()
      .map(({ rule: r }) => ({
        feedId: r.feedId.trim(),
        include: r.include.trim(),
        exclude: r.exclude.trim(),
      }))
      .filter((r) => r.feedId || r.include);
    if (!name.peek().trim()) {
      error.set('请填写合集名称');
      return;
    }
    if (trimmed.length === 0) {
      error.set('每条规则至少要指定一个订阅源或关键词');
      return;
    }
    error.set('');
    saving.set(true);
    try {
      await onSave(name.peek().trim(), trimmed);
    } catch (e) {
      error.set((e as Error).message || '保存失败');
    } finally {
      saving.set(false);
    }
  };

  const fieldStyle = {
    fontSize: 'var(--text-md)',
    padding: '6px 8px',
    background: 'var(--bg)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    color: 'var(--text-primary)',
    outline: 'none',
    fontFamily: 'var(--font-ui)',
    minWidth: 0,
  };

  return (
    <>
      <div style={{ overflowY: 'auto', flex: 1, padding: '14px 20px' }}>
        <input
          value={name}
          onInput={(e) => name.set((e.currentTarget as HTMLInputElement).value)}
          placeholder="合集名称"
          autoFocus
          style={{ ...fieldStyle, width: '100%', marginBottom: '14px' }}
        />

        <p
          style={{
            fontSize: 'var(--text-sm)',
            color: 'var(--text-tertiary)',
            margin: '0 0 8px',
            lineHeight: 1.6,
          }}
        >
          合集包含所有满足<b>任意一条</b>规则的文章。关键词匹配标题和摘要；英文按整词匹配，
          「AI」不会命中「said」。
        </p>

        <For each={rules} key={(item) => item.key}>
          {(item) => {
            const key = item.peek().key;
            return (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'minmax(0,1.2fr) minmax(0,1fr) minmax(0,1fr) auto',
                  gap: '6px',
                  marginBottom: '6px',
                  alignItems: 'center',
                }}
              >
                <select
                  value={() => item.get().rule.feedId}
                  onChange={(e) =>
                    patchRule(key, { feedId: (e.currentTarget as HTMLSelectElement).value })
                  }
                  style={fieldStyle}
                >
                  <option value="">全部订阅源</option>
                  {() =>
                    read(feeds).map((f) => (
                      <option value={f.id}>
                        {f.name}
                        {f.archived ? '（已归档）' : ''}
                      </option>
                    ))
                  }
                </select>
                <input
                  value={() => item.get().rule.include}
                  onInput={(e) =>
                    patchRule(key, { include: (e.currentTarget as HTMLInputElement).value })
                  }
                  placeholder="包含关键词"
                  style={fieldStyle}
                />
                <input
                  value={() => item.get().rule.exclude}
                  onInput={(e) =>
                    patchRule(key, { exclude: (e.currentTarget as HTMLInputElement).value })
                  }
                  placeholder="排除关键词"
                  style={fieldStyle}
                />
                <button
                  onClick={() => rules.update((rs) => rs.filter((r) => r.key !== key))}
                  disabled={() => rules.get().length === 1}
                  title="删除这条规则"
                  style={() => {
                    const onlyOne = rules.get().length === 1;
                    return {
                      width: '26px',
                      height: '26px',
                      borderRadius: 'var(--radius-sm)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      background: 'none',
                      border: 'none',
                      color: 'var(--text-tertiary)',
                      cursor: onlyOne ? 'default' : 'pointer',
                      opacity: onlyOne ? 0.3 : 1,
                    };
                  }}
                >
                  <Icon icon={Trash2} size={12} />
                </button>
              </div>
            );
          }}
        </For>

        <button
          onClick={() => rules.update((rs) => [...rs, { key: nextKey++, rule: { ...EMPTY_RULE } }])}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            marginTop: '4px',
            padding: '4px 0',
            fontSize: 'var(--text-md)',
            color: 'var(--accent)',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
          }}
        >
          <Icon icon={Plus} size={12} /> 添加规则
        </button>

        {() =>
          error.get() ? (
            <p style={{ margin: '10px 0 0', fontSize: 'var(--text-sm)', color: 'var(--red)' }}>
              {error}
            </p>
          ) : null
        }
      </div>

      <div
        style={{
          padding: '10px 20px 14px',
          borderTop: '1px solid var(--border-light)',
          display: 'flex',
          gap: '8px',
          justifyContent: 'flex-end',
        }}
      >
        <button
          onClick={onCancel}
          style={{
            padding: '8px 14px',
            borderRadius: 'var(--radius-sm)',
            fontSize: 'var(--text-md)',
            background: 'var(--bg-selected)',
            color: 'var(--text-secondary)',
            border: 'none',
            cursor: 'pointer',
          }}
        >
          取消
        </button>
        <button
          onClick={handleSave}
          disabled={saving}
          style={() => ({
            padding: '8px 14px',
            borderRadius: 'var(--radius-sm)',
            fontSize: 'var(--text-md)',
            fontWeight: 'var(--weight-medium)',
            background: 'var(--accent)',
            color: '#fff',
            border: 'none',
            cursor: saving.get() ? 'default' : 'pointer',
            opacity: saving.get() ? 0.6 : 1,
          })}
        >
          保存
        </button>
      </div>
    </>
  );
}

interface RowBtnProps {
  onClick: () => void;
  title: MaybeReactive<string>;
  color: MaybeReactive<string>;
  isMobile: ReadonlySignal<boolean>;
  armed?: MaybeReactive<boolean>;
  children?: ChildValue;
}

function RowBtn({ onClick, title, color, isMobile, armed, children }: RowBtnProps, _ctx: Context) {
  return (
    <button
      onClick={onClick}
      title={() => read(title)}
      style={() => {
        const size = isMobile.get() ? '34px' : '24px';
        return {
          width: size,
          height: size,
          borderRadius: 'var(--radius-xs)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: read(color),
          background: read(armed) ? 'var(--bg-selected)' : 'none',
          border: 'none',
          cursor: 'pointer',
        };
      }}
    >
      {children}
    </button>
  );
}
