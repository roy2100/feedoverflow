import { Archive } from 'lucide';
import { signal, type Context } from 'underreact';
import { Icon } from 'underreact/x/icon';

interface ArchivedBannerProps {
  onUnarchive: () => Promise<void>;
}

// Read-only notice pinned above an archived feed's article list (via ArticleList's
// topSlot), mirroring GitHub's archived-repository banner with a one-click restore.
export default function ArchivedBanner({ onUnarchive }: ArchivedBannerProps, _ctx: Context) {
  const busy = signal(false);

  const handleClick = async () => {
    if (busy.peek()) return;
    busy.set(true);
    try {
      await onUnarchive();
    } finally {
      busy.set(false);
    }
  };

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        padding: '8px 16px',
        background: 'var(--bg-panel)',
        borderBottom: '1px solid var(--border-light)',
        fontSize: 'var(--text-sm)',
        color: 'var(--text-secondary)',
        flexShrink: 0,
      }}
    >
      <Icon icon={Archive} size={13} style={{ color: 'var(--text-tertiary)', flexShrink: 0 }} />
      <span style={{ flex: 1, minWidth: 0 }}>已归档 · 不再自动更新，历史文章仍可查看与搜索</span>
      <button
        type="button"
        onClick={handleClick}
        disabled={busy}
        style={() => ({
          padding: '2px 8px',
          borderRadius: 'var(--radius-sm)',
          fontSize: 'var(--text-xs)',
          fontWeight: 'var(--weight-medium)',
          background: 'none',
          color: 'var(--accent)',
          border: '1px solid var(--border)',
          cursor: busy.get() ? 'default' : 'pointer',
          opacity: busy.get() ? 0.6 : 1,
          whiteSpace: 'nowrap',
          flexShrink: 0,
        })}
      >
        取消归档
      </button>
    </div>
  );
}
