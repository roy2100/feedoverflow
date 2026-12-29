import { mount } from 'underreact';

import App from './App';
import DemoBanner from './components/DemoBanner';
import ErrorBoundary from './components/ErrorBoundary';

import './index.css';

// Let the worker claim clients without interrupting playback or scroll position.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((error) => {
      console.error('Service worker registration failed', error);
    });
  });
}

const root = document.getElementById('root')!;
root.replaceChildren();
mount(
  root,
  <>
    <DemoBanner />
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </>,
);
