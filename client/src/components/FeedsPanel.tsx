import {
  X,
  Check,
  Trash2,
  Pencil,
  Rss,
  Copy,
  CopyCheck,
  Bell,
  BellOff,
  Plus,
  Download,
  Archive,
  ArchiveRestore,
  MoreHorizontal,
} from 'lucide-react';
import { useState, useEffect, useRef, type CSSProperties } from 'react';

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
  // Compare local calendar dates without treating a DST day as exactly 24 hours.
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

function FeedIcon({ url }: { url: string }) {
  const [failed, setFailed] = useState(false);
  const domain = faviconDomain(url);
  if (failed || !domain)
    return <Rss size={15} strokeWidth={1.75} style={{ color: 'var(--text-tertiary)' }} />;
  return (
    <img
      src={`/api/favicon?domain=${domain}`}
      alt=""
      width={16}
      height={16}
      style={{ borderRadius: 'var(--radius-xs)', objectFit: 'contain', flexShrink: 0 }}
      onError={() => setFailed(true)}
    />
  );
}

// Whether *this* device receives pushes — distinct from any feed's push_enabled,
// which is global. A device that never subscribed (a second browser, or the same
// phone after reinstalling the PWA) sees every bell as on and receives nothing;
// without this row there would be no way to notice, let alone fix it.
type DeviceState = 'checking' | 'unsupported' | 'needs-install' | 'on' | 'off';

interface FeedsPanelProps {
  feeds: Feed[];
  onDelete: (feedId: string) => Promise<void>;
  onUpdate: (feedId: string, patch: FeedPatch) => Promise<void>;
  /** Opens the add sub-view of this same tab — see ManageModal. */
  onAdd: () => void;
}

