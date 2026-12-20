import ReactDOM from 'react-dom/client';

import App from './App';
import DemoBanner from './components/DemoBanner';
import ErrorBoundary from './components/ErrorBoundary';

import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <>
    <DemoBanner />
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </>,
);
