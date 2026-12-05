// Share sheet: native share when available, plus explicit targets.

import { html, icon, render, $, openDialog, sheetHead, toast, copyText, promptDialog } from './dom.js';
import {
  SHARE_TARGETS, SHARE_GROUPS, shareUrl, shareClipboardText, normalizeInstance, toMarkdown, obsidianUrl,
  OBSIDIAN_VAULT_KEY, OBSIDIAN_FOLDER_KEY, OBSIDIAN_ASKED_KEY, OBSIDIAN_DEFAULT_FOLDER,
} from './lib/share.js';
import { outletOf } from './data.js';
import { store } from './store.js';
import { FLAG_LABELS } from './parts.js';

const store_get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const store_set = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
const markdownOf = (it) => toMarkdown(it, { source: outletOf(it).name, flagLabels: FLAG_LABELS, tags: store.userTags(it.id) });

const MASTODON_KEY = 'signaldesk:mastodon';
let item = null;

export function openShare(it) {
  item = it;
  const dlg = $('#dlg-share');
  const canNative = typeof navigator.share === 'function';
  const instance = store_get(MASTODON_KEY);
  render(dlg, html`<div class="share">
    ${sheetHead('dlg-share-title', 'Share story')}
    <div class="sheet__body">
      <div class="share__preview">
        <p class="share__src">${outletOf(it).name}</p>
        <p class="share__title">${it.title}</p>
        <p class="share__url">${it.url}</p>
      </div>
      ${canNative ? html`<button class="btn btn--primary share__native" type="button" data-share="native">${icon('i-share')}Share with another app</button>` : ''}
      ${SHARE_GROUPS.map((g) => html`<section class="share__group" aria-labelledby="share-g-${g.id}">
        <h3 class="share__group-h" id="share-g-${g.id}">${g.label}</h3>
        <ul class="share__grid" role="list">
          ${SHARE_TARGETS.filter((t) => t.group === g.id).map((t) => html`<li><button class="share__target" type="button" data-share="${t.id}">
            <span class="share__icon">${icon(t.icon)}</span>
            <span class="share__label">${t.label}</span>
            ${t.id === 'mastodon' && instance ? html`<span class="share__hint">${instance}</span>` : ''}
            ${t.id === 'medium' ? html`<span class="share__hint">copies text</span>` : ''}
            ${t.id === 'obsidian' ? html`<span class="share__hint">${store_get(OBSIDIAN_VAULT_KEY) || 'copies Markdown'}</span>` : ''}
          </button></li>`)}
        </ul>
        ${g.id === 'save' && canNative ? html`<p class="hint share__tip">On a phone, “Share with another app” also lists the Obsidian app.</p>` : ''}
      </section>`)}
      ${instance ? html`<button class="btn btn--ghost btn--sm share__reset" type="button" data-share="mastodon-reset">Change Mastodon server (${instance})</button>` : ''}
    </div>
  </div>`);
  if (!dlg.dataset.bound) {
    dlg.dataset.bound = '1';
    dlg.addEventListener('click', onClick);
  }
  openDialog(dlg, { focus: canNative ? '[data-share="native"]' : '[data-share="x"]' });
}

function openWindow(url) {
  if (url.startsWith('mailto:')) { location.href = url; return; }
  // window.open with noopener always returns null, so a fallback on null would also navigate this tab: click a real link instead
  const a = document.createElement('a');
  a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
  document.body.append(a); a.click(); a.remove();
}

async function askObsidian() {
  const vault = await promptDialog({
    title: 'Your Obsidian vault', label: 'Vault name', placeholder: 'My Vault', confirm: 'Next', hint: 'Asked once and remembered in this browser. Leave empty to use the vault you opened last. Change it later in Settings.',
  });
  if (vault === null) return false;
  const folder = await promptDialog({
    title: 'Folder for saved stories', label: 'Folder in the vault', value: OBSIDIAN_DEFAULT_FOLDER, confirm: 'Save', hint: 'Notes are created here. Leave empty for the vault root.',
  });
  if (folder === null) return false;
  store_set(OBSIDIAN_VAULT_KEY, vault);
  store_set(OBSIDIAN_FOLDER_KEY, folder);
  store_set(OBSIDIAN_ASKED_KEY, '1');
  return true;
}

async function sendToObsidian(dlg) {
  if (store_get(OBSIDIAN_ASKED_KEY) !== '1' && !(await askObsidian())) return;
  const md = markdownOf(item);
  const folder = store_get(OBSIDIAN_FOLDER_KEY);
  const url = obsidianUrl(item, { vault: store_get(OBSIDIAN_VAULT_KEY) || '', folder: folder === null ? OBSIDIAN_DEFAULT_FOLDER : folder, markdown: md });
  await copyText(md);
  if (dlg.open) dlg.close();
  location.href = url;
  toast("If Obsidian didn't open, the note is copied, so paste it in", { timeout: 9000 });
}

async function onClick(e) {
  const dlg = $('#dlg-share');
  if (e.target.closest('[data-close]')) { dlg.close(); return; }
  const b = e.target.closest('[data-share]');
  if (!b || !item) return;
  const id = b.dataset.share;
  const payload = { url: item.url, title: item.title, text: item.summary };
  if (id === 'native') {
    try { await navigator.share({ title: item.title, text: item.title, url: item.url }); dlg.close(); } catch (err) { if (err?.name !== 'AbortError') toast('Sharing was blocked. Pick a target below instead.'); }
    return;
  }
  if (id === 'copy') {
    const ok = await copyText(item.url);
    toast(ok ? 'Link copied' : 'Could not copy. Press and hold the link to copy it.', { tone: ok ? undefined : 'error' });
    if (ok) dlg.close();
    return;
  }
  if (id === 'markdown') {
    const ok = await copyText(markdownOf(item));
    toast(ok ? 'Markdown copied' : 'Could not copy automatically. Open the story and copy its text by hand.', { tone: ok ? undefined : 'error' });
    if (ok) dlg.close();
    return;
  }
  if (id === 'obsidian') { await sendToObsidian(dlg); return; }
  if (id === 'medium') {
    const ok = await copyText(shareClipboardText(payload));
    openWindow(shareUrl('medium', payload));
    toast(ok ? 'Medium has no share link. Title and link are copied: paste them into the new story.' : 'Medium has no share link. Copy the title and link from the story to paste them.', { timeout: 8000 });
    dlg.close();
    return;
  }
  if (id === 'mastodon-reset') { try { localStorage.removeItem(MASTODON_KEY); } catch { /* ignore */ } openShare(item); return; }
  if (id === 'mastodon') {
    let inst = localStorage.getItem(MASTODON_KEY);
    if (!inst) {
      const v = await promptDialog({
        title: 'Your Mastodon server', label: 'Server address', placeholder: 'mastodon.social',
        hint: 'Asked once and remembered in this browser. You can also type @you@server.', confirm: 'Continue',
        validate: (x) => (normalizeInstance(x) ? null : 'Enter a server like mastodon.social or hachyderm.io'),
      });
      inst = normalizeInstance(v);
      if (!inst) return;
      store_set(MASTODON_KEY, inst);
    }
    openWindow(shareUrl('mastodon', payload, { instance: inst }));
    if (dlg.open) dlg.close();
    return;
  }
  const url = shareUrl(id, payload);
  if (url) { openWindow(url); dlg.close(); }
}
