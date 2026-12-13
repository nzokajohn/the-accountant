import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import { installModalExitAnimation } from './utils/modalExit.js';

installModalExitAnimation();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary title="Wystąpił nieoczekiwany błąd aplikacji / Unexpected Application Error">
      <App />
    </ErrorBoundary>
  </StrictMode>
);
