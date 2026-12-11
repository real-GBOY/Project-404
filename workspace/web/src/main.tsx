import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';
import { installPageTranslator } from './lib/pageTranslator';
import './lib/theme';
import { installPwa } from './lib/pwa';
import { PwaNotices } from './components/PwaNotices';
import { useLang } from './lib/i18n';

installPageTranslator();
installPwa();

/** A language switch re-renders every screen in the new language (and direction). */
function Root() {
  const lang = useLang();
  return (
    <>
      <App key={lang} />
      <PwaNotices />
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
