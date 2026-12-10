import { getLang, onLangChange } from './i18n';
import { translateText } from './translate';

/*
 * The page translator: while Arabic is on, every text on screen (and placeholders, labels for screen readers and
 * tooltips) is swapped for its Arabic from ./ar.ts, as React renders it. The English stays the source of truth: React
 * keeps writing English, the observer translates each change, and switching back to English restores the originals.
 * What people typed (names, titles, comments, file names) is never in the dictionary, so it is left exactly as is.
 * Mark anything that must never be translated with `data-no-translate` (and form fields are skipped).
 */
const ATTRS = ['placeholder', 'aria-label', 'title'] as const;
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE', 'svg', 'SVG']);

// The English behind each translated text node / attribute, to restore it and to translate React's next write.
const originalText = new WeakMap<Text, string>();
const originalAttr = new WeakMap<Element, Map<string, string>>();
let observer: MutationObserver | null = null;
let applying = false;

function skipped(el: Element | null): boolean {
  for (let e = el; e; e = e.parentElement) {
    if (SKIP.has(e.tagName) || e.hasAttribute('data-no-translate') || (e as HTMLElement).isContentEditable) return true;
  }
  return false;
}

function doText(node: Text) {
  const value = node.data;
  if (!value.trim() || !/[A-Za-z]/.test(value)) return;
  if (skipped(node.parentElement)) return;
  const ar = translateText(value);
  if (ar !== value) {
    originalText.set(node, value);
    node.data = ar;
  }
}

function doAttrs(el: Element) {
  if (skipped(el)) return;
  for (const a of ATTRS) {
    const value = el.getAttribute(a);
    if (!value || !/[A-Za-z]/.test(value)) continue;
    const ar = translateText(value);
    if (ar === value) continue;
    let m = originalAttr.get(el);
    if (!m) originalAttr.set(el, (m = new Map()));
    m.set(a, value);
    el.setAttribute(a, ar);
  }
}

function walk(root: Node) {
  if (root.nodeType === Node.TEXT_NODE) return doText(root as Text);
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  const el = root as Element;
  if (SKIP.has(el.tagName) || el.hasAttribute('data-no-translate')) return;
  doAttrs(el);
  const tw = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) doText(n as Text);
    else doAttrs(n as Element);
  }
}

function start() {
  if (observer) return;
  applying = true;
  walk(document.body);
  document.title = translateText(document.title);
  applying = false;
  observer = new MutationObserver((records) => {
    if (applying) return;
    applying = true;
    for (const r of records) {
      if (r.type === 'childList') r.addedNodes.forEach(walk);
      else if (r.type === 'characterData') doText(r.target as Text);
      else if (r.type === 'attributes' && r.attributeName) doAttrs(r.target as Element);
    }
    applying = false;
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: [...ATTRS] });
}

function stop() {
  if (!observer) return;
  observer.disconnect();
  observer = null;
  // Put the English back where React has not rewritten it since.
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) {
      const en = originalText.get(n as Text);
      if (en !== undefined && translateText(en) === (n as Text).data) (n as Text).data = en;
      originalText.delete(n as Text);
    } else {
      const m = originalAttr.get(n as Element);
      if (m) for (const [a, en] of m) if ((n as Element).getAttribute(a) === translateText(en)) (n as Element).setAttribute(a, en);
      originalAttr.delete(n as Element);
    }
  }
}

/** Follow the chosen language from now on (call once, at startup). */
export function installPageTranslator() {
  const sync = () => (getLang() === 'ar' ? start() : stop());
  sync();
  onLangChange(sync);
  // The tab title is set by each screen in English.
  new MutationObserver(() => {
    if (getLang() !== 'ar') return;
    const ar = translateText(document.title);
    if (ar !== document.title) document.title = ar;
  }).observe(document.querySelector('title') ?? document.head, { childList: true, characterData: true, subtree: true });
}
