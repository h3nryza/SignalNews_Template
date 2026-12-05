// Small DOM helpers for the builder page: element factory, icons, toast, menu, sheet,
// chip input and segmented control. No framework; every user string goes through
// textContent / setAttribute, never innerHTML.

const SVG_NS = 'http://www.w3.org/2000/svg';

/** h('div', { class: 'x', onclick() {}, 'aria-label': 'y', dataset: { a: 1 } }, child, 'text') */
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'hidden' || k === 'selected') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  append(el, kids);
  return el;
}

export function append(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k === null || k === undefined || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}

export function icon(name, cls = '') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', `icon ${cls}`.trim());
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

export const TYPE_ICON = {
  auto: 'sparkle', rss: 'rss', website: 'globe', sitemap: 'sitemap', youtube: 'play', podcast: 'mic',
  spotify: 'headphones', reddit: 'message', hackernews: 'trend', github: 'branch', mastodon: 'at',
  bluesky: 'cloud', 'google-news': 'news', substack: 'mail', medium: 'book',
};

export const uid = (() => { let n = 0; return (p = 'u') => `${p}-${++n}`; })();

export function debounce(fn, ms = 200) {
  let t;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.flush = (...a) => { clearTimeout(t); fn(...a); };
  d.cancel = () => clearTimeout(t);
  return d;
}

export function timeAgo(ts) {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ---------------------------------------------------------------- toast

let toastRegion;
export function toast(message, { action, timeout = 6000, tone } = {}) {
  if (!toastRegion) {
    toastRegion = h('div', { class: 'toast-region', role: 'status', 'aria-live': 'polite' });
    document.body.append(toastRegion);
  }
  const el = h('div', { class: `toast${tone ? ` toast--${tone}` : ''}` }, h('span', { class: 'toast__msg' }, message));
  let timer;
  const close = () => { clearTimeout(timer); el.remove(); };
  if (action) {
    el.append(h('button', { class: 'btn', type: 'button', onclick: () => { close(); action.run(); } }, action.label));
  }
  toastRegion.append(el);
  while (toastRegion.children.length > 3) toastRegion.firstChild.remove();
  timer = setTimeout(close, action ? Math.max(timeout, 8000) : timeout);
  return { close };
}

// ---------------------------------------------------------------- popover menu

let openMenuState = null;
export function closeMenu(restoreFocus = true) {
  if (!openMenuState) return;
  const { el, anchor, off } = openMenuState;
  off();
  el.remove();
  anchor.setAttribute('aria-expanded', 'false');
  if (restoreFocus) anchor.focus({ preventScroll: true });
  openMenuState = null;
}

/** items: [{ label, icon, run, danger, disabled, hidden }] or { divider: true } */
export function openMenu(anchor, items, { label = 'Actions' } = {}) {
  if (openMenuState?.anchor === anchor) { closeMenu(); return; }
  closeMenu(false);
  const menu = h('div', { class: 'menu', role: 'menu', 'aria-label': label });
  const buttons = [];
  for (const it of items) {
    if (it.hidden) continue;
    if (it.divider) { menu.append(h('div', { class: 'menu__divider', role: 'separator' })); continue; }
    const b = h('button', {
      class: `menu__item${it.danger ? ' menu__item--danger' : ''}`, type: 'button', role: 'menuitem', disabled: !!it.disabled,
      onclick: () => { closeMenu(false); it.run(); },
    }, it.icon ? icon(it.icon, 'icon--sm') : h('span', { class: 'icon icon--sm' }), h('span', null, it.label));
    buttons.push(b); menu.append(b);
  }
  document.body.append(menu);
  anchor.setAttribute('aria-expanded', 'true');
  const r = anchor.getBoundingClientRect();
  const mw = menu.offsetWidth; const mh = menu.offsetHeight;
  const left = Math.max(8, Math.min(window.innerWidth - mw - 8, r.right - mw));
  const below = r.bottom + 4 + mh <= window.innerHeight - 8;
  menu.style.left = `${left}px`;
  menu.style.top = `${below ? r.bottom + 4 : Math.max(8, r.top - mh - 4)}px`;
  const onDoc = (e) => { if (!menu.contains(e.target) && !anchor.contains(e.target)) closeMenu(false); };
  const onKey = (e) => {
    const enabled = buttons.filter((b) => !b.disabled);
    const i = enabled.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); closeMenu(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); enabled[(i + 1) % enabled.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); enabled[(i - 1 + enabled.length) % enabled.length]?.focus(); }
    else if (e.key === 'Tab') closeMenu(false);
  };
  const openedAt = performance.now();
  const onScroll = () => { if (performance.now() - openedAt > 300) closeMenu(false); };
  document.addEventListener('pointerdown', onDoc, true);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  openMenuState = { el: menu, anchor, off: () => { document.removeEventListener('pointerdown', onDoc, true); document.removeEventListener('keydown', onKey, true); window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); } };
  buttons.find((b) => !b.disabled)?.focus();
}

