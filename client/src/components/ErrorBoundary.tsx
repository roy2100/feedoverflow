import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

// Catches uncaught render / lazy-chunk errors (e.g. a stale PWA shell trying to
// load a removed chunk hash after a deploy) so the screen never collapses to an
// unrecoverable blank page.
export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Unhandled UI error:', error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div
        style={{
          height: 'var(--app-height, 100dvh)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 12,
          padding: 24,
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
            marginTop: 4,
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
  }
}
