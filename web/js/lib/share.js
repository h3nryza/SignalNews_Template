// Share-intent URL builders. Pure: no DOM, no window. Every builder takes
// { url, title, text? } and returns a URL string (or null when the target has no intent).

const enc = encodeURIComponent;
const clean = (s, max = 280) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export function normalizeInstance(input) {
  let s = String(input ?? '').trim().toLowerCase();
  if (!s) return null;
  s = s.replace(/^@?[^@\s]+@(?=[^@\s]+$)/, ''); // "@me@mastodon.social" -> "mastodon.social"
  s = s.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?$/.test(s)) return null;
  return s;
}

export const SHARE_GROUPS = [
  { id: 'share', label: 'Share' },
  { id: 'save', label: 'Save to' },
  { id: 'copy', label: 'Copy' },
];

export const SHARE_TARGETS = [
  { id: 'x', label: 'X', icon: 'i-xlogo', group: 'share' },
  { id: 'facebook', label: 'Facebook', icon: 'i-facebook', group: 'share' },
  { id: 'linkedin', label: 'LinkedIn', icon: 'i-linkedin', group: 'share' },
  { id: 'reddit', label: 'Reddit', icon: 'i-reddit', group: 'share' },
  { id: 'whatsapp', label: 'WhatsApp', icon: 'i-whatsapp', group: 'share' },
  { id: 'telegram', label: 'Telegram', icon: 'i-telegram', group: 'share' },
  { id: 'bluesky', label: 'Bluesky', icon: 'i-bluesky', group: 'share' },
  { id: 'mastodon', label: 'Mastodon', icon: 'i-mastodon', group: 'share' },
  { id: 'email', label: 'Email', icon: 'i-mail', group: 'share' },
  { id: 'hackernews', label: 'Hacker News', icon: 'i-hn', group: 'share' },
  { id: 'medium', label: 'Medium', icon: 'i-medium', group: 'share' },
  { id: 'obsidian', label: 'Obsidian', icon: 'i-obsidian', group: 'save' },
  { id: 'copy', label: 'Copy link', icon: 'i-link', group: 'copy' },
  { id: 'markdown', label: 'Copy as Markdown', icon: 'i-markdown', group: 'copy' },
];

export const OBSIDIAN_VAULT_KEY = 'signaldesk:obsidian:vault';
export const OBSIDIAN_FOLDER_KEY = 'signaldesk:obsidian:folder';
export const OBSIDIAN_ASKED_KEY = 'signaldesk:obsidian:asked';
export const OBSIDIAN_DEFAULT_FOLDER = 'SignalNews';
export const OBSIDIAN_MAX_URI = 6000;

export function shareUrl(target, { url, title, text } = {}, opts = {}) {
  const u = String(url ?? '');
  const t = clean(title);
  const body = clean(text, 600);
  switch (target) {
    case 'x': return `https://x.com/intent/post?text=${enc(t)}&url=${enc(u)}`;
    case 'facebook': return `https://www.facebook.com/sharer/sharer.php?u=${enc(u)}`;
    case 'linkedin': return `https://www.linkedin.com/sharing/share-offsite/?url=${enc(u)}`;
    case 'reddit': return `https://www.reddit.com/submit?url=${enc(u)}&title=${enc(t)}`;
    case 'whatsapp': return `https://wa.me/?text=${enc(t ? `${t} ${u}` : u)}`;
    case 'telegram': return `https://t.me/share/url?url=${enc(u)}&text=${enc(t)}`;
    case 'bluesky': return `https://bsky.app/intent/compose?text=${enc(t ? `${t} ${u}` : u)}`;
    case 'mastodon': {
      const inst = normalizeInstance(opts.instance);
      if (!inst) return null;
      return `https://${inst}/share?text=${enc(t ? `${t} ${u}` : u)}`;
    }
    case 'email': {
      const b = [body, u].filter(Boolean).join('\n\n');
      return `mailto:?subject=${enc(t)}&body=${enc(b)}`;
    }
    case 'hackernews': return `https://news.ycombinator.com/submitlink?u=${enc(u)}&t=${enc(t)}`;
    case 'medium': return 'https://medium.com/new-story'; // no share intent: caller copies title + link first
    default: return null;
  }
}

