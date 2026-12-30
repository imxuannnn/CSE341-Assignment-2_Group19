import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { AccessibilityProvider } from './accessibility/AccessibilityProvider.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <AccessibilityProvider>
    <App />
  </AccessibilityProvider>,
);

if (typeof window !== 'undefined') {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch((err) => {
        console.warn('[SpeakSteps] Service Worker registration skipped:', err);
      });
    });
  } else {
    console.info('[SpeakSteps] Service Workers are not supported in this browser.');
  }
}
