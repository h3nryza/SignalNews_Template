// Defence in depth: the collector already sanitises HTML, but the reader renders it
// through DOMParser + an allowlist anyway. Unknown elements are unwrapped (text kept),
// dangerous ones dropped, links forced to open safely in a new tab.

const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'FORM', 'INPUT', 'BUTTON', 'SELECT', 'TEXTAREA',
  'NOSCRIPT', 'TEMPLATE', 'SVG', 'MATH', 'LINK', 'META', 'BASE', 'FRAME', 'FRAMESET', 'APPLET', 'AUDIO', 'VIDEO', 'SOURCE', 'TRACK', 'CANVAS', 'DIALOG']);
const ALLOW = {
  P: [], BR: [], HR: [], B: [], STRONG: [], I: [], EM: [], U: [], S: [], SMALL: [], SUB: [], SUP: [], MARK: [],
  BLOCKQUOTE: ['cite'], Q: [], CITE: [], CODE: [], PRE: [], KBD: [], ABBR: ['title'], TIME: ['datetime'],
  H2: [], H3: [], H4: [], H5: [], H6: [], UL: [], OL: ['start'], LI: [], DL: [], DT: [], DD: [],
  A: ['href', 'title'], IMG: ['src', 'alt', 'width', 'height', 'title'], FIGURE: [], FIGCAPTION: [], PICTURE: [],
  TABLE: [], THEAD: [], TBODY: [], TFOOT: [], TR: [], TH: ['colspan', 'rowspan', 'scope'], TD: ['colspan', 'rowspan'], CAPTION: [],
  SPAN: [], DIV: [], SECTION: [], ARTICLE: [], ASIDE: [], HEADER: [], FOOTER: [], DETAILS: [], SUMMARY: [],
};
const RENAME = { H1: 'H2' };

function safeUrl(v, base, { images = false } = {}) {
  try {
    const u = new URL(v, base || undefined);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.href;
    if (!images && u.protocol === 'mailto:') return u.href;
    return null;
  } catch { return null; }
}

/**
 * Returns a DocumentFragment with safe content.
 * base: the article URL, used to resolve relative links/images.
 */
export function sanitizeHtml(htmlString, base) {
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${String(htmlString || '')}`, 'text/html');
  const out = document.createDocumentFragment();
  const walk = (node, parent) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) { parent.append(document.createTextNode(child.textContent)); continue; }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      let tag = child.tagName.toUpperCase();
      if (DROP.has(tag)) continue;
      tag = RENAME[tag] || tag;
      const allowed = ALLOW[tag];
      if (!allowed) { walk(child, parent); continue; } // unwrap
      const el = document.createElement(tag.toLowerCase());
      for (const attr of allowed) {
        const v = child.getAttribute(attr);
        if (v == null) continue;
        if (attr === 'href') { const u = safeUrl(v, base); if (u) el.setAttribute('href', u); continue; }
        if (attr === 'src') { const u = safeUrl(v, base, { images: true }); if (u) el.setAttribute('src', u); continue; }
        if (attr === 'cite') { const u = safeUrl(v, base); if (u) el.setAttribute('cite', u); continue; }
        el.setAttribute(attr, v.slice(0, 500));
      }
      if (tag === 'A') { el.target = '_blank'; el.rel = 'noopener noreferrer'; }
      if (tag === 'IMG') {
        if (!el.getAttribute('src')) continue;
        el.loading = 'lazy'; el.decoding = 'async'; el.referrerPolicy = 'no-referrer';
        if (!el.hasAttribute('alt')) el.alt = '';
      }
      if (tag === 'TABLE') {
        const wrap = document.createElement('div');
        wrap.className = 'table-wrap';
        wrap.append(el);
        walk(child, el);
        parent.append(wrap);
        continue;
      }
      walk(child, el);
      parent.append(el);
    }
  };
  walk(doc.body, out);
  return out;
}

/** Plain text to paragraphs (for text-only content). */
export function textToFragment(text) {
  const frag = document.createDocumentFragment();
  for (const para of String(text || '').split(/\n{2,}/)) {
    const t = para.trim();
    if (!t) continue;
    const p = document.createElement('p');
    p.textContent = t;
    frag.append(p);
  }
  return frag;
}
