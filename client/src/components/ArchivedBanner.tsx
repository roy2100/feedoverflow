import { Archive } from 'lucide-react';
import { useState } from 'react';

interface ArchivedBannerProps {
  onUnarchive: () => Promise<void>;
}

// Read-only notice pinned above an archived feed's article list (via ArticleList's
// topSlot), mirroring GitHub's archived-repository banner with a one-click restore.
export default function ArchivedBanner({ onUnarchive }: ArchivedBannerProps) {
  const [busy, setBusy] = useState(false);

  const handleClick = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onUnarchive();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '8px 16px',
        background: 'var(--bg-panel)',
        borderBottom: '1px solid var(--border-light)',
        fontSize: 'var(--text-sm)',
        color: 'var(--text-secondary)',
        flexShrink: 0,
      }}
    >
      <Archive size={13} style={{ color: 'var(--text-tertiary)', flexShrink: 0 }} />
      <span style={{ flex: 1, minWidth: 0 }}>已归档 · 不再自动更新，历史文章仍可查看与搜索</span>
      <button
        type="button"
        onClick={handleClick}
        disabled={busy}
        style={{
          padding: '2px 8px',
          borderRadius: 'var(--radius-sm)',
          fontSize: 'var(--text-xs)',
          fontWeight: 'var(--weight-medium)',
          background: 'none',
          color: 'var(--accent)',
          border: '1px solid var(--border)',
          cursor: busy ? 'default' : 'pointer',
          opacity: busy ? 0.6 : 1,
          whiteSpace: 'nowrap',
          flexShrink: 0,
        }}
      >
        取消归档
      </button>
    </div>
  );
}
