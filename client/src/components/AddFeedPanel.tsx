import { Upload, CheckCircle, AlertCircle } from 'lucide-react';
import { useState, useEffect, useRef, forwardRef } from 'react';

import type { Feed } from '../types';

interface AddFeedPanelProps {
  /** Pre-filled feed URL (e.g. from Android share intent). */
  initialUrl?: string;
  onAdd: (input: { url: string }) => Promise<void>;
  onImport: (newFeeds: Feed[]) => void;
  /** Finished or cancelled — the shell decides whether that means back or close. */
  onDone: () => void;
}

// A sub-view of ManageModal's 订阅源 tab, not a modal of its own. Its own strip is
// two *ways to add one thing*; the shell's tab bar is two *things* — they are
// different axes, so they never share a row. The shell swaps its tabs for a title
// while this is open, which keeps exactly one strip on screen.
export default function AddFeedPanel({ initialUrl, onAdd, onImport, onDone }: AddFeedPanelProps) {
  const [tab, setTab] = useState<'manual' | 'opml'>('manual');

  useEffect(() => {
    if (initialUrl !== undefined) setTab('manual');
  }, [initialUrl]);

  return (
    <div style={{ overflowY: 'auto', flex: 1 }}>
      <div style={{ padding: '16px 20px 0' }}>
        <div
          style={{
            display: 'inline-flex',
            gap: 2,
            background: 'var(--bg-panel)',
            border: '1px solid var(--border-light)',
            borderRadius: 'var(--radius-md)',
            padding: 2,
          }}
        >
          {(
            [
              ['manual', '手动添加'],
              ['opml', '导入 OPML'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              style={{
                padding: '4px 12px',
                borderRadius: 'var(--radius-sm)',
                fontSize: 'var(--text-md)',
                fontWeight: 'var(--weight-medium)',
                background: tab === key ? 'var(--bg-reader)' : 'transparent',
                color: tab === key ? 'var(--text-primary)' : 'var(--text-tertiary)',
                border: tab === key ? '1px solid var(--border)' : '1px solid transparent',
                cursor: 'pointer',
                boxShadow: tab === key ? '0 1px 3px rgba(0,0,0,0.07)' : 'none',
                transition: 'all 0.15s',
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'manual' ? (
        <ManualTab initialUrl={initialUrl} onAdd={onAdd} onDone={onDone} />
      ) : (
        <OpmlTab onImport={onImport} onDone={onDone} />
      )}
    </div>
  );
}

// ── Manual Tab ────────────────────────────────────────────────────────────────
interface ManualTabProps {
  initialUrl?: string;
  onAdd: (input: { url: string }) => Promise<void>;
  onDone: () => void;
}

function ManualTab({ initialUrl, onAdd, onDone }: ManualTabProps) {
  const [url, setUrl] = useState(initialUrl ?? '');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const [rsshubBase, setRsshubBase] = useState('http://localhost:1200');
  const urlRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initialUrl !== undefined) setUrl(initialUrl);
  }, [initialUrl]);

  useEffect(() => {
    urlRef.current?.focus();
  }, []);
  useEffect(() => {
    fetch('/api/settings')
      .then((r) => r.json())
      .then((s) => {
        if (s.rsshub_base_url) setRsshubBase(s.rsshub_base_url);
      })
      .catch(() => {});
  }, []);

  const isRsshub = url.trim().startsWith('rsshub://');
  const resolvedPreview = isRsshub
    ? rsshubBase.replace(/\/$/, '') + '/' + url.trim().slice('rsshub://'.length)
    : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return;
    setAdding(true);
    setError('');
    try {
      await onAdd({ url: url.trim() });
      onDone();
    } catch (err) {
      setError((err as Error).message || '添加失败，请检查 URL 是否正确');
    } finally {
      setAdding(false);
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      <div style={{ padding: '16px 20px 20px' }}>
        <Field
          ref={urlRef}
          label="订阅地址"
          placeholder="https://example.com/feed.xml 或 rsshub://路由/路径"
          value={url}
          onChange={setUrl}
          required
        />
        {resolvedPreview && (
          <p
            style={{
              fontSize: 'var(--text-sm)',
              color: 'var(--text-tertiary)',
              marginTop: -8,
              marginBottom: 4,
              lineHeight: 1.5,
            }}
          >
            →{' '}
            <span style={{ color: 'var(--accent)', fontFamily: 'monospace' }}>
              {resolvedPreview}
            </span>
          </p>
        )}
        {!isRsshub && !error && (
          <p
            style={{
              fontSize: 'var(--text-sm)',
              color: 'var(--text-tertiary)',
              marginTop: -8,
              marginBottom: 4,
            }}
          >
            支持{' '}
            <code style={{ fontFamily: 'monospace', color: 'var(--text-secondary)' }}>
              rsshub://路由/路径
            </code>{' '}
            短路由格式
          </p>
        )}
        {error && (
          <p style={{ fontSize: 'var(--text-sm)', color: 'var(--red)', marginBottom: 4 }}>
            {error}
          </p>
        )}
      </div>
      <div
        style={{
          display: 'flex',
          gap: 8,
          justifyContent: 'flex-end',
          padding: '14px 20px',
          borderTop: '1px solid var(--border-light)',
        }}
      >
        <GhostBtn onClick={onDone}>取消</GhostBtn>
        <PrimaryBtn type="submit" disabled={adding || !url.trim()}>
          {adding ? '解析中…' : '添加'}
        </PrimaryBtn>
      </div>
    </form>
  );
}

// ── OPML Tab ──────────────────────────────────────────────────────────────────
interface OpmlTabProps {
  onImport: (newFeeds: Feed[]) => void;
  onDone: () => void;
}

interface ImportResult {
  imported: number;
  skipped: number;
  feeds: Feed[];
}

function OpmlTab({ onImport, onDone }: OpmlTabProps) {
  const [phase, setPhase] = useState<'idle' | 'importing' | 'done' | 'error'>('idle');
  const [dragOver, setDragOver] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [errMsg, setErrMsg] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const processFile = async (file: File) => {
    if (!file) return;
    setPhase('importing');
    try {
      const text = await file.text();
      const r = await fetch('/api/feeds/import-opml', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ opml: text }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Import failed');
      setResult(data);
      setPhase('done');
      onImport(data.feeds);
    } catch (err) {
      setErrMsg((err as Error).message);
      setPhase('error');
    }
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) processFile(file);
  };

  return (
    <div style={{ padding: '20px 20px 20px' }}>
      {phase === 'idle' || phase === 'importing' ? (
        <>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
            onClick={() => phase === 'idle' && inputRef.current?.click()}
            style={{
              border: `2px dashed ${dragOver ? 'var(--accent)' : 'var(--border)'}`,
              borderRadius: 'var(--radius-lg)',
              padding: '32px 20px',
              textAlign: 'center',
              cursor: phase === 'importing' ? 'default' : 'pointer',
              background: dragOver ? 'rgba(43,92,92,0.04)' : 'var(--bg)',
              transition: 'border-color 0.15s, background 0.15s',
              marginBottom: 16,
            }}
          >
            {phase === 'importing' ? (
              <>
                <span
                  style={{
                    width: 28,
                    height: 28,
                    border: '2px solid var(--border)',
                    borderTopColor: 'var(--accent)',
                    borderRadius: '50%',
                    display: 'inline-block',
                    animation: 'spin 0.8s linear infinite',
                    marginBottom: 10,
                  }}
                />
                <p
                  style={{ fontSize: 'var(--text-md)', color: 'var(--text-secondary)', margin: 0 }}
                >
                  解析中…
                </p>
              </>
            ) : (
              <>
                <Upload
                  size={28}
                  style={{
                    color: dragOver ? 'var(--accent)' : 'var(--text-tertiary)',
                    marginBottom: 10,
                  }}
                />
                <p
                  style={{
                    fontSize: 'var(--text-md)',
                    color: 'var(--text-primary)',
                    margin: '0 0 4px',
                    fontWeight: 'var(--weight-medium)',
                  }}
                >
                  拖拽 OPML 文件至此
                </p>
                <p
                  style={{
                    fontSize: 'var(--text-sm)',
                    color: 'var(--text-tertiary)',
                    margin: '0 0 14px',
                  }}
                >
                  支持 .opml 和 .xml 格式
                </p>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    inputRef.current?.click();
                  }}
                  style={{
                    fontSize: 'var(--text-md)',
                    color: 'var(--accent)',
                    padding: '6px 14px',
                    border: '1px solid var(--accent)',
                    borderRadius: 'var(--radius-sm)',
                    cursor: 'pointer',
                    background: 'none',
                    fontWeight: 'var(--weight-medium)',
                  }}
                >
                  选择文件
                </button>
              </>
            )}
          </div>
          <input
            ref={inputRef}
            type="file"
            accept=".opml,.xml"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) processFile(f);
              e.target.value = '';
            }}
          />
          <p
            style={{
              fontSize: 'var(--text-sm)',
              color: 'var(--text-tertiary)',
              margin: 0,
              lineHeight: 1.6,
            }}
          >
            OPML 是订阅源的通用导出格式，可从 Feedly、Reeder、NetNewsWire 等应用导出。
          </p>
        </>
      ) : phase === 'done' ? (
        <div style={{ textAlign: 'center', padding: '12px 0 8px' }}>
          <CheckCircle size={36} style={{ color: 'var(--accent)', marginBottom: 12 }} />
          <p
            style={{
              fontSize: 'var(--text-xl)',
              fontWeight: 'var(--weight-semibold)',
              color: 'var(--text-primary)',
              margin: '0 0 6px',
            }}
          >
            导入完成
          </p>
          <p
            style={{
              fontSize: 'var(--text-md)',
              color: 'var(--text-secondary)',
              margin: '0 0 4px',
            }}
          >
            成功导入 <strong>{result?.imported}</strong> 个订阅源
          </p>
          {result && result.skipped > 0 && (
            <p
              style={{
                fontSize: 'var(--text-sm)',
                color: 'var(--text-tertiary)',
                margin: '0 0 20px',
              }}
            >
              跳过 {result.skipped} 个重复项
            </p>
          )}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 20 }}>
            <GhostBtn
              onClick={() => {
                setPhase('idle');
                setResult(null);
              }}
            >
              再次导入
            </GhostBtn>
            <PrimaryBtn onClick={onDone}>完成</PrimaryBtn>
          </div>
        </div>
      ) : (
        <div style={{ textAlign: 'center', padding: '12px 0 8px' }}>
          <AlertCircle size={36} style={{ color: 'var(--red)', marginBottom: 12 }} />
          <p
            style={{
              fontSize: 'var(--text-xl)',
              fontWeight: 'var(--weight-semibold)',
              color: 'var(--text-primary)',
              margin: '0 0 6px',
            }}
          >
            解析失败
          </p>
          <p
            style={{
              fontSize: 'var(--text-sm)',
              color: 'var(--text-tertiary)',
              margin: '0 0 20px',
            }}
          >
            {errMsg}
          </p>
          <GhostBtn
            onClick={() => {
              setPhase('idle');
              setErrMsg('');
            }}
          >
            重试
          </GhostBtn>
        </div>
      )}
    </div>
  );
}

