import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';
import { installPageTranslator } from './lib/pageTranslator';
import './lib/theme';
import { useLang } from './lib/i18n';

installPageTranslator();

/** A language switch re-renders every screen in the new language (and direction). */
function Root() {
  const lang = useLang();
  return <App key={lang} />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
