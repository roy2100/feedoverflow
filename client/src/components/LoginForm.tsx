import { computed, signal, type Context } from 'underreact';

interface LoginFormProps {
  onLogin: () => void;
}

export default function LoginForm({ onLogin }: LoginFormProps, _ctx: Context) {
  const user = signal('');
  const pass = signal('');
  const loading = signal(false);
  const error = signal('');
  const disabled = computed(() => loading.get() || !user.get() || !pass.get());

  const handleSubmit = async (e: SubmitEvent) => {
    e.preventDefault();
    loading.set(true);
    error.set('');
    try {
      const r = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user: user.peek(), pass: pass.peek() }),
        credentials: 'same-origin',
      });
      const data = await r.json();
      if (r.ok) {
        onLogin();
      } else {
        error.set(data.error || '用户名或密码错误');
        loading.set(false);
      }
    } catch {
      error.set('网络错误，请重试');
      loading.set(false);
    }
  };

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        height: '100%',
        background: 'var(--bg)',
      }}
    >
      <form
        onSubmit={handleSubmit}
        style={{
          background: 'var(--bg-reader)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-lg)',
          padding: '36px 32px',
          width: '320px',
          maxWidth: '90vw',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
          boxShadow: '0 4px 24px rgba(0,0,0,0.08)',
        }}
      >
        <div style={{ textAlign: 'center', marginBottom: '4px' }}>
          <div
            style={{
              fontSize: 'var(--text-display)',
              fontWeight: 'var(--weight-bold)',
              color: 'var(--text-primary)',
            }}
          >
            FeedOverflow
          </div>
        </div>
        <input
          type="text"
          placeholder="用户名"
          value={user}
          onInput={(e) => user.set((e.currentTarget as HTMLInputElement).value)}
          autoFocus
          autocapitalize="none"
          autocorrect="off"
          required
          style={{
            padding: '10px 12px',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border)',
            background: 'var(--bg-panel)',
            color: 'var(--text-primary)',
            fontSize: 'var(--text-xl)',
            outline: 'none',
            fontFamily: 'var(--font-ui)',
          }}
        />
        <input
          type="password"
          placeholder="密码"
          value={pass}
          onInput={(e) => pass.set((e.currentTarget as HTMLInputElement).value)}
          required
          style={{
            padding: '10px 12px',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border)',
            background: 'var(--bg-panel)',
            color: 'var(--text-primary)',
            fontSize: 'var(--text-xl)',
            outline: 'none',
            fontFamily: 'var(--font-ui)',
          }}
        />
        {() =>
          error.get() ? (
            <div style={{ color: 'var(--red)', fontSize: 'var(--text-md)', textAlign: 'center' }}>
              {error}
            </div>
          ) : null
        }
        <button
          type="submit"
          disabled={disabled}
          style={() => {
            const isDisabled = disabled.get();
            return {
              padding: '10px',
              borderRadius: 'var(--radius-md)',
              border: 'none',
              background: isDisabled ? 'var(--bg-selected)' : 'var(--accent)',
              color: isDisabled ? 'var(--text-tertiary)' : '#fff',
              fontSize: 'var(--text-xl)',
              fontWeight: 'var(--weight-semibold)',
              cursor: isDisabled ? 'default' : 'pointer',
              fontFamily: 'var(--font-ui)',
              transition: 'background 0.15s',
            };
          }}
        >
          {() => (loading.get() ? '登录中…' : '登录')}
        </button>
      </form>
    </div>
  );
}
