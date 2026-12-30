import {
  Archive,
  ArchiveRestore,
  Bell,
  BellOff,
  Check,
  Copy,
  CopyCheck,
  Download,
  MoreHorizontal,
  Pencil,
  Plus,
  Rss,
  Trash2,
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
  type ReadonlySignal,
} from 'underreact';
import { Icon } from 'underreact/x/icon';

import { faviconDomain } from '../faviconDomain';
import { useIsMobile } from '../hooks/useIsMobile';
import { getNativeBridge } from '../lib/nativeBridge';
import {
  currentSubscription,
  deviceCount,
  ensureSubscribed,
  pushBlocker,
  unsubscribeDevice,
} from '../lib/push';
import type { Feed, FeedPatch } from '../types';

function formatFeedArticleDate(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const days = (day(now) - day(date)) / 86_400_000;
  if (days === 0) return '今天';
  if (days === 1) return '昨天';
  if (days === -1) return '明天';
  return days > 0 ? `${days} 天前` : `${-days} 天后`;
}

function fallbackCopy(text: string, onDone: () => void) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px';
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
    onDone();
  } catch {}
  document.body.removeChild(ta);
}

function FeedIcon({ url }: { url: MaybeReactive<string> }, _ctx: Context) {
  const failed = signal(false);
  return (
    <>
      {() => {
        const domain = faviconDomain(read(url));
        if (failed.get() || !domain) {
          return (
            <Icon
              icon={Rss}
              size={15}
              strokeWidth={1.75}
              style={{ color: 'var(--text-tertiary)' }}
            />
          );
        }
        return (
          <img
            src={`/api/favicon?domain=${domain}`}
            alt=""
            width={16}
            height={16}
            style={{ borderRadius: 'var(--radius-xs)', objectFit: 'contain', flexShrink: 0 }}
            onError={() => failed.set(true)}
          />
        );
      }}
    </>
  );
}

type DeviceState = 'checking' | 'unsupported' | 'needs-install' | 'on' | 'off';

interface FeedsPanelProps {
  feeds: MaybeReactive<Feed[]>;
  onDelete: (feedId: string) => Promise<void>;
  onUpdate: (feedId: string, patch: FeedPatch) => Promise<void>;
  onAdd: () => void;
}

