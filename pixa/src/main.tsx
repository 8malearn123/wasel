import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/app/app';
import { applyThemeChoice, readThemeChoice } from '@/design';
import './index.css';

const container = document.getElementById('root');
if (!container) throw new Error('PIXA: #root is missing from index.html');

// A theme chosen in an earlier visit, before the first paint of the app.
applyThemeChoice(readThemeChoice());

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