// ---------------------------------------------------------------- sheet (dialog)

/**
 * sheet({ title, body, footer, onClose, wide }) -> { el, close }
 * body / footer are nodes. Focus returns to the previously focused element.
 */
export function sheet({ title, body, footer, onClose, wide = false, description }) {
  const prev = document.activeElement;
  const titleId = uid('sheet-title');
  const dlg = h('dialog', { class: `sheet${wide ? ' sheet--wide' : ''}`, 'aria-labelledby': titleId });
  const closeBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: () => dlg.close() }, icon('close'));
  append(dlg, [
    h('div', { class: 'sheet__head' }, h('h2', { class: 'sheet__title', id: titleId }, title), closeBtn),
    description ? h('p', { class: 'sheet__desc' }, description) : null,
    h('div', { class: 'sheet__body' }, body),
    footer ? h('div', { class: 'sheet__foot' }, footer) : null,
  ]);
  dlg.addEventListener('close', () => { dlg.remove(); onClose?.(); if (prev && document.contains(prev)) prev.focus({ preventScroll: true }); });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  document.body.append(dlg);
  dlg.showModal();
  return { el: dlg, close: () => dlg.close() };
}

/** Promise-based confirmation sheet. */
export function confirmSheet({ title, message, confirmLabel = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    let result = false;
    const ok = h('button', { class: `btn ${danger ? 'btn--danger-solid' : 'btn--primary'}`, type: 'button', onclick: () => { result = true; s.close(); } }, confirmLabel);
    const s = sheet({
      title, body: h('p', null, message),
      footer: [h('button', { class: 'btn', type: 'button', onclick: () => s.close() }, 'Cancel'), ok],
      onClose: () => resolve(result),
    });
    ok.focus();
  });
}

/** Prompt for one line of text. Resolves to the string or null. */
export function promptSheet({ title, label, value = '', confirmLabel = 'Save', hint }) {
  return new Promise((resolve) => {
    let result = null;
    const id = uid('prompt');
    const input = h('input', { class: 'input', id, type: 'text', value, autocomplete: 'off' });
    const submit = () => { if (input.value.trim()) { result = input.value.trim(); s.close(); } else input.focus(); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    const s = sheet({
      title,
      body: h('div', { class: 'field' }, h('label', { class: 'label', for: id }, label), input, hint ? h('p', { class: 'hint' }, hint) : null),
      footer: [h('button', { class: 'btn', type: 'button', onclick: () => s.close() }, 'Cancel'), h('button', { class: 'btn btn--primary', type: 'button', onclick: submit }, confirmLabel)],
      onClose: () => resolve(result),
    });
    input.focus(); input.select();
  });
}

// ---------------------------------------------------------------- chip input

export const normaliseTag = (t) => String(t).trim().toLowerCase().replace(/^#/, '').replace(/\s+/g, '-').replace(/[^\p{L}\p{N}_-]/gu, '').slice(0, 40);
export function normaliseDomain(d) {
  let s = String(d).trim().toLowerCase();
  s = s.replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0].replace(/:\d+$/, '');
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s) ? s : '';
}

/**
 * chipInput({ id, label, value, onChange, suggestions: () => string[], normalise, placeholder, noun })
 * -> { el, input, get(), set(list) }
 */