export default function FeedsPanel(
  { feeds, onDelete, onUpdate, onAdd }: FeedsPanelProps,
  ctx: Context,
) {
  const isMobile = useIsMobile(ctx);
  const pushBusy = signal<string | null>(null);
  const pushError = signal<{ feedId: string; message: string } | null>(null);
  const expandedFeedId = signal<string | null>(null);
  const device = signal<DeviceState>('checking');
  const devices = signal<number | null>(null);
  const deviceBusy = signal(false);
  const deviceError = signal('');
  const exporting = signal(false);
  const exportError = signal('');

  const refreshDevice = async () => {
    const blocker = pushBlocker();
    if (blocker) {
      if (!ctx.signal.aborted) device.set(blocker);
      return;
    }
    const sub = await currentSubscription();
    if (ctx.signal.aborted) return;
    device.set(sub ? 'on' : 'off');
    const count = sub ? await deviceCount() : null;
    if (!ctx.signal.aborted) devices.set(count);
  };

  void refreshDevice();

  const handleToggleDevice = async () => {
    deviceError.set('');
    deviceBusy.set(true);
    try {
      if (device.peek() === 'on') await unsubscribeDevice();
      else await ensureSubscribed();
      await refreshDevice();
    } catch (e) {
      deviceError.set((e as Error).message || '操作失败');
    } finally {
      deviceBusy.set(false);
    }
  };

  const handleTogglePush = async (feed: Feed, next: boolean) => {
    pushError.set(null);
    pushBusy.set(feed.id);
    try {
      if (next) {
        await ensureSubscribed();
        await refreshDevice();
      }
      await onUpdate(feed.id, { push_enabled: next });
    } catch (e) {
      pushError.set({ feedId: feed.id, message: (e as Error).message || '开启推送失败' });
    } finally {
      pushBusy.set(null);
    }
  };

  const handleExport = async () => {
    exporting.set(true);
    exportError.set('');
    try {
      await downloadOPML();
    } catch (e) {
      exportError.set((e as Error).message || '导出失败');
    } finally {
      exporting.set(false);
    }
  };

  const activeFeeds = computed(() => read(feeds).filter((f) => !f.archived));
  const archivedFeeds = computed(() => read(feeds).filter((f) => f.archived));
  const isEmpty = computed(() => read(feeds).length === 0);
  const hasArchivedFeeds = computed(() => archivedFeeds.get().length > 0);
  const canToggleDevice = computed(() => device.get() === 'on' || device.get() === 'off');

  return (
    <>
      {/* This device's push registration */}
      <div
        style={{
          padding: '10px 24px',
          background: 'var(--bg-panel)',
          borderBottom: '1px solid var(--border-light)',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          flexShrink: 0,
          flexWrap: 'wrap',
        }}
      >
        {() =>
          device.get() === 'on' ? (
            <Icon
              icon={Bell}
              size={16}
              strokeWidth={1.75}
              style={{ color: 'var(--accent)', flexShrink: 0 }}
            />
          ) : (
            <Icon
              icon={BellOff}
              size={16}
              strokeWidth={1.75}
              style={{ color: 'var(--text-tertiary)', flexShrink: 0 }}
            />
          )
        }
        <span
          style={{
            fontSize: 'var(--text-md)',
            color: 'var(--text-secondary)',
            flex: 1,
            minWidth: 0,
          }}
        >
          {() =>
            deviceLabel(
              device.get(),
              devices.get(),
              activeFeeds.get().some((f) => f.push_enabled),
            )
          }
        </span>
        {() => {
          if (!canToggleDevice.get()) return null;
          return (
            <button
              onClick={handleToggleDevice}
              disabled={deviceBusy}
              style={() => {
                const isOn = device.get() === 'on';
                const busy = deviceBusy.get();
                return {
                  padding: '4px 10px',
                  borderRadius: 'var(--radius-md)',
                  fontSize: 'var(--text-sm)',
                  fontWeight: 'var(--weight-medium)',
                  background: isOn ? 'none' : 'var(--accent)',
                  color: isOn ? 'var(--text-secondary)' : '#fff',
                  border: 'none',
                  cursor: busy ? 'default' : 'pointer',
                  opacity: busy ? 0.6 : 1,
                  whiteSpace: 'nowrap',
                  transition: 'background 0.12s',
                };
              }}
              className={() => (device.get() === 'on' ? 'hover-bg' : '')}
            >
              {() => (device.get() === 'on' ? '不再接收' : '在本设备接收')}
            </button>
          );
        }}
        {() =>
          deviceError.get() ? (
            <p
              style={{
                flexBasis: '100%',
                margin: 0,
                fontSize: 'var(--text-sm)',
                color: 'var(--red)',
              }}
            >
              {deviceError}
            </p>
          ) : null
        }
      </div>

      {/* Feed list */}
      <div
        style={() => ({
          overflowY: 'auto',
          flex: 1,
          padding: isMobile.get() ? '8px 12px' : '8px 16px',
        })}
      >
        {() => {
          if (isEmpty.get()) {
            return (
              <p
                style={{
                  fontSize: 'var(--text-md)',
                  color: 'var(--text-tertiary)',
                  textAlign: 'center',
                  padding: '32px 0',
                }}
              >
                暂无订阅源
              </p>
            );
          }
          return (
            <>
              <For each={activeFeeds} key={(f) => f.id}>
                {(feed) => (
                  <FeedRow
                    feed={feed}
                    isMobile={isMobile}
                    expanded={() => expandedFeedId.get() === feed.get().id}
                    onToggleExpand={() =>
                      expandedFeedId.update((id) => (id === feed.peek().id ? null : feed.peek().id))
                    }
                    onDelete={onDelete}
                    onUpdate={onUpdate}
                    onTogglePush={handleTogglePush}
                    pushBusy={() => pushBusy.get() === feed.get().id}
                    pushError={() => {
                      const pe = pushError.get();
                      return pe?.feedId === feed.get().id ? pe.message : null;
                    }}
                  />
                )}
              </For>
              {() =>
                hasArchivedFeeds.get() ? (
                  <>
                    <div
                      style={() => {
                        const hasActive = activeFeeds.get().length > 0;
                        return {
                          marginTop: hasActive ? '8px' : 0,
                          padding: '10px 8px 4px',
                          borderTop: hasActive ? '1px solid var(--border-light)' : 'none',
                          fontSize: 'var(--text-sm)',
                          fontWeight: 'var(--weight-medium)',
                          color: 'var(--text-secondary)',
                        };
                      }}
                    >
                      {() => `已归档 (${archivedFeeds.get().length})`}
                    </div>
                    <For each={archivedFeeds} key={(f) => f.id}>
                      {(feed) => (
                        <FeedRow
                          feed={feed}
                          isMobile={isMobile}
                          expanded={() => expandedFeedId.get() === feed.get().id}
                          onToggleExpand={() =>
                            expandedFeedId.update((id) =>
                              id === feed.peek().id ? null : feed.peek().id,
                            )
                          }
                          onDelete={onDelete}
                          onUpdate={onUpdate}
                          onTogglePush={handleTogglePush}
                          pushBusy={() => pushBusy.get() === feed.get().id}
                          pushError={() => {
                            const pe = pushError.get();
                            return pe?.feedId === feed.get().id ? pe.message : null;
                          }}
                        />
                      )}
                    </For>
                  </>
                ) : null
              }
            </>
          );
        }}
      </div>

      {/* Footer */}
      <div
        style={{
          padding: '16px 24px',
          borderTop: '1px solid var(--border-light)',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          flexWrap: 'wrap',
        }}
      >
        <button
          onClick={onAdd}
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
          <Icon icon={Plus} size={14} strokeWidth={1.75} /> 添加订阅源
        </button>
        {() =>
          activeFeeds.get().length > 0 ? (
            <button
              onClick={handleExport}
              disabled={exporting}
              title="下载当前活跃订阅列表的 OPML 文件"
              style={() => ({
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 16px',
                borderRadius: 'var(--radius-md)',
                fontSize: 'var(--text-md)',
                fontWeight: 'var(--weight-medium)',
                background: 'var(--bg-reader)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border)',
                cursor: exporting.get() ? 'default' : 'pointer',
                opacity: exporting.get() ? 0.6 : 1,
                transition: 'background 0.12s',
              })}
              className="hover-bg"
            >
              <Icon icon={Download} size={14} strokeWidth={1.75} /> 导出 OPML
            </button>
          ) : null
        }
        {() =>
          exportError.get() ? (
            <p
              style={{
                flexBasis: '100%',
                margin: 0,
                fontSize: 'var(--text-sm)',
                color: 'var(--red)',
              }}
            >
              {exportError}
            </p>
          ) : null
        }
      </div>
    </>
  );
}

