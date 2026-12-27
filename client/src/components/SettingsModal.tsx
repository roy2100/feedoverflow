import { CheckCircle, X } from 'lucide';
import { computed, signal, type Context } from 'underreact';
import { Icon } from 'underreact/x/icon';

import { store } from '../store';
import type { LLMConfig } from '../types';
import ModalOverlay from './ModalOverlay';

interface SettingsModalProps {
  onClose: () => void;
}

const sectionStyle = {
  fontSize: 'var(--text-xs)',
  fontWeight: 'var(--weight-semibold)',
  letterSpacing: '0.1em',
  textTransform: 'uppercase',
  color: 'var(--text-tertiary)',
  marginBottom: '12px',
};

const labelStyle = {
  display: 'block',
  fontSize: 'var(--text-sm)',
  fontWeight: 'var(--weight-medium)',
  color: 'var(--text-secondary)',
  marginBottom: '4px',
};

const inputStyle = {
  width: '100%',
  padding: '8px 12px',
  fontSize: 'var(--text-md)',
  background: 'var(--bg-reader)',
  border: '1px solid var(--border)',
  borderRadius: 'var(--radius-md)',
  color: 'var(--text-primary)',
  outline: 'none',
  transition: 'border-color 0.15s',
  fontFamily: 'monospace',
};

const primaryBtnStyle = {
  padding: '8px 16px',
  borderRadius: 'var(--radius-md)',
  fontSize: 'var(--text-md)',
  fontWeight: 'var(--weight-medium)',
  background: 'var(--accent)',
  color: '#fff',
  border: 'none',
  transition: 'background 0.15s',
  whiteSpace: 'nowrap',
  display: 'flex',
  alignItems: 'center',
  gap: '4px',
};

const secondaryBtnStyle = {
  padding: '8px 14px',
  borderRadius: 'var(--radius-md)',
  fontSize: 'var(--text-md)',
  fontWeight: 'var(--weight-medium)',
  background: 'var(--bg-reader)',
  color: 'var(--text-primary)',
  border: '1px solid var(--border)',
  whiteSpace: 'nowrap',
  transition: 'background 0.12s',
};

