// Settings sheet: appearance, reading, sync (server / Gist / file), data status, help.

import { html, raw, icon, render, $, openDialog, sheetHead, toast } from './dom.js';
import { store } from './store.js';
import { getIndex, sourcesById } from './data.js';
import { syncMeta, onSync, syncNow, configure, disconnectGist, exportState, importState, detectContainer, isSyncing, syncEnabled } from './sync.js';
import { agoPhrase, longDateTime } from './lib/dates.js';
import { isTranscriptNoise } from './parts.js';
import { OBSIDIAN_VAULT_KEY, OBSIDIAN_FOLDER_KEY, OBSIDIAN_ASKED_KEY, OBSIDIAN_DEFAULT_FOLDER } from './lib/share.js';
import { parseAnalyticsMeta, analyticsState } from './lib/analytics-gate.js';
import { readConsent, writeConsent, clearGaCookies, CONSENT_EVENT } from './lib/consent.js';

const ls = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
  del: (k) => { try { localStorage.removeItem(k); } catch { /* private mode */ } },
};

function analyticsInfo() {
  const cfg = parseAnalyticsMeta(document.querySelector('meta[name="signalnews-analytics"]')?.content);
  let consent;
  try { consent = readConsent(localStorage); } catch { /* storage blocked */ }
  return analyticsState({ hostname: location.hostname, host: cfg?.host, id: cfg?.id, consent, gpc: navigator.globalPrivacyControl });
}

function privacyBlock() {
  const st = analyticsInfo();
  const label = { on: 'Allowed', off: 'Not allowed', ask: 'Not decided', gpc: 'Unavailable', 'other-host': 'Unavailable', unconfigured: 'Unavailable' }[st];
  const hint = {
    on: 'Allowed. Counts visits with Google Analytics so the owner can see which features people use. Switching off stops it from the next page load and removes the analytics cookies.',
    off: 'Not allowed. Nothing is sent. You can allow it at any time.',
    ask: 'Not decided yet. Nothing is sent until you allow it.',
    gpc: 'Unavailable: your browser sends Global Privacy Control, which counts as a no. Nothing is sent.',
    'other-host': 'Unavailable here: usage statistics only run on the owner’s published site.',
    unconfigured: 'Unavailable: this site has no analytics tag configured.',
  }[st];
  const disabled = st === 'gpc' || st === 'other-host' || st === 'unconfigured';
  return html`<label class="switch-row" for="set-analytics">
    <span class="switch-row__text"><span class="switch-row__label">Usage statistics <span class="label__sub">${label}</span></span><span class="switch-row__hint">${hint}</span></span>
    <input class="switch" type="checkbox" role="switch" id="set-analytics" data-analytics ${st === 'on' ? raw('checked') : ''} ${disabled ? raw('disabled') : ''}>
  </label>
  <p class="switch-row__hint"><a href="privacy.html">Privacy notice</a></p>`;
}

function integrationsBlock() {
  const folder = ls.get(OBSIDIAN_FOLDER_KEY);
  return html`<div class="sync-card">
    <h4 class="sync-card__h">${icon('i-obsidian', 'icon--sm')}Obsidian</h4>
    <p class="sync-card__text">Used by “Obsidian” in the share sheet. Both are kept only in this browser.</p>
    <form class="inline-form" data-form="obsidian">
      <label class="label" for="obs-vault">Vault name <span class="label__sub">empty uses the vault you opened last</span></label>
      <input class="input" id="obs-vault" type="text" autocomplete="off" spellcheck="false" value="${ls.get(OBSIDIAN_VAULT_KEY) || ''}" placeholder="My Vault">
      <label class="label" for="obs-folder">Folder</label>
      <div class="inline-form__row"><input class="input" id="obs-folder" type="text" autocomplete="off" spellcheck="false" value="${folder === null ? OBSIDIAN_DEFAULT_FOLDER : folder}" placeholder="${OBSIDIAN_DEFAULT_FOLDER}"><button class="btn" type="submit">Save</button></div>
    </form>
  </div>`;
}


