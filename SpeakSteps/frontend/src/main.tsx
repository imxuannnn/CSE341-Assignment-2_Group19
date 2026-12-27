import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {AccessibilityProvider} from './accessibility/AccessibilityProvider.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <AccessibilityProvider>
    <App />
  </AccessibilityProvider>,
);
