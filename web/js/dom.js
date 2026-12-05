// Small DOM helpers: safe HTML templating, icons, toasts, dialogs, announcements.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
/** Mark a string as trusted HTML. */
export const raw = (s) => new Raw(String(s ?? ''));

function flat(v) {
  if (v === null || v === undefined || v === false) return '';
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(flat).join('');
  return esc(v);
}
/** Tagged template that escapes every interpolation unless wrapped in raw() or html``. */
export function html(strings, ...vals) {
  let out = strings[0];
  for (let i = 0; i < vals.length; i++) out += flat(vals[i]) + strings[i + 1];
  return new Raw(out);
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function icon(id, cls = '') {
  return raw(`<svg class="icon ${cls}" aria-hidden="true" focusable="false"><use href="icons.svg#${id}"/></svg>`);
}

/** Set innerHTML from an html`` result. */
export function render(el, content) { if (el) el.innerHTML = flat(content); }

// ---------- announcements + toasts ----------
let announceTimer;
export function announce(msg) {
  const el = document.getElementById('announcer');
  if (!el) return;
  el.textContent = '';
  clearTimeout(announceTimer);
  announceTimer = setTimeout(() => { el.textContent = msg; }, 60);
}

/**
 * toast('Marked 12 as read', { action: 'Undo', onAction, timeout })
 * Returns a function that dismisses it.
 */
export function toast(message, { action, onAction, timeout = 5000, tone } = {}) {
  const region = document.getElementById('toasts');
  if (!region) return () => {};
  const el = document.createElement('div');
  el.className = `toast${tone ? ` toast--${tone}` : ''}`;
  el.setAttribute('role', tone === 'error' ? 'alert' : 'status');
  const text = document.createElement('span');
  text.className = 'toast__text';
  text.textContent = message;
  el.append(text);
  let done = false;
  const close = () => {
    if (done) return; done = true;
    el.classList.add('is-leaving');
    setTimeout(() => el.remove(), 180);
  };
  if (action) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn toast__action'; b.textContent = action;
    b.addEventListener('click', () => { try { onAction?.(); } finally { close(); } });
    el.append(b);
  }
  const x = document.createElement('button');
  x.type = 'button'; x.className = 'icon-btn toast__close'; x.setAttribute('aria-label', 'Dismiss');
  x.innerHTML = flat(icon('i-x', 'icon--sm'));
  x.addEventListener('click', close);
  el.append(x);
  while (region.children.length >= 3) region.firstElementChild.remove();
  region.append(el);
  let t = setTimeout(close, timeout);
  el.addEventListener('pointerenter', () => clearTimeout(t));
  el.addEventListener('pointerleave', () => { clearTimeout(t); t = setTimeout(close, 2500); });
  el.addEventListener('focusin', () => clearTimeout(t));
  return close;
}

// ---------- dialogs ----------
const returnFocus = new WeakMap();

/** Open a <dialog> modally, remembering the element to return focus to. */
export function openDialog(dlg, { focus } = {}) {
  if (!dlg) return;
  returnFocus.set(dlg, document.activeElement);
  if (!dlg.open) {
    try { dlg.showModal(); } catch { dlg.setAttribute('open', ''); }
  }
  document.documentElement.classList.add('has-modal');
  const target = focus ? dlg.querySelector(focus) : dlg.querySelector('[autofocus]') || dlg.querySelector('.sheet__close');
  target?.focus({ preventScroll: true });
  if (!dlg.dataset.wired) {
    dlg.dataset.wired = '1';
    dlg.addEventListener('close', () => {
      if (!document.querySelector('dialog[open]')) document.documentElement.classList.remove('has-modal');
      const el = returnFocus.get(dlg);
      if (el && document.contains(el)) el.focus?.({ preventScroll: true });
    });
    // click on backdrop closes
    dlg.addEventListener('click', (e) => {
      if (e.target !== dlg) return;
      const r = dlg.getBoundingClientRect();
      const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (!inside) dlg.close();
    });
  }
}
export function closeDialog(dlg) { if (dlg?.open) dlg.close(); }

/** Standard sheet header markup. */
export function sheetHead(id, title, { sub } = {}) {
  return html`<header class="sheet__head">
    <div><h2 class="sheet__title" id="${id}">${title}</h2>${sub ? html`<p class="sheet__sub">${sub}</p>` : ''}</div>
    <button class="icon-btn sheet__close" type="button" data-close aria-label="Close">${icon('i-x')}</button>
  </header>`;
}

/** A promise-based prompt dialog: returns the entered string or null. */
export function promptDialog({ title, label, value = '', placeholder = '', hint = '', confirm = 'Save', type = 'text', validate }) {
  const dlg = document.getElementById('dlg-prompt');
  return new Promise((resolve) => {
    render(dlg, html`<form method="dialog" class="prompt">
      ${sheetHead('dlg-prompt-title', title)}
      <div class="sheet__body">
        <label class="label" for="prompt-input">${label}</label>
        <input class="input" id="prompt-input" type="${type}" value="${value}" placeholder="${placeholder}" autocomplete="off" autofocus spellcheck="false">
        ${hint ? html`<p class="hint">${hint}</p>` : ''}
        <p class="field-error" id="prompt-error" hidden></p>
      </div>
      <footer class="sheet__foot">
        <button class="btn btn--ghost" type="button" data-close>Cancel</button>
        <button class="btn btn--primary" type="submit" value="ok">${confirm}</button>
      </footer>
    </form>`);
    let result = null;
    const form = dlg.querySelector('form');
    const input = dlg.querySelector('#prompt-input');
    form.addEventListener('submit', (e) => {
      const v = input.value.trim();
      const err = validate ? validate(v) : null;
      if (err) {
        e.preventDefault();
        const el = dlg.querySelector('#prompt-error');
        el.textContent = err; el.hidden = false;
        input.setAttribute('aria-invalid', 'true');
        input.setAttribute('aria-describedby', 'prompt-error');
        input.focus();
        return;
      }
      result = v;
    });
    dlg.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => dlg.close()));
    dlg.addEventListener('close', () => resolve(result), { once: true });
    openDialog(dlg, { focus: '#prompt-input' });
    input.select();
  });
}

/** Copy text with the async Clipboard API and a textarea fallback. */
export async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall back */ }
  const ta = document.createElement('textarea');
  ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0'; ta.style.top = '0';
  document.body.append(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  return ok;
}

export function debounce(fn, ms) {
  let t;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.flush = (...a) => { clearTimeout(t); fn(...a); };
  d.cancel = () => clearTimeout(t);
  return d;
}

export const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
// Layout breakpoints (keep in step with app.css):
//   < 700     phone: one column, tab bar, the reader is a full-screen sheet
//   700-999   tablet: icon rail (expands as a drawer), list fills the width, reader slides over it
//   1000-1279 icon rail, list fills the width; an open story splits the screen (list | reader)
//   >= 1280   full rail (collapsible), same split behaviour
const Q_PHONE = '(max-width: 699.98px)';
const Q_SPLIT = '(min-width: 1000px)';
const Q_WIDE = '(min-width: 1280px)';
export const LAYOUT_QUERIES = [Q_PHONE, Q_SPLIT, Q_WIDE];
export const isPhone = () => window.matchMedia(Q_PHONE).matches;
export const isDesktop = () => window.matchMedia('(min-width: 1100px)').matches;
/** An open story sits beside the list (otherwise it slides over it). */
export const isSplit = () => window.matchMedia(Q_SPLIT).matches;
/** Wide enough for the full, labelled rail (unless the user collapsed it). */
export const isWide = () => window.matchMedia(Q_WIDE).matches;