let app;
let section = null;

export function initSettings(appRef) {
  app = appRef;
  const dlg = $('#dlg-settings');
  dlg.addEventListener('click', onClick);
  dlg.addEventListener('change', onChange);
  dlg.addEventListener('submit', onSubmit);
  onSync(() => { if (dlg.open) renderSyncBlock(); updateSyncDots(); });
  updateSyncDots();
}

export function updateSyncDots() {
  const m = syncMeta();
  for (const id of ['sync-dot-rail', 'sync-dot-phone']) {
    const el = document.getElementById(id);
    if (!el) continue;
    el.hidden = !m.lastError || !syncEnabled();
    el.title = m.lastError || '';
  }
}

function seg(name, value, options) {
  return html`<div class="segmented" role="radiogroup" aria-label="${name}">${options.map(([v, label, ic]) => html`<button class="segmented__btn" type="button" role="radio" aria-checked="${value === v}" data-pref="${name}" data-value="${v}">${ic ? icon(ic, 'icon--sm') : ''}${label}</button>`)}</div>`;
}

function toggleRow(id, label, hint, checked) {
  return html`<label class="switch-row" for="${id}">
    <span class="switch-row__text"><span class="switch-row__label">${label}</span>${hint ? html`<span class="switch-row__hint">${hint}</span>` : ''}</span>
    <input class="switch" type="checkbox" role="switch" id="${id}" data-pref-bool="${id.replace('set-', '')}" ${checked ? raw('checked') : ''}>
  </label>`;
}

function syncBlock() {
  const m = syncMeta();
  const busy = isSyncing();
  const status = !syncEnabled()
    ? html`<p class="sync-status">${icon('i-cloud-off', 'icon--sm')}<span>Sync is off. Your read state, stars and tags live only in this browser.</span></p>`
    : m.lastError
      ? html`<p class="sync-status sync-status--bad" role="alert">${icon('i-alert', 'icon--sm')}<span>${m.lastError}</span></p>`
      : html`<p class="sync-status sync-status--ok">${icon('i-cloud-check', 'icon--sm')}<span>${busy ? 'Syncing…' : html`Synced ${agoPhrase(m.lastSync)}`}</span></p>`;
  return html`<div id="sync-block">
    ${status}
    ${syncEnabled() ? html`<button class="btn btn--sm" type="button" data-set="sync-now" ${busy ? raw('aria-busy="true" disabled') : ''}>${icon('i-refresh', 'icon--sm')}${busy ? 'Syncing…' : 'Sync now'}</button>` : ''}

    <div class="sync-card">
      <h4 class="sync-card__h">${icon('i-monitor', 'icon--sm')}Your SignalNews server</h4>
      ${m.container === null ? html`<p class="hint">Checking for a server…</p>`
        : m.container ? html`
          <p class="sync-card__text">Detected. State syncs automatically through <code>api/sync</code> on this server.</p>
          ${toggleRow('set-container', 'Use server sync', 'Turn off to keep state only in this browser.', !m.containerOff)}
          <form class="inline-form" data-form="container-token">
            <label class="label" for="ct-token">Sync token <span class="label__sub">only if the server sets SYNC_TOKEN</span></label>
            <div class="inline-form__row"><input class="input" id="ct-token" type="password" autocomplete="off" value="${m.containerToken || ''}" placeholder="Leave empty if not required"><button class="btn" type="submit">Save</button></div>
          </form>`
        : html`<p class="sync-card__text">Not available here (this copy is a static site). Running the container gives you sync with no account. <button class="link-btn" type="button" data-set="recheck">Check again</button></p>`}
    </div>

    <div class="sync-card">
      <h4 class="sync-card__h">${icon('i-cloud', 'icon--sm')}Private GitHub Gist</h4>
      ${m.gistToken ? html`
        <p class="sync-card__text">Connected${m.gistLogin ? html` as <strong>${m.gistLogin}</strong>` : ''}. State is stored in a private gist named <code>signaldesk-sync.json</code>.</p>
        <button class="btn btn--sm btn--danger" type="button" data-set="gist-off">Disconnect</button>`
      : html`
        <p class="sync-card__text">Works anywhere, including GitHub Pages. Create a <a href="https://github.com/settings/tokens/new?scopes=gist&description=SignalNews%20sync" target="_blank" rel="noopener noreferrer">classic token with only the <code>gist</code> scope</a>, then paste it here. The token is stored only in this browser and sent only to api.github.com.</p>
        <form class="inline-form" data-form="gist">
          <label class="label" for="gist-token">GitHub token</label>
          <div class="inline-form__row"><input class="input" id="gist-token" type="password" autocomplete="off" placeholder="ghp_…" required spellcheck="false"><button class="btn btn--primary" type="submit">Connect</button></div>
        </form>`}
    </div>

    <div class="sync-card">
      <h4 class="sync-card__h">${icon('i-download', 'icon--sm')}File</h4>
      <p class="sync-card__text">Move state by hand. Importing merges with what's here; nothing is overwritten blindly.</p>
      <div class="btn-row">
        <button class="btn btn--sm" type="button" data-set="export">${icon('i-download', 'icon--sm')}Export</button>
        <label class="btn btn--sm file-btn">${icon('i-upload', 'icon--sm')}Import<input type="file" accept="application/json,.json" data-set="import" class="visually-hidden"></label>
      </div>
    </div>
  </div>`;
}