// ── Shared UI ─────────────────────────────────────────────────────────────────
interface FieldProps {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
}

const Field = forwardRef<HTMLInputElement, FieldProps>(function Field(
  { label, placeholder, value, onChange, required },
  ref,
) {
  return (
    <div style={{ marginBottom: 14 }}>
      <label
        style={{
          display: 'block',
          fontSize: 'var(--text-sm)',
          fontWeight: 'var(--weight-medium)',
          color: 'var(--text-secondary)',
          marginBottom: 4,
        }}
      >
        {label}
        {required && <span style={{ color: 'var(--accent)', marginLeft: 2 }}>*</span>}
      </label>
      <input
        ref={ref}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        required={required}
        style={{
          width: '100%',
          padding: '10px 12px',
          fontSize: 'var(--text-md)',
          background: 'var(--bg-reader)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-md)',
          color: 'var(--text-primary)',
          outline: 'none',
          transition: 'border-color 0.15s',
          boxSizing: 'border-box',
        }}
        onFocus={(e) => (e.target.style.borderColor = 'var(--accent)')}
        onBlur={(e) => (e.target.style.borderColor = 'var(--border)')}
      />
    </div>
  );
});

interface GhostBtnProps {
  onClick?: () => void;
  children: React.ReactNode;
}

function GhostBtn({ onClick, children }: GhostBtnProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        padding: '8px 16px',
        borderRadius: 'var(--radius-md)',
        fontSize: 'var(--text-md)',
        fontWeight: 'var(--weight-medium)',
        color: 'var(--text-secondary)',
        background: 'none',
        border: 'none',
        cursor: 'pointer',
        transition: 'background 0.12s, color 0.12s',
        fontFamily: 'inherit',
      }}
      className="hover-primary-bg"
    >
      {children}
    </button>
  );
}

interface PrimaryBtnProps {
  onClick?: () => void;
  type?: 'button' | 'submit';
  disabled?: boolean;
  children: React.ReactNode;
}

function PrimaryBtn({ onClick, type = 'button', disabled, children }: PrimaryBtnProps) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      style={{
        padding: '8px 20px',
        borderRadius: 'var(--radius-md)',
        fontSize: 'var(--text-md)',
        fontWeight: 'var(--weight-medium)',
        background: disabled ? 'var(--bg-selected)' : 'var(--accent)',
        color: disabled ? 'var(--text-tertiary)' : '#fff',
        border: 'none',
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.7 : 1,
        transition: 'background 0.15s',
        fontFamily: 'inherit',
      }}
    >
      {children}
    </button>
  );
}
