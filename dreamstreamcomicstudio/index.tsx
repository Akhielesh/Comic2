import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { NewsletterLinkResult, newsletterLinkStatus } from './components/NewsletterLinkResult';
import { AuthProvider } from './contexts/AuthContext';
import { initTelemetry } from './services/telemetry';
import { bootDsSkin } from './services/dsSkin';
import { initTheme } from './services/theme';
import { tellIfNewVersion } from './services/newVersion';
import { signInLinkBackToMain } from './services/frontPageSignIn';

import { BrowserRouter } from 'react-router-dom';

// Design skin first, synchronously, before anything renders: <html> carries `data-ds-skin="atlas"` on
// every host (index.html ships it; the comics host sets it even when the build kill switch stripped it),
// plus the two font preloads (docs/design/atlas-skin.md).
bootDsSkin({ document });
// The saved theme on every page, not only in Chat and Comic Studio (public/theme-boot.js already set
// `.dark` before first paint, so this normally finds it right and changes nothing). Idempotent: the
// shells' own initTheme() calls are no-ops after it.
initTheme();

// Start capturing uncaught errors / unhandled rejections + batch-flush telemetry
// as early as possible, so crashes during initial render are still recorded.
initTelemetry();

// Code that could not be fetched: whoever asked for it says so (services/lazyImportWithRetry.ts, ViewBoundary), and if a
// new version is why, the person is offered a refresh.
window.addEventListener('vite:preloadError', () => void tellIfNewVersion());

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

// A main-site sign-in link that the front page redirect carried here in its fragment (the Supabase Site URL fallback)
// goes straight back to the main site, before anything reads it (services/frontPageSignIn.ts). Nothing renders then.
const backToMain = signInLinkBackToMain(window.location.href);
if (backToMain) {
  window.location.replace(backToMain);
} else {
  const root = ReactDOM.createRoot(rootElement);
  const emailStatus = newsletterLinkStatus(new URL(window.location.href));
  root.render(
    <React.StrictMode>
      {emailStatus ? <NewsletterLinkResult status={emailStatus} /> : (
        <BrowserRouter>
          <AuthProvider>
            <App />
          </AuthProvider>
        </BrowserRouter>
      )}
    </React.StrictMode>
  );
}