/** The text copied to the clipboard for Medium (and as a generic fallback). */
export function shareClipboardText({ url, title } = {}) {
  const t = clean(title);
  return t ? `${t}\n${url ?? ''}` : String(url ?? '');
}

// ---------- Markdown, Obsidian ----------

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const mdEscape = (s) => oneLine(s).replace(/([\\[\]])/g, '\\$1');

/**
 * The story as Markdown: title, link, source, date, summary, tags and a trust line.
 * ctx: { source: string, flagLabels: { flag: [label] }, tags: string[] (extra user tags) }
 */
export function toMarkdown(item = {}, ctx = {}) {
  const title = oneLine(item.title) || 'Untitled';
  const url = String(item.url ?? '');
  const lines = [`# ${title}`, ''];
  if (url) lines.push(`[${mdEscape(title)}](${url.replace(/\)/g, '%29')})`, '');
  const meta = [];
  const source = oneLine(ctx.source);
  if (source) meta.push(`**Source:** ${source}`);
  const iso = item.published || item.fetched;
  if (iso && !Number.isNaN(Date.parse(iso))) meta.push(`**Date:** ${new Date(iso).toISOString().slice(0, 10)}`);
  if (meta.length) lines.push(meta.join(' · '), '');
  const summary = String(item.summary ?? '').trim();
  if (summary) lines.push(summary, '');
  const tags = [...new Set([...(item.tags || []), ...(ctx.tags || [])].map((t) => String(t).trim().replace(/^#/, '').replace(/\s+/g, '-')).filter(Boolean))];
  if (tags.length) lines.push(`**Tags:** ${tags.map((t) => `#${t}`).join(' ')}`, '');
  const cred = item.scores?.credibility;
  if (typeof cred === 'number') {
    const flags = (item.scores?.flags || []).map((f) => ctx.flagLabels?.[f]?.[0] || String(f).replace(/-/g, ' '));
    lines.push(`Trust: credibility ${cred}/100${flags.length ? ` (${flags.join(', ')})` : ''}`, '');
  }
  return `${lines.join('\n').trim()}\n`;
}

const cleanSeg = (t, max) => oneLine(t).replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, max).trim();

/** File names for Obsidian: no \ / : * ? " < > |, no control chars, max 120 chars. */
export function safeFileName(title, max = 120) {
  return cleanSeg(title, max) || 'Untitled';
}

const noHalf = (s) => s.replace(/[\ud800-\udbff]$/, '');

/**
 * obsidian://new URL. opts: { vault, folder (default "SignalNews"; '' = vault root), markdown, ctx, maxLength }.
 * The note is truncated (the link sits near the top, so it survives) to keep the URI under maxLength.
 */
export function obsidianUrl(item = {}, opts = {}) {
  const max = opts.maxLength ?? OBSIDIAN_MAX_URI;
  const folder = String(opts.folder ?? OBSIDIAN_DEFAULT_FOLDER).split('/').map((p) => cleanSeg(p, 60)).filter(Boolean).join('/');
  const file = [folder, safeFileName(item.title)].filter(Boolean).join('/');
  const vault = oneLine(opts.vault);
  const head = `obsidian://new?${vault ? `vault=${enc(vault)}&` : ''}file=${enc(file)}&content=`;
  const md = opts.markdown ?? toMarkdown(item, opts.ctx);
  if ((head + enc(md)).length <= max) return head + enc(md);
  const mark = '\n\n…(shortened)\n';
  let lo = 0; let hi = md.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if ((head + enc(noHalf(md.slice(0, mid)) + mark)).length <= max) lo = mid; else hi = mid - 1;
  }
  const body = noHalf(md.slice(0, lo)) + mark;
  // keep the link even in the worst case
  if (item.url && !body.includes(item.url)) return head + enc(`# ${oneLine(item.title).slice(0, 200)}\n\n${item.url}\n`);
  return head + enc(body);
}