function renderSyncBlock() {
  const el = $('#sync-block');
  if (!el) return;
  const focusedId = document.activeElement?.id;
  el.outerHTML = String(syncBlock());
  if (focusedId) document.getElementById(focusedId)?.focus();
}

function dataBlock() {
  const idx = getIndex();
  if (!idx) return html`<p class="hint">No collection has been published yet.</p>`;
  const errs = idx.sources.filter((s) => s.status === 'error' && !isTranscriptNoise(s.error));
  return html`<dl class="facts">
    <div><dt>Last collected</dt><dd>${idx.generatedAt ? html`${longDateTime(idx.generatedAt)} <span class="facts__sub">(${agoPhrase(idx.generatedAt)})</span>` : 'Unknown'}</dd></div>
    <div><dt>Sources</dt><dd class="num">${idx.sources.length}</dd></div>
    <div><dt>Stories kept</dt><dd>${idx.stats?.items ? html`<span class="num">${idx.stats.items.toLocaleString()}</span> over ` : ''}<span class="num">${idx.days.length}</span> days (retention ${idx.retentionDays} days)</dd></div>
  </dl>
  ${errs.length ? html`<div class="source-errors"><p class="source-errors__h">${icon('i-alert', 'icon--sm')}${errs.length} source${errs.length === 1 ? '' : 's'} failed in the last run</p><ul>${errs.map((s) => html`<li><strong>${s.name}</strong>: ${s.error || 'unknown error'}</li>`)}</ul><p class="hint">Fix or remove them in the <a href="builder.html">Builder</a>.</p></div>` : ''}`;
}

