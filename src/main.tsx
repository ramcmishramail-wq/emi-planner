import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App.tsx';
import { Guard } from './ui/Guard.tsx';
import './ui/styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');
createRoot(root).render(
  <StrictMode>
    <Guard>
      <App />
    </Guard>
  </StrictMode>,
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  // The planner works without this. It only adds offline use, so a failure is not an error.
  navigator.serviceWorker.register('./sw.js').catch(() => undefined);
}