async function downloadOPML(): Promise<void> {
  const r = await fetch('/api/feeds/export-opml');
  if (!r.ok) throw new Error(`导出失败（HTTP ${r.status}）`);
  const bridge = getNativeBridge();
  if (bridge) {
    bridge.saveTextFile('feedoverflow.opml', 'text/x-opml+xml', await r.text());
    return;
  }
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = 'feedoverflow.opml';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function deviceLabel(state: DeviceState, devices: number | null, anyFeedOn: boolean): string {
  switch (state) {
    case 'checking':
      return '正在检查本设备的推送状态…';
    case 'needs-install':
      return '本设备需先添加到主屏幕，才能接收更新推送';
    case 'unsupported':
      return '本设备的浏览器不支持更新推送';
    case 'off':
      return anyFeedOn
        ? '本设备不接收更新推送 · 已开启的订阅源不会推送到这里'
        : '本设备不接收更新推送';
    case 'on':
      return devices && devices > 1
        ? `本设备正在接收更新推送 · 共 ${devices} 台设备`
        : '本设备正在接收更新推送';
  }
}

interface FeedRowProps {
  feed: ReadonlySignal<Feed>;
  isMobile: ReadonlySignal<boolean>;
  expanded: MaybeReactive<boolean>;
  onToggleExpand: () => void;
  onDelete: (feedId: string) => Promise<void>;
  onUpdate: (feedId: string, patch: FeedPatch) => Promise<void>;
  onTogglePush: (feed: Feed, next: boolean) => Promise<void>;
  pushBusy: MaybeReactive<boolean>;
  pushError: MaybeReactive<string | null>;
}

function FeedRow(
  {
    feed,
    isMobile,
    expanded,
    onToggleExpand,
    onDelete,
    onUpdate,
    onTogglePush,
    pushBusy,
    pushError,
  }: FeedRowProps,
  ctx: Context,
) {
  const editing = signal(false);
  const name = signal(feed.peek().name);
  const url = signal(feed.peek().url);
  const error = signal('');
  const saving = signal(false);
  const archiving = signal(false);
  const copied = signal(false);
  const confirmingDelete = signal(false);
  const isArchived = computed(() => feed.get().archived === true);
  let disarmTimer: ReturnType<typeof setTimeout> | null = null;
  let copiedTimer: ReturnType<typeof setTimeout> | null = null;

  ctx.watch(
    () => feed.get().name,
    (v) => name.set(v),
  );
  ctx.watch(
    () => feed.get().url,
    (v) => url.set(v),
  );

  const disarm = () => {
    if (disarmTimer) clearTimeout(disarmTimer);
    disarmTimer = null;
    confirmingDelete.set(false);
  };

  ctx.watch(
    () => Boolean(read(expanded)),
    (exp) => {
      if (!exp) disarm();
    },
  );

  ctx.defer(() => {
    if (disarmTimer) clearTimeout(disarmTimer);
    if (copiedTimer) clearTimeout(copiedTimer);
  });

  const handleCopy = () => {
    const done = () => {
      copied.set(true);
      if (copiedTimer) clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => copied.set(false), 1500);
    };
    const feedUrl = feed.peek().url;
    if (navigator.clipboard) {
      navigator.clipboard
        .writeText(feedUrl)
        .then(done)
        .catch(() => fallbackCopy(feedUrl, done));
    } else {
      fallbackCopy(feedUrl, done);
    }
  };

  const handleDelete = () => {
    if (!confirmingDelete.peek()) {
      confirmingDelete.set(true);
      disarmTimer = setTimeout(() => confirmingDelete.set(false), 3000);
      return;
    }
    disarm();
    void onDelete(feed.peek().id);
  };

  const handleSave = async () => {
    const cur = feed.peek();
    const nextName = name.peek().trim();
    const nextURL = url.peek().trim();
    if (!nextName || (!cur.archived && !nextURL)) return;
    const patch: FeedPatch = {};
    if (nextName !== cur.name) patch.name = nextName;
    if (!cur.archived && nextURL !== cur.url) patch.url = nextURL;
    if (Object.keys(patch).length === 0) {
      editing.set(false);
      return;
    }
    saving.set(true);
    error.set('');
    try {
      await onUpdate(cur.id, patch);
      editing.set(false);
    } catch (e) {
      error.set((e as Error).message || '保存失败');
    } finally {
      saving.set(false);
    }
  };

  const handleCancel = () => {
    const cur = feed.peek();
    name.set(cur.name);
    url.set(cur.url);
    error.set('');
    editing.set(false);
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') void handleSave();
    if (e.key === 'Escape') handleCancel();
  };

  const handleToggleArchive = async () => {
    if (archiving.peek()) return;
    archiving.set(true);
    try {
      const cur = feed.peek();
      await onUpdate(cur.id, { archived: !cur.archived });
    } finally {
      archiving.set(false);
    }
  };

  const inputStyle = {
    fontSize: 'var(--text-md)',
    padding: '4px 8px',
    background: 'var(--bg)',
    border: '1px solid var(--accent)',
    borderRadius: 'var(--radius-sm)',
    color: 'var(--text-primary)',
    outline: 'none',
    fontFamily: 'var(--font-ui)',
  };

  return (
    <>
      {() => {
        if (editing.get()) {
          return (
            <div
              style={() => ({
                display: 'flex',
                flexDirection: 'column',
                padding: isMobile.get() ? '8px 10px' : '8px 20px',
                borderRadius: 'var(--radius-md)',
                gap: '6px',
                background: 'var(--bg-hover)',
              })}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                  <FeedIcon url={() => feed.get().url} />
                </span>
                <input
                  value={name}
                  onInput={(e) => name.set((e.currentTarget as HTMLInputElement).value)}
                  onKeyDown={handleKeyDown}
                  placeholder="名称"
                  autoFocus
                  style={{ ...inputStyle, flex: 1, minWidth: 0 }}
                />
                <button
                  onClick={() => void handleSave()}
                  disabled={() => saving.get() || !name.get().trim() || !url.get().trim()}
                  title="保存"
                  style={() => {
                    const size = isMobile.get() ? '32px' : '26px';
                    return {
                      width: size,
                      height: size,
                      borderRadius: 'var(--radius-sm)',
                      flexShrink: 0,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      background: saving.get() ? 'var(--bg-selected)' : 'var(--accent)',
                      color: '#fff',
                      border: 'none',
                      cursor: saving.get() ? 'default' : 'pointer',
                    };
                  }}
                >
                  <Icon icon={Check} size={12} />
                </button>
                <button
                  onClick={handleCancel}
                  title="取消"
                  style={() => {
                    const size = isMobile.get() ? '32px' : '26px';
                    return {
                      width: size,
                      height: size,
                      borderRadius: 'var(--radius-sm)',
                      flexShrink: 0,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      background: 'var(--bg-selected)',
                      color: 'var(--text-secondary)',
                      border: 'none',
                      cursor: 'pointer',
                    };
                  }}
                >
                  <Icon icon={X} size={12} />
                </button>
              </div>
              <input
                value={url}
                onInput={(e) => url.set((e.currentTarget as HTMLInputElement).value)}
                onKeyDown={handleKeyDown}
                disabled={() => !!feed.get().archived}
                title={() =>
                  feed.get().archived ? '已归档的订阅源不能修改地址，请先取消归档' : ''
                }
                placeholder="订阅地址"
                spellcheck={false}
                autocapitalize="off"
                autocorrect="off"
                style={() => {
                  const arch = !!feed.get().archived;
                  return {
                    ...inputStyle,
                    marginLeft: '24px',
                    fontSize: 'var(--text-sm)',
                    color: arch ? 'var(--text-tertiary)' : 'var(--text-secondary)',
                    borderColor: arch ? 'var(--border)' : 'var(--accent)',
                    opacity: arch ? 0.7 : 1,
                  };
                }}
              />
              {() =>
                error.get() ? (
                  <p
                    style={{
                      margin: '0 0 2px 24px',
                      fontSize: 'var(--text-sm)',
                      color: 'var(--red)',
                      lineHeight: 1.5,
                    }}
                  >
                    {error}
                  </p>
                ) : null
              }
            </div>
          );
        }

        return (
          <div
            onMouseLeave={disarm}
            className="hover-bg"
            style={() => {
              const mobile = isMobile.get();
              const exp = Boolean(read(expanded));
              const arch = feed.get().archived === true;
              return {
                display: 'flex',
                alignItems: 'center',
                flexWrap: 'wrap',
                padding: '10px 8px',
                borderRadius: 'var(--radius-md)',
                gap: mobile ? '8px' : '12px',
                background: mobile && exp ? 'var(--bg-hover)' : undefined,
                opacity: arch ? 0.65 : 1,
                transition: 'background 0.12s',
              };
            }}
          >
            <span
              onClick={() => {
                if (isMobile.peek()) onToggleExpand();
              }}
              style={() => {
                const mobile = isMobile.get();
                return {
                  flex: 1,
                  minWidth: 0,
                  display: 'flex',
                  alignItems: 'center',
                  gap: mobile ? '8px' : '12px',
                  cursor: mobile ? 'pointer' : undefined,
                };
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                <FeedIcon url={() => feed.get().url} />
              </span>
              <span
                style={() => ({
                  flex: 1,
                  minWidth: 0,
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: isMobile.get() ? '6px' : '8px',
                })}
              >
                <span
                  style={() => ({
                    fontSize: 'var(--text-lg)',
                    fontWeight: 'var(--weight-medium)',
                    color: feed.get().archived ? 'var(--text-secondary)' : 'var(--text-primary)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    minWidth: 0,
                  })}
                >
                  {() => feed.get().name}
                </span>
                {() => {
                  const ts = feed.get().latest_article_at;
                  if (!ts) return null;
                  return (
                    <time
                      dateTime={new Date(ts).toISOString()}
                      title={`最新文章发布时间：${new Date(ts).toLocaleString('zh-CN')}`}
                      style={{
                        fontSize: 'var(--text-sm)',
                        color: 'var(--text-secondary)',
                        flexShrink: 0,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {formatFeedArticleDate(ts)}
                    </time>
                  );
                }}
              </span>
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
              {() => {
                if (isArchived.get()) return null;
                return (
                  <ActionBtn
                    onClick={() => {
                      if (!read(pushBusy)) {
                        const cur = feed.peek();
                        void onTogglePush(cur, cur.push_enabled !== true);
                      }
                    }}
                    title={() =>
                      feed.get().push_enabled === true ? '关闭更新推送' : '开启更新推送'
                    }
                    color={() =>
                      feed.get().push_enabled === true ? 'var(--accent)' : 'var(--text-secondary)'
                    }
                    hoverColor="var(--accent)"
                    isMobile={isMobile}
                  >
                    {() =>
                      feed.get().push_enabled === true ? (
                        <Icon icon={Bell} size={15} strokeWidth={1.75} />
                      ) : (
                        <Icon icon={BellOff} size={15} strokeWidth={1.75} />
                      )
                    }
                  </ActionBtn>
                );
              }}
              {() =>
                isMobile.get() ? (
                  <ActionBtn
                    onClick={onToggleExpand}
                    title="更多操作"
                    ariaExpanded={expanded}
                    color={() => (read(expanded) ? 'var(--text-primary)' : 'var(--text-secondary)')}
                    hoverColor="var(--text-primary)"
                    isMobile={isMobile}
                    armed={expanded}
                  >
                    <Icon icon={MoreHorizontal} size={15} strokeWidth={1.75} />
                  </ActionBtn>
                ) : (
                  <>
                    <ActionBtn
                      onClick={handleCopy}
                      title={() => (copied.get() ? '已复制' : '复制链接')}
                      color={() => (copied.get() ? 'var(--accent)' : 'var(--text-secondary)')}
                      hoverColor="var(--accent)"
                      isMobile={isMobile}
                    >
                      {() =>
                        copied.get() ? (
                          <Icon icon={CopyCheck} size={15} strokeWidth={1.75} />
                        ) : (
                          <Icon icon={Copy} size={15} strokeWidth={1.75} />
                        )
                      }
                    </ActionBtn>
                    <ActionBtn
                      onClick={() => editing.set(true)}
                      title="编辑"
                      color="var(--text-secondary)"
                      hoverColor="var(--accent)"
                      isMobile={isMobile}
                    >
                      <Icon icon={Pencil} size={15} strokeWidth={1.75} />
                    </ActionBtn>
                    <ActionBtn
                      onClick={() => void handleToggleArchive()}
                      title={() =>
                        feed.get().archived ? '取消归档' : '归档（停止更新，保留历史）'
                      }
                      color={() =>
                        feed.get().archived ? 'var(--accent)' : 'var(--text-secondary)'
                      }
                      hoverColor="var(--accent)"
                      isMobile={isMobile}
                    >
                      {() =>
                        feed.get().archived ? (
                          <Icon icon={ArchiveRestore} size={15} strokeWidth={1.75} />
                        ) : (
                          <Icon icon={Archive} size={15} strokeWidth={1.75} />
                        )
                      }
                    </ActionBtn>
                    <ActionBtn
                      onClick={handleDelete}
                      title={() => (confirmingDelete.get() ? '再点一次确认删除' : '删除')}
                      color={() =>
                        confirmingDelete.get() ? 'var(--red)' : 'var(--text-secondary)'
                      }
                      hoverColor="var(--red)"
                      isMobile={isMobile}
                      armed={confirmingDelete}
                    >
                      {() =>
                        confirmingDelete.get() ? (
                          <Icon icon={Check} size={15} strokeWidth={1.75} />
                        ) : (
                          <Icon icon={Trash2} size={15} strokeWidth={1.75} />
                        )
                      }
                    </ActionBtn>
                  </>
                )
              }
            </div>
            {() =>
              isMobile.get() && read(expanded) ? (
                <div
                  style={{
                    flexBasis: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '6px',
                    paddingLeft: '24px',
                    paddingTop: '2px',
                  }}
                >
                  <MobileActionBtn
                    onClick={handleCopy}
                    title={() => (copied.get() ? '已复制' : '复制链接')}
                    color={() => (copied.get() ? 'var(--accent)' : 'var(--text-secondary)')}
                  >
                    {() =>
                      copied.get() ? (
                        <Icon icon={CopyCheck} size={14} strokeWidth={1.75} />
                      ) : (
                        <Icon icon={Copy} size={14} strokeWidth={1.75} />
                      )
                    }
                    <span>{() => (copied.get() ? '已复制' : '复制')}</span>
                  </MobileActionBtn>
                  <MobileActionBtn
                    onClick={() => {
                      onToggleExpand();
                      editing.set(true);
                    }}
                    title="编辑"
                    color="var(--text-secondary)"
                  >
                    <Icon icon={Pencil} size={14} strokeWidth={1.75} />
                    <span>编辑</span>
                  </MobileActionBtn>
                  <MobileActionBtn
                    onClick={() => void handleToggleArchive()}
                    title={() => (feed.get().archived ? '取消归档' : '归档（停止更新，保留历史）')}
                    color={() => (feed.get().archived ? 'var(--accent)' : 'var(--text-secondary)')}
                  >
                    {() =>
                      feed.get().archived ? (
                        <Icon icon={ArchiveRestore} size={14} strokeWidth={1.75} />
                      ) : (
                        <Icon icon={Archive} size={14} strokeWidth={1.75} />
                      )
                    }
                    <span>{() => (feed.get().archived ? '恢复' : '归档')}</span>
                  </MobileActionBtn>
                  <MobileActionBtn
                    onClick={handleDelete}
                    title={() => (confirmingDelete.get() ? '再点一次确认删除' : '删除')}
                    color={() => (confirmingDelete.get() ? 'var(--red)' : 'var(--text-secondary)')}
                    armed={confirmingDelete}
                  >
                    {() =>
                      confirmingDelete.get() ? (
                        <Icon icon={Check} size={14} strokeWidth={1.75} />
                      ) : (
                        <Icon icon={Trash2} size={14} strokeWidth={1.75} />
                      )
                    }
                    <span>{() => (confirmingDelete.get() ? '确认删除' : '删除')}</span>
                  </MobileActionBtn>
                </div>
              ) : null
            }
            {() => {
              const err = read(pushError);
              return err ? (
                <p
                  style={{
                    flexBasis: '100%',
                    margin: '2px 0 0 24px',
                    fontSize: 'var(--text-sm)',
                    color: 'var(--red)',
                    lineHeight: 1.5,
                  }}
                >
                  {err}
                </p>
              ) : null;
            }}
          </div>
        );
      }}
    </>
  );
}

interface ActionBtnProps {
  onClick: () => void;
  title: MaybeReactive<string>;
  ariaExpanded?: MaybeReactive<boolean>;
  color: MaybeReactive<string>;
  hoverColor: string;
  isMobile?: MaybeReactive<boolean>;
  armed?: MaybeReactive<boolean>;
  children?: ChildValue;
}

function ActionBtn({
  onClick,
  title,
  ariaExpanded,
  color,
  hoverColor,
  isMobile,
  armed,
  children,
}: ActionBtnProps) {
  return (
    <button
      onClick={onClick}
      title={() => read(title)}
      aria-label={() => read(title)}
      aria-expanded={ariaExpanded !== undefined ? () => Boolean(read(ariaExpanded)) : undefined}
      style={() => {
        const size = read(isMobile) ? '34px' : '24px';
        return {
          width: size,
          height: size,
          borderRadius: 'var(--radius-xs)',
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: read(color),
          background: read(armed) ? 'var(--bg-selected)' : 'none',
          border: 'none',
          cursor: 'pointer',
          transition: 'color 0.12s, background 0.12s',
          '--hover-color': hoverColor,
        };
      }}
      className="hover-action"
    >
      {children}
    </button>
  );
}

interface MobileActionBtnProps {
  onClick: () => void;
  title: MaybeReactive<string>;
  color: MaybeReactive<string>;
  armed?: MaybeReactive<boolean>;
  children?: ChildValue;
}

function MobileActionBtn({ onClick, title, color, armed, children }: MobileActionBtnProps) {
  return (
    <button
      onClick={onClick}
      title={() => read(title)}
      style={() => {
        const isArmed = Boolean(read(armed));
        return {
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px',
          padding: '6px 10px',
          borderRadius: 'var(--radius-sm)',
          fontSize: 'var(--text-sm)',
          fontWeight: 'var(--weight-medium)',
          color: read(color),
          background: isArmed ? 'var(--bg-selected)' : 'var(--bg-reader)',
          border: isArmed ? '1px solid var(--red)' : '1px solid var(--border-light)',
          cursor: 'pointer',
          whiteSpace: 'nowrap',
        };
      }}
    >
      {children}
    </button>
  );
}