export default function SettingsModal({ onClose }: SettingsModalProps, ctx: Context) {
  const rsshubBase = signal('');
  const saving = signal(false);
  const saved = signal(false);
  const error = signal('');

  const llmBase = signal('');
  const llmModel = signal('');
  const keySet = signal(false);
  const llmEnabled = signal(false);
  const llmKey = signal('');
  const editingKey = signal(false);
  const llmDirty = signal(false);
  const llmSaving = signal(false);
  const llmSaved = signal(false);
  const llmError = signal('');
  const testing = signal(false);
  const testResult = signal<{ ok: boolean; message: string } | null>(null);
  const keyEditable = computed(() => !keySet.get() || editingKey.get());

  let savedTimer: ReturnType<typeof setTimeout> | undefined;
  let llmSavedTimer: ReturnType<typeof setTimeout> | undefined;
  ctx.defer(() => {
    if (savedTimer) clearTimeout(savedTimer);
    if (llmSavedTimer) clearTimeout(llmSavedTimer);
  });

  fetch('/api/settings')
    .then((r) => r.json())
    .then((s) => {
      if (!ctx.signal.aborted) rsshubBase.set(s.rsshub_base_url || 'http://localhost:1200');
    })
    .catch(() => {
      if (!ctx.signal.aborted) rsshubBase.set('http://localhost:1200');
    });

  fetch('/api/llm/config')
    .then((r) => (r.ok ? r.json() : null))
    .then((c: LLMConfig | null) => {
      if (!c || ctx.signal.aborted) return;
      llmBase.set(c.base_url);
      llmModel.set(c.model);
      keySet.set(c.key_set);
      llmEnabled.set(c.enabled);
    })
    .catch(() => {});

  const handleSaveLLM = async () => {
    llmSaving.set(true);
    llmError.set('');
    llmSaved.set(false);
    testResult.set(null);
    try {
      const editable = keyEditable.peek();
      const patch: Record<string, string | boolean> = {
        base_url: llmBase.peek().trim(),
        model: llmModel.peek().trim(),
        enabled: llmEnabled.peek(),
      };
      if (editable) patch.api_key = llmKey.peek().trim();
      const r = await fetch('/api/llm/config', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || '保存失败');
      const nowKeySet = editable ? llmKey.peek().trim() !== '' : keySet.peek();
      if (editable) {
        keySet.set(nowKeySet);
        llmKey.set('');
        editingKey.set(false);
      }
      store.setLlmReady(nowKeySet && llmBase.peek().trim() !== '' && llmModel.peek().trim() !== '');
      llmDirty.set(false);
      llmSaved.set(true);
      if (llmSavedTimer) clearTimeout(llmSavedTimer);
      llmSavedTimer = setTimeout(() => llmSaved.set(false), 2500);
    } catch (err) {
      llmError.set((err as Error).message || '保存失败');
    } finally {
      llmSaving.set(false);
    }
  };

  const handleTestLLM = async () => {
    testing.set(true);
    testResult.set(null);
    try {
      const r = await fetch('/api/llm/config/test', { method: 'POST' });
      const body = await r.json().catch(() => ({}));
      testResult.set(
        body.ok
          ? { ok: true, message: '连接成功' }
          : { ok: false, message: body.error || '连接失败' },
      );
    } catch {
      testResult.set({ ok: false, message: '连接失败' });
    } finally {
      testing.set(false);
    }
  };

  const handleSave = async () => {
    const val = rsshubBase.peek().trim();
    if (!val) return;
    saving.set(true);
    error.set('');
    saved.set(false);
    try {
      const r = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rsshub_base_url: val }),
      });
      if (!r.ok) throw new Error('保存失败');
      saved.set(true);
      if (savedTimer) clearTimeout(savedTimer);
      savedTimer = setTimeout(() => saved.set(false), 2500);
    } catch (err) {
      error.set((err as Error).message || '保存失败');
    } finally {
      saving.set(false);
    }
  };

  return (
    <ModalOverlay onClose={onClose}>
      <div
        style={{
          background: 'var(--bg-reader)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-lg)',
          width: 'min(440px, calc(100vw - 32px))',
          boxShadow: '0 24px 64px rgba(0,0,0,0.18), 0 4px 16px rgba(0,0,0,0.08)',
          animation: 'modalSlideUp 0.18s cubic-bezier(0.34,1.2,0.64,1)',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '16px 24px',
            borderBottom: '1px solid var(--border-light)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span
            style={{
              fontSize: 'var(--text-lg)',
              fontWeight: 'var(--weight-semibold)',
              color: 'var(--text-primary)',
            }}
          >
            设置
          </span>
          <button
            onClick={onClose}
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
              transition: 'background 0.12s, color 0.12s',
            }}
            className="hover-primary-bg"
          >
            <Icon icon={X} size={15} strokeWidth={1.75} />
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: '20px 24px 24px' }}>
          <p style={sectionStyle}>RSSHub</p>

          <div style={{ marginBottom: '16px' }}>
            <label style={labelStyle}>实例地址</label>
            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                type="text"
                value={rsshubBase}
                onInput={(e) => {
                  rsshubBase.set((e.currentTarget as HTMLInputElement).value);
                  saved.set(false);
                }}
                placeholder="http://localhost:1200"
                style={{
                  flex: 1,
                  padding: '8px 12px',
                  fontSize: 'var(--text-md)',
                  background: 'var(--bg-reader)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-md)',
                  color: 'var(--text-primary)',
                  outline: 'none',
                  transition: 'border-color 0.15s',
                  fontFamily: 'monospace',
                }}
                onFocus={(e) => ((e.currentTarget as HTMLInputElement).style.borderColor = 'var(--accent)')}
                onBlur={(e) => ((e.currentTarget as HTMLInputElement).style.borderColor = 'var(--border)')}
              />
              <button
                onClick={handleSave}
                disabled={() => saving.get() || !rsshubBase.get().trim()}
                style={() => {
                  const isDisabled = saving.get() || !rsshubBase.get().trim();
                  return {
                    padding: '8px 16px',
                    borderRadius: 'var(--radius-md)',
                    fontSize: 'var(--text-md)',
                    fontWeight: 'var(--weight-medium)',
                    background: saved.get()
                      ? 'var(--accent)'
                      : isDisabled
                        ? 'var(--bg-selected)'
                        : 'var(--accent)',
                    color: isDisabled ? 'var(--text-tertiary)' : '#fff',
                    border: 'none',
                    cursor: isDisabled ? 'default' : 'pointer',
                    opacity: isDisabled ? 0.7 : 1,
                    transition: 'background 0.15s',
                    whiteSpace: 'nowrap',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                  };
                }}
              >
                {() =>
                  saved.get() ? (
                    <>
                      <Icon icon={CheckCircle} size={13} /> 已保存
                    </>
                  ) : saving.get() ? (
                    '保存中…'
                  ) : (
                    '保存'
                  )
                }
              </button>
            </div>
            <p
              style={{
                fontSize: 'var(--text-sm)',
                color: 'var(--text-tertiary)',
                marginTop: '6px',
                lineHeight: 1.6,
              }}
            >
              订阅 <code style={{ fontFamily: 'monospace' }}>rsshub://路由</code>{' '}
              时自动替换为此地址。 保存后所有 RSSHub 订阅将使用新地址重新抓取。
            </p>
          </div>

          {() =>
            error.get() ? (
              <p style={{ fontSize: 'var(--text-sm)', color: 'var(--red)', marginTop: '8px' }}>
                {error}
              </p>
            ) : null
          }

          <p
            style={{
              ...sectionStyle,
              marginTop: '20px',
              paddingTop: '20px',
              borderTop: '1px solid var(--border-light)',
            }}
          >
            翻译服务
          </p>

          <div style={{ marginBottom: '12px' }}>
            <label style={labelStyle}>API 地址</label>
            <input
              type="text"
              value={llmBase}
              onInput={(e) => {
                llmBase.set((e.currentTarget as HTMLInputElement).value);
                llmDirty.set(true);
              }}
              placeholder="https://api.deepseek.com"
              style={inputStyle}
              onFocus={(e) => ((e.currentTarget as HTMLInputElement).style.borderColor = 'var(--accent)')}
              onBlur={(e) => ((e.currentTarget as HTMLInputElement).style.borderColor = 'var(--border)')}
            />
          </div>

          <div style={{ marginBottom: '12px' }}>
            <label style={labelStyle}>模型</label>
            <input
              type="text"
              value={llmModel}
              onInput={(e) => {
                llmModel.set((e.currentTarget as HTMLInputElement).value);
                llmDirty.set(true);
              }}
              placeholder="deepseek-chat"
              style={inputStyle}
              onFocus={(e) => ((e.currentTarget as HTMLInputElement).style.borderColor = 'var(--accent)')}
              onBlur={(e) => ((e.currentTarget as HTMLInputElement).style.borderColor = 'var(--border)')}
            />
          </div>

          <div style={{ marginBottom: '12px' }}>
            <label style={labelStyle}>API Key</label>
            {() =>
              !keyEditable.get() ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span
                    style={{
                      flex: 1,
                      padding: '8px 12px',
                      background: 'var(--bg-selected)',
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius-md)',
                      fontSize: 'var(--text-md)',
                      fontFamily: 'monospace',
                      color: 'var(--text-tertiary)',
                      letterSpacing: '0.15em',
                    }}
                  >
                    ••••••••••••
                  </span>
                  <button
                    onClick={() => {
                      editingKey.set(true);
                      llmDirty.set(true);
                    }}
                    style={secondaryBtnStyle}
                    className="hover-bg"
                  >
                    更改
                  </button>
                </div>
              ) : (
                <input
                  type="password"
                  value={llmKey}
                  onInput={(e) => {
                    llmKey.set((e.currentTarget as HTMLInputElement).value);
                    llmDirty.set(true);
                  }}
                  placeholder="sk-…"
                  autocomplete="off"
                  style={inputStyle}
                  onFocus={(e) =>
                    ((e.currentTarget as HTMLInputElement).style.borderColor = 'var(--accent)')
                  }
                  onBlur={(e) =>
                    ((e.currentTarget as HTMLInputElement).style.borderColor = 'var(--border)')
                  }
                />
              )
            }
          </div>

          <label
            style={() => ({
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              marginBottom: '14px',
              fontSize: 'var(--text-md)',
              color: keySet.get() ? 'var(--text-primary)' : 'var(--text-tertiary)',
              cursor: keySet.get() ? 'pointer' : 'default',
            })}
            title={() => (keySet.get() ? '' : '请先填写并保存 API Key')}
          >
            <input
              type="checkbox"
              checked={llmEnabled}
              disabled={() => !keySet.get()}
              onChange={(e) => {
                llmEnabled.set((e.currentTarget as HTMLInputElement).checked);
                llmDirty.set(true);
              }}
              style={() => ({
                cursor: keySet.get() ? 'pointer' : 'default',
                accentColor: 'var(--accent)',
              })}
            />
            翻译文章标题
          </label>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <button
              onClick={handleSaveLLM}
              disabled={llmSaving}
              style={() => ({
                ...primaryBtnStyle,
                opacity: llmSaving.get() ? 0.7 : 1,
                cursor: llmSaving.get() ? 'default' : 'pointer',
              })}
            >
              {() =>
                llmSaved.get() ? (
                  <>
                    <Icon icon={CheckCircle} size={13} /> 已保存
                  </>
                ) : llmSaving.get() ? (
                  '保存中…'
                ) : (
                  '保存'
                )
              }
            </button>
            <button
              onClick={handleTestLLM}
              disabled={() => testing.get() || llmDirty.get() || !keySet.get()}
              title={() =>
                llmDirty.get()
                  ? '请先保存'
                  : !keySet.get()
                    ? '请先填写 API Key'
                    : '发送一次真实翻译请求'
              }
              style={() => {
                const isDisabled = testing.get() || llmDirty.get() || !keySet.get();
                return {
                  ...secondaryBtnStyle,
                  opacity: isDisabled ? 0.5 : 1,
                  cursor: isDisabled ? 'default' : 'pointer',
                };
              }}
            >
              {() => (testing.get() ? '测试中…' : '测试连接')}
            </button>
            {() => {
              const res = testResult.get();
              return res ? (
                <span
                  style={{
                    fontSize: 'var(--text-sm)',
                    color: res.ok ? 'var(--accent)' : 'var(--red)',
                  }}
                >
                  {res.message}
                </span>
              ) : null;
            }}
          </div>
          {() =>
            llmError.get() ? (
              <p style={{ fontSize: 'var(--text-sm)', color: 'var(--red)', marginTop: '8px' }}>
                {llmError}
              </p>
            ) : null
          }
          <p
            style={{
              fontSize: 'var(--text-sm)',
              color: 'var(--text-tertiary)',
              marginTop: '8px',
              lineHeight: 1.6,
            }}
          >
            任何兼容 OpenAI <code style={{ fontFamily: 'monospace' }}>/chat/completions</code>{' '}
            的服务均可（DeepSeek、Moonshot、OpenRouter、本机 Ollama 等）。
            开启后非中文标题会译成中文显示，原标题保留在下方；中文标题自动跳过，不消耗额度。
            开启时仅回溯最近 24 小时，更早的文章不会翻译。
          </p>
        </div>
      </div>
    </ModalOverlay>
  );
}