export function chipInput({ id = uid('chips'), value = [], onChange, suggestions = () => [], normalise = normaliseTag, placeholder = 'Add a tag and press Enter', noun = 'tag', invalidMessage }) {
  let list = [...value];
  const wrap = h('div', { class: 'chipinput' });
  const field = h('div', { class: 'chipinput__field' });
  const input = h('input', { class: 'chipinput__input', id, type: 'text', placeholder, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'done' });
  const sugg = h('div', { class: 'chipinput__sugg', 'aria-label': `Suggested ${noun}s` });
  const err = h('p', { class: 'field-error', hidden: true });
  const live = h('span', { class: 'visually-hidden', role: 'status', 'aria-live': 'polite' });
  wrap.append(field, sugg, err, live);

  function commit(raw) {
    const parts = String(raw).split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
    let changed = false;
    for (const p of parts) {
      const n = normalise(p);
      if (!n) { err.textContent = invalidMessage ? invalidMessage(p) : `"${p}" is not a valid ${noun}.`; err.hidden = false; continue; }
      err.hidden = true;
      if (!list.includes(n)) { list.push(n); changed = true; live.textContent = `Added ${n}`; }
    }
    if (changed) onChange?.([...list]);
    return changed;
  }
  function remove(t) {
    list = list.filter((x) => x !== t);
    live.textContent = `Removed ${t}`;
    onChange?.([...list]);
    render(); input.focus();
  }
  function renderSugg() {
    sugg.replaceChildren();
    const q = input.value.trim().toLowerCase();
    const pool = suggestions().filter((s) => !list.includes(s) && (!q || s.includes(q))).slice(0, 6);
    for (const s of pool) sugg.append(h('button', { class: 'chip chip--suggest', type: 'button', onclick: () => { commit(s); input.value = ''; render(); input.focus(); } }, icon('plus', 'icon--sm'), s));
    sugg.hidden = !pool.length;
  }
  function render() {
    field.replaceChildren(
      ...list.map((t) => h('span', { class: 'tagchip' }, h('span', null, t), h('button', { type: 'button', class: 'tagchip__x', 'aria-label': `Remove ${noun} ${t}`, onclick: () => remove(t) }, icon('close', 'icon--sm')))),
      input,
    );
    renderSugg();
  }
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ',') { if (input.value.trim() || e.key === ',') { e.preventDefault(); if (commit(input.value) || true) { input.value = ''; render(); input.focus(); } } }
    else if (e.key === 'Backspace' && !input.value && list.length) { e.preventDefault(); remove(list[list.length - 1]); }
  });
  input.addEventListener('input', () => { err.hidden = true; if (/[,\n]/.test(input.value)) { commit(input.value); input.value = ''; render(); } else renderSugg(); });
  input.addEventListener('paste', () => setTimeout(() => { if (/[,\n\s]/.test(input.value.trim())) { commit(input.value.replace(/\s+/g, ',')); input.value = ''; render(); } }, 0));
  input.addEventListener('blur', () => { if (input.value.trim()) { commit(input.value); input.value = ''; render(); } });
  field.addEventListener('click', (e) => { if (e.target === field) input.focus(); });
  render();
  return { el: wrap, input, get: () => [...list], set(v) { list = [...v]; render(); } };
}

// ---------------------------------------------------------------- segmented control

/** segmented({ label, options: [{value,label}], value, onChange }) -> { el, set(value) } */
export function segmented({ label, options, value, onChange, name = uid('seg') }) {
  const el = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label });
  const btns = options.map((o) => {
    const b = h('button', { type: 'button', class: 'seg__btn', role: 'radio', 'aria-checked': String(o.value === value), dataset: { value: String(o.value) }, tabindex: o.value === value || (!options.some((x) => x.value === value) && options[0] === o) ? '0' : '-1' }, o.label);
    b.addEventListener('click', () => set(o.value, true));
    b.addEventListener('keydown', (e) => {
      const i = btns.indexOf(b);
      const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (d) { e.preventDefault(); const n = btns[(i + d + btns.length) % btns.length]; n.focus(); n.click(); }
    });
    return b;
  });
  el.append(...btns);
  function set(v, fire) {
    value = v;
    btns.forEach((b, i) => { const on = options[i].value === v; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
    if (fire) onChange?.(v);
  }
  return { el, set };
}

/** Labelled form field wrapper. */
export function field(labelText, control, { id, hint, error, className = '' } = {}) {
  return h('div', { class: `field ${className}`.trim() },
    h('label', { class: 'label', for: id }, labelText),
    control,
    hint ? h('p', { class: 'hint', id: id ? `${id}-hint` : undefined }, hint) : null,
    error ? h('p', { class: 'field-error' }, error) : null);
}

/** Switch (checkbox with role=switch). */
export function switchInput({ id = uid('sw'), label, hint, checked, onChange }) {
  const input = h('input', { type: 'checkbox', role: 'switch', id, class: 'switch__input', checked: !!checked });
  input.addEventListener('change', () => onChange?.(input.checked));
  return h('div', { class: 'switch' },
    h('label', { class: 'switch__row', for: id }, input, h('span', { class: 'switch__track', 'aria-hidden': 'true' }, h('span', { class: 'switch__thumb' })), h('span', { class: 'switch__text' }, h('span', { class: 'switch__label' }, label), hint ? h('span', { class: 'hint' }, hint) : null)));
}
