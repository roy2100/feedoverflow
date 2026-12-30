import { AlertCircle, CheckCircle, Upload } from 'lucide';
import {
  computed,
  read,
  signal,
  type ChildValue,
  type Context,
  type MaybeReactive,
} from 'underreact';
import { Icon } from 'underreact/x/icon';

import type { Feed } from '../types';

interface AddFeedPanelProps {
  /** Pre-filled feed URL (e.g. from Android share intent). */
  initialUrl?: MaybeReactive<string | undefined>;
  onAdd: (input: { url: string }) => Promise<void>;
  onImport: (newFeeds: Feed[]) => void;
  /** Finished or cancelled — the shell decides whether that means back or close. */
  onDone: () => void;
}

export default function AddFeedPanel(
  { initialUrl, onAdd, onImport, onDone }: AddFeedPanelProps,
  ctx: Context,
) {
  const tab = signal<'manual' | 'opml'>('manual');

  ctx.watch(
    () => read(initialUrl),
    (url) => {
      if (url !== undefined) tab.set('manual');
    },
  );

  return (
    <div style={{ overflowY: 'auto', flex: 1 }}>
      <div style={{ padding: '16px 20px 0' }}>
        <div
          style={{
            display: 'inline-flex',
            gap: '2px',
            background: 'var(--bg-panel)',
            border: '1px solid var(--border-light)',
            borderRadius: 'var(--radius-md)',
            padding: '2px',
          }}
        >
          {(
            [
              ['manual', '手动添加'],
              ['opml', '导入 OPML'],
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
                  color: active ? 'var(--text-primary)' : 'var(--text-tertiary)',
                  border: active ? '1px solid var(--border)' : '1px solid transparent',
                  cursor: 'pointer',
                  boxShadow: active ? '0 1px 3px rgba(0,0,0,0.07)' : 'none',
                  transition: 'all 0.15s',
                };
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {() =>
        tab.get() === 'manual' ? (
          <ManualTab initialUrl={initialUrl} onAdd={onAdd} onDone={onDone} />
        ) : (
          <OpmlTab onImport={onImport} onDone={onDone} />
        )
      }
    </div>
  );
}

// ── Manual Tab ────────────────────────────────────────────────────────────────
interface ManualTabProps {
  initialUrl?: MaybeReactive<string | undefined>;
  onAdd: (input: { url: string }) => Promise<void>;
  onDone: () => void;
}

function ManualTab({ initialUrl, onAdd, onDone }: ManualTabProps, ctx: Context) {
  const initUrl = read(initialUrl) ?? '';
  const url = signal(initUrl);
  const adding = signal(false);
  const error = signal('');
  const rsshubBase = signal('http://localhost:1200');
  let urlEl: HTMLInputElement | null = null;

  ctx.watch(
    () => read(initialUrl),
    (next) => {
      if (next !== undefined) url.set(next);
    },
  );

  ctx.onMount(() => {
    urlEl?.focus();
  });

  fetch('/api/settings')
    .then((r) => r.json())
    .then((s) => {
      if (!ctx.signal.aborted && s.rsshub_base_url) rsshubBase.set(s.rsshub_base_url);
    })
    .catch(() => {});

  const isRsshub = computed(() => url.get().trim().startsWith('rsshub://'));
  const resolvedPreview = computed(() =>
    isRsshub.get()
      ? rsshubBase.get().replace(/\/$/, '') + '/' + url.get().trim().slice('rsshub://'.length)
      : null,
  );

  const handleSubmit = async (e: SubmitEvent) => {
    e.preventDefault();
    const val = url.peek().trim();
    if (!val) return;
    adding.set(true);
    error.set('');
    try {
      await onAdd({ url: val });
      onDone();
    } catch (err) {
      error.set((err as Error).message || '添加失败，请检查 URL 是否正确');
    } finally {
      adding.set(false);
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      <div style={{ padding: '16px 20px 20px' }}>
        <Field
          inputRef={(el) => (urlEl = el)}
          label="订阅地址"
          placeholder="https://example.com/feed.xml 或 rsshub://路由/路径"
          value={url}
          onChange={(v) => url.set(v)}
          required
        />
        {() => {
          const preview = resolvedPreview.get();
          return preview ? (
            <p
              style={{
                fontSize: 'var(--text-sm)',
                color: 'var(--text-tertiary)',
                marginTop: '-8px',
                marginBottom: '4px',
                lineHeight: 1.5,
              }}
            >
              → <span style={{ color: 'var(--accent)', fontFamily: 'monospace' }}>{preview}</span>
            </p>
          ) : null;
        }}
        {() =>
          !isRsshub.get() && !error.get() ? (
            <p
              style={{
                fontSize: 'var(--text-sm)',
                color: 'var(--text-tertiary)',
                marginTop: '-8px',
                marginBottom: '4px',
              }}
            >
              支持{' '}
              <code style={{ fontFamily: 'monospace', color: 'var(--text-secondary)' }}>
                rsshub://路由/路径
              </code>{' '}
              短路由格式
            </p>
          ) : null
        }
        {() =>
          error.get() ? (
            <p style={{ fontSize: 'var(--text-sm)', color: 'var(--red)', marginBottom: '4px' }}>
              {error}
            </p>
          ) : null
        }
      </div>
      <div
        style={{
          display: 'flex',
          gap: '8px',
          justifyContent: 'flex-end',
          padding: '14px 20px',
          borderTop: '1px solid var(--border-light)',
        }}
      >
        <GhostBtn onClick={onDone}>取消</GhostBtn>
        <PrimaryBtn type="submit" disabled={() => adding.get() || !url.get().trim()}>
          {() => (adding.get() ? '解析中…' : '添加')}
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

function OpmlTab({ onImport, onDone }: OpmlTabProps, _ctx: Context) {
  const phase = signal<'idle' | 'importing' | 'done' | 'error'>('idle');
  const phaseView = computed(() => {
    const value = phase.get();
    return value === 'idle' || value === 'importing' ? 'input' : value;
  });
  const dragOver = signal(false);
  const result = signal<ImportResult | null>(null);
  const errMsg = signal('');
  let inputEl: HTMLInputElement | null = null;

  const processFile = async (file: File) => {
    if (!file) return;
    phase.set('importing');
    try {
      const text = await file.text();
      const r = await fetch('/api/feeds/import-opml', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ opml: text }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Import failed');
      result.set(data);
      phase.set('done');
      onImport(data.feeds);
    } catch (err) {
      errMsg.set((err as Error).message);
      phase.set('error');
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    dragOver.set(false);
    const file = e.dataTransfer?.files[0];
    if (file) void processFile(file);
  };

  return (
    <div style={{ padding: '20px 20px 20px' }}>
      {() => {
        const curPhase = phaseView.get();
        if (curPhase === 'input') {
          return (
            <>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  dragOver.set(true);
                }}
                onDragLeave={() => dragOver.set(false)}
                onDrop={onDrop}
                onClick={() => phase.peek() === 'idle' && inputEl?.click()}
                style={() => ({
                  border: `2px dashed ${dragOver.get() ? 'var(--accent)' : 'var(--border)'}`,
                  borderRadius: 'var(--radius-lg)',
                  padding: '32px 20px',
                  textAlign: 'center',
                  cursor: phase.get() === 'importing' ? 'default' : 'pointer',
                  background: dragOver.get() ? 'rgba(43,92,92,0.04)' : 'var(--bg)',
                  transition: 'border-color 0.15s, background 0.15s',
                  marginBottom: '16px',
                })}
              >
                {() =>
                  phase.get() === 'importing' ? (
                    <>
                      <span
                        style={{
                          width: '28px',
                          height: '28px',
                          border: '2px solid var(--border)',
                          borderTopColor: 'var(--accent)',
                          borderRadius: '50%',
                          display: 'inline-block',
                          animation: 'spin 0.8s linear infinite',
                          marginBottom: '10px',
                        }}
                      />
                      <p
                        style={{
                          fontSize: 'var(--text-md)',
                          color: 'var(--text-secondary)',
                          margin: 0,
                        }}
                      >
                        解析中…
                      </p>
                    </>
                  ) : (
                    <>
                      <Icon
                        icon={Upload}
                        size={28}
                        style={() => ({
                          color: dragOver.get() ? 'var(--accent)' : 'var(--text-tertiary)',
                          marginBottom: '10px',
                        })}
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
                          inputEl?.click();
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
                  )
                }
              </div>
              <input
                ref={(el) => (inputEl = el as HTMLInputElement | null)}
                type="file"
                accept=".opml,.xml"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const input = e.currentTarget as HTMLInputElement;
                  const f = input.files?.[0];
                  if (f) void processFile(f);
                  input.value = '';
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
          );
        }

        if (curPhase === 'done') {
          const res = result.get();
          return (
            <div style={{ textAlign: 'center', padding: '12px 0 8px' }}>
              <Icon
                icon={CheckCircle}
                size={36}
                style={{ color: 'var(--accent)', marginBottom: '12px' }}
              />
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
                成功导入 <strong>{res?.imported}</strong> 个订阅源
              </p>
              {res && res.skipped > 0 && (
                <p
                  style={{
                    fontSize: 'var(--text-sm)',
                    color: 'var(--text-tertiary)',
                    margin: '0 0 20px',
                  }}
                >
                  跳过 {res.skipped} 个重复项
                </p>
              )}
              <div
                style={{ display: 'flex', gap: '8px', justifyContent: 'center', marginTop: '20px' }}
              >
                <GhostBtn
                  onClick={() => {
                    phase.set('idle');
                    result.set(null);
                  }}
                >
                  再次导入
                </GhostBtn>
                <PrimaryBtn onClick={onDone}>完成</PrimaryBtn>
              </div>
            </div>
          );
        }

        return (
          <div style={{ textAlign: 'center', padding: '12px 0 8px' }}>
            <Icon
              icon={AlertCircle}
              size={36}
              style={{ color: 'var(--red)', marginBottom: '12px' }}
            />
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
                phase.set('idle');
                errMsg.set('');
              }}
            >
              重试
            </GhostBtn>
          </div>
        );
      }}
    </div>
  );
}

// ── Shared UI ─────────────────────────────────────────────────────────────────
interface FieldProps {
  inputRef?: (el: HTMLInputElement | null) => void;
  label: string;
  placeholder: string;
  value: MaybeReactive<string>;
  onChange: (value: string) => void;
  required?: boolean;
}

function Field(
  { inputRef, label, placeholder, value, onChange, required }: FieldProps,
  _ctx: Context,
) {
  return (
    <div style={{ marginBottom: '14px' }}>
      <label
        style={{
          display: 'block',
          fontSize: 'var(--text-sm)',
          fontWeight: 'var(--weight-medium)',
          color: 'var(--text-secondary)',
          marginBottom: '4px',
        }}
      >
        {label}
        {required && <span style={{ color: 'var(--accent)', marginLeft: '2px' }}>*</span>}
      </label>
      <input
        ref={(el) => inputRef?.(el as HTMLInputElement | null)}
        type="text"
        value={value}
        onInput={(e) => onChange((e.currentTarget as HTMLInputElement).value)}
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
        onFocus={(e) => ((e.currentTarget as HTMLInputElement).style.borderColor = 'var(--accent)')}
        onBlur={(e) => ((e.currentTarget as HTMLInputElement).style.borderColor = 'var(--border)')}
      />
    </div>
  );
}

interface GhostBtnProps {
  onClick?: () => void;
  children?: ChildValue;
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
  disabled?: MaybeReactive<boolean>;
  children?: ChildValue;
}

function PrimaryBtn({ onClick, type = 'button', disabled, children }: PrimaryBtnProps) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={() => Boolean(read(disabled))}
      style={() => {
        const isDisabled = Boolean(read(disabled));
        return {
          padding: '8px 20px',
          borderRadius: 'var(--radius-md)',
          fontSize: 'var(--text-md)',
          fontWeight: 'var(--weight-medium)',
          background: isDisabled ? 'var(--bg-selected)' : 'var(--accent)',
          color: isDisabled ? 'var(--text-tertiary)' : '#fff',
          border: 'none',
          cursor: isDisabled ? 'default' : 'pointer',
          opacity: isDisabled ? 0.7 : 1,
          transition: 'background 0.15s',
          fontFamily: 'inherit',
        };
      }}
    >
      {children}
    </button>
  );
}
