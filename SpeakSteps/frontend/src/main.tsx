import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { AccessibilityProvider } from './accessibility/AccessibilityProvider.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <AccessibilityProvider>
    <App />
  </AccessibilityProvider>,
);

// Production only: in development it would serve stale files and fight hot reload.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => {
      console.warn('[SpeakSteps] Service Worker registration skipped:', err);
    });
  });
}