// The 订阅源 tab of ManageModal. The shell owns the frame, the title and the
// close button; this is only the body.
export default function FeedsPanel({ feeds, onDelete, onUpdate, onAdd }: FeedsPanelProps) {
  const isMobile = useIsMobile();
  // Only one row can be mid-toggle or showing a push error at a time.
  const [pushBusy, setPushBusy] = useState<string | null>(null);
  const [pushError, setPushError] = useState<{ feedId: string; message: string } | null>(null);
  // Mobile rows collapse secondary actions behind a per-row toggle so the feed
  // title is not crushed to a single character on narrow screens.
  const [expandedFeedId, setExpandedFeedId] = useState<string | null>(null);
  const [device, setDevice] = useState<DeviceState>('checking');
  const [devices, setDevices] = useState<number | null>(null);
  const [deviceBusy, setDeviceBusy] = useState(false);
  const [deviceError, setDeviceError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');

  const refreshDevice = async () => {
    const blocker = pushBlocker();
    if (blocker) {
      setDevice(blocker);
      return;
    }
    const sub = await currentSubscription();
    setDevice(sub ? 'on' : 'off');
    // Only ask once this device is registered: the count endpoint also mints the
    // VAPID keypair, and opening this modal shouldn't do that on its own.
    setDevices(sub ? await deviceCount() : null);
  };

  useEffect(() => {
    void refreshDevice();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleToggleDevice = async () => {
    setDeviceError('');
    setDeviceBusy(true);
    try {
      if (device === 'on') await unsubscribeDevice();
      else await ensureSubscribed();
      await refreshDevice();
    } catch (e) {
      setDeviceError((e as Error).message || '操作失败');
    } finally {
      setDeviceBusy(false);
    }
  };

  // A feed's bell is global state — it says this source is worth a notification,
  // not that this particular device wants one. Enabling still registers the
  // device as a convenience (so the common single-device case is one click), but
  // disabling never deregisters: that would let one device silently cut off every
  // other. Deregistering is the device control's job, above the list.
  const handleTogglePush = async (feed: Feed, next: boolean) => {
    setPushError(null);
    setPushBusy(feed.id);
    try {
      if (next) {
        await ensureSubscribed();
        await refreshDevice();
      }
      await onUpdate(feed.id, { push_enabled: next });
    } catch (e) {
      setPushError({ feedId: feed.id, message: (e as Error).message || '开启推送失败' });
    } finally {
      setPushBusy(null);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    setExportError('');
    try {
      await downloadOPML();
    } catch (e) {
      setExportError((e as Error).message || '导出失败');
    } finally {
      setExporting(false);
    }
  };

  const activeFeeds = feeds.filter((f) => !f.archived);
  const archivedFeeds = feeds.filter((f) => f.archived);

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
          gap: 8,
          flexShrink: 0,
          flexWrap: 'wrap',
        }}
      >
        {device === 'on' ? (
          <Bell size={16} strokeWidth={1.75} style={{ color: 'var(--accent)', flexShrink: 0 }} />
        ) : (
          <BellOff
            size={16}
            strokeWidth={1.75}
            style={{ color: 'var(--text-tertiary)', flexShrink: 0 }}
          />
        )}
        <span
          style={{
            fontSize: 'var(--text-md)',
            color: 'var(--text-secondary)',
            flex: 1,
            minWidth: 0,
          }}
        >
          {deviceLabel(
            device,
            devices,
            activeFeeds.some((f) => f.push_enabled),
          )}
        </span>
        {(device === 'on' || device === 'off') && (
          <button
            onClick={handleToggleDevice}
            disabled={deviceBusy}
            style={{
              padding: '4px 10px',
              borderRadius: 'var(--radius-md)',
              fontSize: 'var(--text-sm)',
              fontWeight: 'var(--weight-medium)',
              background: device === 'on' ? 'none' : 'var(--accent)',
              color: device === 'on' ? 'var(--text-secondary)' : '#fff',
              border: 'none',
              cursor: deviceBusy ? 'default' : 'pointer',
              opacity: deviceBusy ? 0.6 : 1,
              whiteSpace: 'nowrap',
              transition: 'background 0.12s',
            }}
            className={device === 'on' ? 'hover-bg' : undefined}
          >
            {device === 'on' ? '不再接收' : '在本设备接收'}
          </button>
        )}
        {deviceError && (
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
        )}
      </div>

      {/* Feed list */}
      <div style={{ overflowY: 'auto', flex: 1, padding: isMobile ? '8px 12px' : '8px 16px' }}>
        {feeds.length === 0 ? (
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
        ) : (
          <>
            {activeFeeds.map((feed) => (
              <FeedRow
                key={feed.id}
                feed={feed}
                isMobile={isMobile}
                expanded={expandedFeedId === feed.id}
                onToggleExpand={() => setExpandedFeedId((id) => (id === feed.id ? null : feed.id))}
                onDelete={onDelete}
                onUpdate={onUpdate}
                onTogglePush={handleTogglePush}
                pushBusy={pushBusy === feed.id}
                pushError={pushError?.feedId === feed.id ? pushError.message : null}
              />
            ))}
            {archivedFeeds.length > 0 && (
              <>
                <div
                  style={{
                    marginTop: activeFeeds.length > 0 ? 8 : 0,
                    padding: '10px 8px 4px',
                    borderTop: activeFeeds.length > 0 ? '1px solid var(--border-light)' : 'none',
                    fontSize: 'var(--text-sm)',
                    fontWeight: 'var(--weight-medium)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  已归档 ({archivedFeeds.length})
                </div>
                {archivedFeeds.map((feed) => (
                  <FeedRow
                    key={feed.id}
                    feed={feed}
                    isMobile={isMobile}
                    expanded={expandedFeedId === feed.id}
                    onToggleExpand={() =>
                      setExpandedFeedId((id) => (id === feed.id ? null : feed.id))
                    }
                    onDelete={onDelete}
                    onUpdate={onUpdate}
                    onTogglePush={handleTogglePush}
                    pushBusy={pushBusy === feed.id}
                    pushError={pushError?.feedId === feed.id ? pushError.message : null}
                  />
                ))}
              </>
            )}
          </>
        )}
      </div>

      {/* Same footer button as the 合集 tab: each tab can create its own kind, so
          the toolbar's + is a shortcut into this view rather than the only door. */}
      <div
        style={{
          padding: '16px 24px',
          borderTop: '1px solid var(--border-light)',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          flexWrap: 'wrap',
        }}
      >
        <button
          onClick={onAdd}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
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
          <Plus size={14} strokeWidth={1.75} /> 添加订阅源
        </button>
        {activeFeeds.length > 0 && (
          <button
            onClick={handleExport}
            disabled={exporting}
            title="下载当前活跃订阅列表的 OPML 文件"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              padding: '8px 16px',
              borderRadius: 'var(--radius-md)',
              fontSize: 'var(--text-md)',
              fontWeight: 'var(--weight-medium)',
              background: 'var(--bg-reader)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border)',
              cursor: exporting ? 'default' : 'pointer',
              opacity: exporting ? 0.6 : 1,
              transition: 'background 0.12s',
            }}
            className="hover-bg"
          >
            <Download size={14} strokeWidth={1.75} /> 导出 OPML
          </button>
        )}
        {exportError && (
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
        )}
      </div>
    </>
  );
}

// Fetch → blob → <a download>, rather than a plain link to the endpoint: a
// navigation, even to an attachment, leaves an iOS standalone PWA's webview, and
// the reader already avoids exactly that for feed links. A fetch also lets a
// failure (session expired, server down) show a message instead of a raw page.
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
  // Revoke after the click has had a chance to start the download.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// Every string names 更新推送 explicitly — the same term the bells' tooltips use.
// "接收中" alone has no object, and the surrounding context (a tab listing 订阅源)
// supplies the wrong one: it reads as receiving *articles*. The row is
// also the only place the concept is stated in plain sight, since the tooltips
// below need a hover to appear.
function deviceLabel(state: DeviceState, devices: number | null, anyFeedOn: boolean): string {
  switch (state) {
    case 'checking':
      return '正在检查本设备的推送状态…';
    case 'needs-install':
      return '本设备需先添加到主屏幕，才能接收更新推送';
    case 'unsupported':
      return '本设备的浏览器不支持更新推送';
    case 'off':
      // Spell out the trap only when the user is actually in it: a bell is on
      // (global) while this device receives nothing. With no feed enabled the
      // clause would just be noise.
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
  feed: Feed;
  isMobile: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
  onDelete: (feedId: string) => Promise<void>;
  onUpdate: (feedId: string, patch: FeedPatch) => Promise<void>;
  onTogglePush: (feed: Feed, next: boolean) => Promise<void>;
  pushBusy: boolean;
  pushError: string | null;
}

function FeedRow({
  feed,
  isMobile,
  expanded,
  onToggleExpand,
  onDelete,
  onUpdate,
  onTogglePush,
  pushBusy,
  pushError,
}: FeedRowProps) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(feed.name);
  const [url, setUrl] = useState(feed.url);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [copied, setCopied] = useState(false);
  // Deleting a feed also purges its non-starred articles, so it is two-step:
  // the first click arms, the second commits. 删除 sits next to 编辑, so a
  // single misclick should not be able to destroy anything.
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const disarmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleCopy = () => {
    const done = () => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    };
    if (navigator.clipboard) {
      navigator.clipboard
        .writeText(feed.url)
        .then(done)
        .catch(() => fallbackCopy(feed.url, done));
    } else {
      fallbackCopy(feed.url, done);
    }
  };

  useEffect(() => {
    setName(feed.name);
  }, [feed.name]);

  useEffect(() => {
    setUrl(feed.url);
  }, [feed.url]);

  // Never leave a row armed: an unattended armed delete is exactly the state
  // where the next stray click destroys something.
  const disarm = () => {
    if (disarmTimer.current) clearTimeout(disarmTimer.current);
    disarmTimer.current = null;
    setConfirmingDelete(false);
  };

  const handleDelete = () => {
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      disarmTimer.current = setTimeout(() => setConfirmingDelete(false), 3000);
      return;
    }
    disarm();
    void onDelete(feed.id);
  };

  useEffect(() => {
    if (!expanded) disarm();
  }, [expanded]);

  useEffect(
    () => () => {
      if (disarmTimer.current) clearTimeout(disarmTimer.current);
    },
    [],
  );

  // Only changed fields are sent. An unchanged url would settle as a no-op
  // server-side anyway, but sending it makes every rename look like a source
  // switch in the logs, and push_enabled must never ride along either way.
  const handleSave = async () => {
    const nextName = name.trim();
    const nextURL = url.trim();
    if (!nextName || (!feed.archived && !nextURL)) return;
    const patch: FeedPatch = {};
    if (nextName !== feed.name) patch.name = nextName;
    if (!feed.archived && nextURL !== feed.url) patch.url = nextURL;
    if (Object.keys(patch).length === 0) {
      setEditing(false);
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onUpdate(feed.id, patch);
      setEditing(false);
    } catch (e) {
      // Stay in the editor: the rejected address is still in the box, which is
      // the only place it can be corrected.
      setError((e as Error).message || '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    setName(feed.name);
    setUrl(feed.url);
    setError('');
    setEditing(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') handleSave();
    if (e.key === 'Escape') handleCancel();
  };

  const inputStyle: React.CSSProperties = {
    fontSize: 'var(--text-md)',
    padding: '4px 8px',
    background: 'var(--bg)',
    border: '1px solid var(--accent)',
    borderRadius: 'var(--radius-sm)',
    color: 'var(--text-primary)',
    outline: 'none',
    fontFamily: 'var(--font-ui)',
  };

  if (editing) {
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          padding: isMobile ? '8px 10px' : '8px 20px',
          borderRadius: 'var(--radius-md)',
          gap: 6,
          background: 'var(--bg-hover)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
            <FeedIcon url={feed.url} />
          </span>
          <input
            ref={nameRef}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="名称"
            autoFocus
            style={{ ...inputStyle, flex: 1, minWidth: 0 }}
          />
          <button
            onClick={handleSave}
            disabled={saving || !name.trim() || !url.trim()}
            title="保存"
            style={{
              width: isMobile ? 32 : 26,
              height: isMobile ? 32 : 26,
              borderRadius: 'var(--radius-sm)',
              flexShrink: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: saving ? 'var(--bg-selected)' : 'var(--accent)',
              color: '#fff',
              border: 'none',
              cursor: saving ? 'default' : 'pointer',
            }}
          >
            <Check size={12} />
          </button>
          <button
            onClick={handleCancel}
            title="取消"
            style={{
              width: isMobile ? 32 : 26,
              height: isMobile ? 32 : 26,
              borderRadius: 'var(--radius-sm)',
              flexShrink: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'var(--bg-selected)',
              color: 'var(--text-secondary)',
              border: 'none',
              cursor: 'pointer',
            }}
          >
            <X size={12} />
          </button>
        </div>
        {/* Editing the address is how a dead source is replaced without losing
            its articles — the feed keeps its id, so its history stays under it.
            Archived feeds lock the address until unarchived. */}
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={!!feed.archived}
          title={feed.archived ? '已归档的订阅源不能修改地址，请先取消归档' : undefined}
          placeholder="订阅地址"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          style={{
            ...inputStyle,
            marginLeft: 24,
            fontSize: 'var(--text-sm)',
            color: feed.archived ? 'var(--text-tertiary)' : 'var(--text-secondary)',
            borderColor: feed.archived ? 'var(--border)' : 'var(--accent)',
            opacity: feed.archived ? 0.7 : 1,
          }}
        />
        {error && (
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
        )}
      </div>
    );
  }

  const pushOn = feed.push_enabled === true;
  const archived = feed.archived === true;

  const handleToggleArchive = async () => {
    if (archiving) return;
    setArchiving(true);
    try {
      await onUpdate(feed.id, { archived: !archived });
    } finally {
      setArchiving(false);
    }
  };

  return (
    <div
      onMouseLeave={disarm}
      className="hover-bg"
      style={{
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        padding: '10px 8px',
        borderRadius: 'var(--radius-md)',
        gap: isMobile ? 8 : 12,
        background: isMobile && expanded ? 'var(--bg-hover)' : undefined,
        opacity: archived ? 0.65 : 1,
        transition: 'background 0.12s',
      }}
    >
      <span
        onClick={isMobile ? onToggleExpand : undefined}
        style={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          alignItems: 'center',
          gap: isMobile ? 8 : 12,
          cursor: isMobile ? 'pointer' : undefined,
        }}
      >
        <span
          style={{
            display: 'flex',
            alignItems: 'center',
            flexShrink: 0,
          }}
        >
          <FeedIcon url={feed.url} />
        </span>
        <span
          style={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            alignItems: 'baseline',
            gap: isMobile ? 6 : 8,
          }}
        >
          <span
            style={{
              fontSize: 'var(--text-lg)',
              fontWeight: 'var(--weight-medium)',
              color: archived ? 'var(--text-secondary)' : 'var(--text-primary)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              minWidth: 0,
            }}
          >
            {feed.name}
          </span>
          {feed.latest_article_at && (
            <time
              dateTime={new Date(feed.latest_article_at).toISOString()}
              title={`最新文章发布时间：${new Date(feed.latest_article_at).toLocaleString('zh-CN')}`}
              style={{
                fontSize: 'var(--text-sm)',
                color: 'var(--text-secondary)',
                flexShrink: 0,
                whiteSpace: 'nowrap',
              }}
            >
              {formatFeedArticleDate(feed.latest_article_at)}
            </time>
          )}
        </span>
      </span>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
        {!archived && (
          <ActionBtn
            onClick={() => {
              if (!pushBusy) void onTogglePush(feed, !pushOn);
            }}
            title={pushOn ? '关闭更新推送' : '开启更新推送'}
            color={pushOn ? 'var(--accent)' : 'var(--text-secondary)'}
            hoverColor="var(--accent)"
            isMobile={isMobile}
          >
            {pushOn ? (
              <Bell size={15} strokeWidth={1.75} />
            ) : (
              <BellOff size={15} strokeWidth={1.75} />
            )}
          </ActionBtn>
        )}
        {isMobile ? (
          <ActionBtn
            onClick={onToggleExpand}
            title="更多操作"
            ariaExpanded={expanded}
            color={expanded ? 'var(--text-primary)' : 'var(--text-secondary)'}
            hoverColor="var(--text-primary)"
            isMobile={isMobile}
            armed={expanded}
          >
            <MoreHorizontal size={15} strokeWidth={1.75} />
          </ActionBtn>
        ) : (
          <>
            <ActionBtn
              onClick={handleCopy}
              title={copied ? '已复制' : '复制链接'}
              color={copied ? 'var(--accent)' : 'var(--text-secondary)'}
              hoverColor="var(--accent)"
              isMobile={isMobile}
            >
              {copied ? (
                <CopyCheck size={15} strokeWidth={1.75} />
              ) : (
                <Copy size={15} strokeWidth={1.75} />
              )}
            </ActionBtn>
            <ActionBtn
              onClick={() => setEditing(true)}
              title="编辑"
              color="var(--text-secondary)"
              hoverColor="var(--accent)"
              isMobile={isMobile}
            >
              <Pencil size={15} strokeWidth={1.75} />
            </ActionBtn>
            <ActionBtn
              onClick={handleToggleArchive}
              title={archived ? '取消归档' : '归档（停止更新，保留历史）'}
              color={archived ? 'var(--accent)' : 'var(--text-secondary)'}
              hoverColor="var(--accent)"
              isMobile={isMobile}
            >
              {archived ? (
                <ArchiveRestore size={15} strokeWidth={1.75} />
              ) : (
                <Archive size={15} strokeWidth={1.75} />
              )}
            </ActionBtn>
            <ActionBtn
              onClick={handleDelete}
              title={confirmingDelete ? '再点一次确认删除' : '删除'}
              color={confirmingDelete ? 'var(--red)' : 'var(--text-secondary)'}
              hoverColor="var(--red)"
              isMobile={isMobile}
              armed={confirmingDelete}
            >
              {confirmingDelete ? (
                <Check size={15} strokeWidth={1.75} />
              ) : (
                <Trash2 size={15} strokeWidth={1.75} />
              )}
            </ActionBtn>
          </>
        )}
      </div>
      {isMobile && expanded && (
        <div
          style={{
            flexBasis: '100%',
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 6,
            paddingLeft: 24,
            paddingTop: 2,
          }}
        >
          <MobileActionBtn
            onClick={handleCopy}
            title={copied ? '已复制' : '复制链接'}
            color={copied ? 'var(--accent)' : 'var(--text-secondary)'}
          >
            {copied ? (
              <CopyCheck size={14} strokeWidth={1.75} />
            ) : (
              <Copy size={14} strokeWidth={1.75} />
            )}
            <span>{copied ? '已复制' : '复制'}</span>
          </MobileActionBtn>
          <MobileActionBtn
            onClick={() => {
              onToggleExpand();
              setEditing(true);
            }}
            title="编辑"
            color="var(--text-secondary)"
          >
            <Pencil size={14} strokeWidth={1.75} />
            <span>编辑</span>
          </MobileActionBtn>
          <MobileActionBtn
            onClick={handleToggleArchive}
            title={archived ? '取消归档' : '归档（停止更新，保留历史）'}
            color={archived ? 'var(--accent)' : 'var(--text-secondary)'}
          >
            {archived ? (
              <ArchiveRestore size={14} strokeWidth={1.75} />
            ) : (
              <Archive size={14} strokeWidth={1.75} />
            )}
            <span>{archived ? '恢复' : '归档'}</span>
          </MobileActionBtn>
          <MobileActionBtn
            onClick={handleDelete}
            title={confirmingDelete ? '再点一次确认删除' : '删除'}
            color={confirmingDelete ? 'var(--red)' : 'var(--text-secondary)'}
            armed={confirmingDelete}
          >
            {confirmingDelete ? (
              <Check size={14} strokeWidth={1.75} />
            ) : (
              <Trash2 size={14} strokeWidth={1.75} />
            )}
            <span>{confirmingDelete ? '确认删除' : '删除'}</span>
          </MobileActionBtn>
        </div>
      )}
      {pushError && (
        <p
          style={{
            flexBasis: '100%',
            margin: '2px 0 0 24px',
            fontSize: 'var(--text-sm)',
            color: 'var(--red)',
            lineHeight: 1.5,
          }}
        >
          {pushError}
        </p>
      )}
    </div>
  );
}