function settingsHTML() {
  const pr = store.prefs();
  const nav = [['appearance', 'Appearance'], ['reading', 'Reading'], ['sync', 'Sync'], ['integrations', 'Integrations'], ['privacy', 'Privacy'], ['data', 'Collection'], ['help', 'Help']];
  return html`<div class="settings">
    ${sheetHead('dlg-settings-title', 'Settings')}
    <nav class="settings__nav edge-fade" aria-label="Settings sections">${nav.map(([k, l]) => html`<a href="#set-${k}" data-jump="${k}">${l}</a>`)}</nav>
    <div class="sheet__body settings__body">
      <section class="set-sec" id="set-appearance" aria-labelledby="set-appearance-h">
        <h3 class="set-sec__h" id="set-appearance-h">Appearance</h3>
        <div class="field"><span class="label">Theme</span>${seg('theme', pr.theme, [['system', 'System', 'i-monitor'], ['light', 'Light', 'i-sun'], ['dark', 'Dark', 'i-moon']])}</div>
        <div class="field"><span class="label">Density</span>${seg('density', pr.density, [['comfortable', 'Comfortable', 'i-rows'], ['compact', 'Compact', 'i-rows-compact']])}</div>
        ${toggleRow('set-siteIcons', 'Show site icons', "Loads favicons through Google's favicon service. Off shows initials only.", pr.siteIcons !== false)}
      </section>
      <section class="set-sec" id="set-reading" aria-labelledby="set-reading-h">
        <h3 class="set-sec__h" id="set-reading-h">Reading</h3>
        ${toggleRow('set-markOnOpen', 'Mark as read when opened', null, pr.markOnOpen !== false)}
        ${toggleRow('set-collapse', 'Group versions of the same story', 'One row per story with a coverage strip of every outlet that ran it.', pr.collapse !== false)}
        ${toggleRow('set-confirmMarkAll', 'Ask before marking a long list as read', 'Mark-all always offers Undo; this adds a check for 50+ stories.', !!pr.confirmMarkAll)}
      </section>
      <section class="set-sec" id="set-sync" aria-labelledby="set-sync-h">
        <h3 class="set-sec__h" id="set-sync-h">Sync across devices</h3>
        <p class="set-sec__lead">Read state, stars, read-later, your tags, saved searches and these settings. Syncs when the app opens, when you come back to it, and a few seconds after changes.</p>
        ${syncBlock()}
      </section>
      <section class="set-sec" id="set-integrations" aria-labelledby="set-integrations-h">
        <h3 class="set-sec__h" id="set-integrations-h">Integrations</h3>
        ${integrationsBlock()}
      </section>
      <section class="set-sec" id="set-privacy" aria-labelledby="set-privacy-h">
        <h3 class="set-sec__h" id="set-privacy-h">Privacy</h3>
        ${privacyBlock()}
      </section>
      <section class="set-sec" id="set-data" aria-labelledby="set-data-h">
        <h3 class="set-sec__h" id="set-data-h">Collection</h3>
        ${dataBlock()}
        <div class="btn-row"><a class="btn btn--sm" href="builder.html">${icon('i-builder', 'icon--sm')}Builder</a><a class="btn btn--sm" href="news.html">${icon('i-sparkle', 'icon--sm')}News</a></div>
      </section>
      <section class="set-sec" id="set-help" aria-labelledby="set-help-h">
        <h3 class="set-sec__h" id="set-help-h">Help</h3>
        <div class="btn-row">
          <button class="btn btn--sm" type="button" data-set="keys">${icon('i-keyboard', 'icon--sm')}Keyboard shortcuts</button>
          <button class="btn btn--sm" type="button" data-set="tour">${icon('i-info', 'icon--sm')}Show the welcome tips again</button>
        </div>
        <p class="hint">Credibility and importance are automated heuristics from the collector: corroboration, source reputation lists and headline signals. They are hints, not verdicts.</p>
      </section>
    </div>
  </div>`;
}

export function openSettings(jump) {
  const dlg = $('#dlg-settings');
  render(dlg, settingsHTML());
  openDialog(dlg);
  if (jump) setTimeout(() => jumpTo(jump), 30);
  if (syncMeta().container === null) detectContainer();
}

function jumpTo(key, smooth = false) {
  const dlg = $('#dlg-settings');
  const body = dlg.querySelector('.settings__body');
  const sec = dlg.querySelector(`#set-${key}`);
  if (!body || !sec) return;
  body.scrollTo({ top: sec.offsetTop - body.offsetTop, behavior: smooth ? 'smooth' : 'auto' });
  sec.querySelector('h3')?.setAttribute('tabindex', '-1');
  sec.querySelector('h3')?.focus({ preventScroll: true });
}

