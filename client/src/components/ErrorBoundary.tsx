import { ErrorBoundary as UnderErrorBoundary, type ChildValue, type Context } from 'underreact';

interface ErrorBoundaryProps {
  children?: ChildValue;
}

// Catches uncaught render / lazy-chunk errors (e.g. a stale PWA shell trying to
// load a removed chunk hash after a deploy) so the screen never collapses to an
// unrecoverable blank page.
export default function ErrorBoundary({ children }: ErrorBoundaryProps, _ctx: Context) {
  return (
    <UnderErrorBoundary
      fallback={(error) => {
        console.error('Unhandled UI error:', error);
        return (
          <div
            style={{
              height: '100%',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '12px',
              padding: '24px',
              background: 'var(--bg)',
              color: 'var(--text-primary)',
              textAlign: 'center',
            }}
          >
            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--weight-medium)' }}>
              页面加载异常
            </div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--text-tertiary)' }}>
              应用可能刚刚更新，重新加载即可恢复。
            </div>
            <button
              onClick={() => window.location.reload()}
              style={{
                marginTop: '4px',
                padding: '8px 16px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--accent)',
                color: 'var(--bg-reader)',
                fontSize: 'var(--text-sm)',
                fontWeight: 'var(--weight-medium)',
              }}
            >
              重新加载
            </button>
          </div>
        );
      }}
    >
      {children}
    </UnderErrorBoundary>
  );
}
