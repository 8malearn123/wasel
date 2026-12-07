import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/app/app';
import { reloadOnChunkErrors } from '@/app/chunk-reload';
import { applyThemeChoice, readThemeChoice } from '@/design';
import { restoreLanguage } from '@/i18n';
import './index.css';

const container = document.getElementById('root');
if (!container) throw new Error('PIXA: #root is missing from index.html');

// A lazy chunk of a build that a deploy has replaced: the page loads again, once (./app/chunk-reload.ts).
reloadOnChunkErrors();

// A theme chosen in an earlier visit. index.html's script has set it before
// the first paint; this repeats it in case a Content-Security-Policy blocked
// that script.
applyThemeChoice(readThemeChoice());

// The language of an earlier visit, its catalog loaded, so the first render
// is already in it: Arabic at once, English after its small chunk. Not a
// top-level await: that would make the bundler split the main chunk, so the
// English chunk could never wait on a module still evaluating.
void restoreLanguage().then(() => {
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