function onClick(e) {
  const dlg = $('#dlg-settings');
  if (e.target.closest('[data-close]')) { dlg.close(); return; }
  const j = e.target.closest('[data-jump]');
  if (j) { e.preventDefault(); jumpTo(j.dataset.jump, true); return; }
  const p = e.target.closest('[data-pref]');
  if (p) {
    store.setPrefs({ [p.dataset.pref]: p.dataset.value });
    for (const b of p.closest('[role="radiogroup"]').querySelectorAll('[role="radio"]')) b.setAttribute('aria-checked', String(b === p));
    app.applyPrefs();
    return;
  }
  const s = e.target.closest('[data-set]');
  if (!s) return;
  switch (s.dataset.set) {
    case 'sync-now': syncNow({ reason: 'manual' }).then(() => { const m = syncMeta(); toast(m.lastError ? 'Sync had a problem. See Settings.' : 'Synced', { tone: m.lastError ? 'error' : undefined }); }); renderSyncBlock(); break;
    case 'recheck': detectContainer().then(() => renderSyncBlock()); break;
    case 'gist-off': disconnectGist(); toast('GitHub Gist disconnected. The gist itself is kept on GitHub.'); break;
    case 'export': exportState(); break;
    case 'keys': dlg.close(); app.action('shortcuts'); break;
    case 'tour': store.setLocal({ onboarded: false }); dlg.close(); app.refresh(); break;
    default: break;
  }
}

async function onChange(e) {
  const t = e.target;
  if (t.dataset.analytics !== undefined) {
    const value = t.checked ? 'granted' : 'denied';
    try { writeConsent(localStorage, value); } catch { /* storage blocked */ }
    if (value === 'denied') clearGaCookies();
    window.dispatchEvent(new CustomEvent(CONSENT_EVENT, { detail: value }));
    toast(t.checked ? 'Usage statistics allowed' : 'Usage statistics off. Stops from the next page load.');
    return;
  }
  if (t.dataset.prefBool) {
    store.setPrefs({ [t.dataset.prefBool]: t.checked });
    if (t.dataset.prefBool === 'container') configure({ containerOff: !t.checked });
    app.applyPrefs();
    if (t.dataset.prefBool === 'collapse' || t.dataset.prefBool === 'siteIcons') app.refresh();
    return;
  }
  if (t.dataset.set === 'import' && t.files?.[0]) {
    try {
      const changed = await importState(t.files[0]);
      toast(changed ? 'Imported and merged.' : 'Nothing new in that file.');
      app.refresh();
    } catch (err) {
      toast(err.message, { tone: 'error' });
    }
    t.value = '';
  }
}

async function onSubmit(e) {
  const f = e.target.closest('[data-form]');
  if (!f) return;
  e.preventDefault();
  if (f.dataset.form === 'obsidian') {
    ls.set(OBSIDIAN_VAULT_KEY, f.querySelector('#obs-vault').value.trim());
    ls.set(OBSIDIAN_FOLDER_KEY, f.querySelector('#obs-folder').value.trim());
    ls.set(OBSIDIAN_ASKED_KEY, '1');
    toast('Obsidian settings saved');
    return;
  }
  if (f.dataset.form === 'container-token') {
    configure({ containerToken: f.querySelector('input').value.trim() });
    await syncNow({ reason: 'token' });
    const m = syncMeta();
    toast(m.lastError ? m.lastError : 'Server sync token saved', { tone: m.lastError ? 'error' : undefined });
  }
  if (f.dataset.form === 'gist') {
    const token = f.querySelector('input').value.trim();
    if (!token) return;
    configure({ gistToken: token, gistId: '', lastError: null });
    const btn = f.querySelector('button');
    btn.setAttribute('aria-busy', 'true'); btn.textContent = 'Connecting…';
    await syncNow({ reason: 'gist-connect' });
    const m = syncMeta();
    if (m.lastError) { configure({ gistToken: '' }); toast(m.lastError, { tone: 'error', timeout: 8000 }); }
    else toast('Connected to GitHub Gist. This device is now in sync.');
    renderSyncBlock();
  }
}

export { sourcesById };
