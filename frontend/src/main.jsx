import React from 'react';
import ReactDOM from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import './index.css';

// A new version installs and reloads the page by itself (autoUpdate). Browsers
// only look for one on a full page load, so open tabs and phones resuming the
// app would keep the old version for hours. Look again when the person comes
// back to the tab, and every few minutes while it's in the background, never
// while they're using it, so a reload can't wipe something they're typing.
const UPDATE_CHECK_MS = 5 * 60 * 1000;
registerSW({
  immediate: true,
  onRegisteredSW(_url, registration) {
    if (!registration) return;
    const check = () => { if (navigator.onLine) registration.update().catch(() => {}); };
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') check();
    });
    setInterval(() => {
      if (document.visibilityState === 'hidden') check();
    }, UPDATE_CHECK_MS);
  },
});

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