interface ActionBtnProps {
  onClick: () => void;
  title: string;
  ariaExpanded?: boolean;
  color: string;
  hoverColor: string;
  isMobile?: boolean;
  /** Armed buttons keep their highlight instead of fading back on mouse-out. */
  armed?: boolean;
  children: React.ReactNode;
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
      title={title}
      aria-label={title}
      aria-expanded={ariaExpanded}
      style={{
        // 24px is a fine mouse target and a poor finger one.
        width: isMobile ? 34 : 24,
        height: isMobile ? 34 : 24,
        borderRadius: 'var(--radius-xs)',
        flexShrink: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        color,
        background: armed ? 'var(--bg-selected)' : 'none',
        border: 'none',
        cursor: 'pointer',
        transition: 'color 0.12s, background 0.12s',
        ...({ '--hover-color': hoverColor } as CSSProperties),
      }}
      className="hover-action"
    >
      {children}
    </button>
  );
}

interface MobileActionBtnProps {
  onClick: () => void;
  title: string;
  color: string;
  armed?: boolean;
  children: React.ReactNode;
}

function MobileActionBtn({ onClick, title, color, armed, children }: MobileActionBtnProps) {
  return (
    <button
      onClick={onClick}
      title={title}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        padding: '6px 10px',
        borderRadius: 'var(--radius-sm)',
        fontSize: 'var(--text-sm)',
        fontWeight: 'var(--weight-medium)',
        color,
        background: armed ? 'var(--bg-selected)' : 'var(--bg-reader)',
        border: armed ? '1px solid var(--red)' : '1px solid var(--border-light)',
        cursor: 'pointer',
        whiteSpace: 'nowrap',
      }}
    >
      {children}
    </button>
  );
}
