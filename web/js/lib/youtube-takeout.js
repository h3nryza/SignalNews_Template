// Google Takeout "YouTube and YouTube Music -> subscriptions" parser. Pure.
// subscriptions.csv columns, in this order whatever the language: Channel Id, Channel Url, Channel Title.

const CID = /UC[\w-]{22}/;

/** RFC 4180-ish CSV: quoted fields, "" escapes, CRLF/LF, newlines inside quotes, BOM. */
export function parseCsv(text) {
  const s = String(text ?? '').replace(/^﻿/, '');
  const rows = []; let row = []; let cur = ''; let q = false; let any = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
    } else if (c === '"' && cur === '') { q = true; any = true; }
    else if (c === ',') { row.push(cur); cur = ''; any = true; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      if (any || cur !== '') { row.push(cur); rows.push(row); }
      row = []; cur = ''; any = false;
    } else { cur += c; any = true; }
  }
  if (any || cur !== '') { row.push(cur); rows.push(row); }
  return rows;
}

/** -> { channels: [{ id, url, title }], skipped, error? } */
export function parseTakeoutSubscriptions(text) {
  const rows = parseCsv(text);
  if (!rows.length) return { channels: [], skipped: 0, error: 'That file is empty.' };
  const channels = []; const seen = new Set(); let skipped = 0;
  rows.forEach((r, i) => {
    const [a = '', b = '', ...rest] = r.map((x) => x.trim());
    const title = rest.join(',').trim();
    const id = (a.match(/^UC[\w-]{22}$/) || b.match(/\/channel\/(UC[\w-]{22})/) || [])[1] || (CID.test(a) && a.match(CID)[0]) || '';
    if (!id) { if (i > 0) skipped++; return; }          // row 0 is the (localised) header
    if (seen.has(id)) return;
    seen.add(id);
    channels.push({ id, url: b || `https://www.youtube.com/channel/${id}`, title: title || id });
  });
  if (!channels.length) return { channels, skipped, error: 'No YouTube channels found. Use the subscriptions.csv from Takeout (columns: Channel Id, Channel Url, Channel Title).' };
  return { channels, skipped };
}

/** UC id behind a `channel:` value (UC id or /channel/ URL), else null (handles cannot be resolved offline). */
export function channelIdOf(value) {
  const m = String(value ?? '').match(CID);
  return m ? m[0] : null;
}

/** Split channels into new ones and ones already followed (by UC id). existing: iterable of `channel:` values. */
export function dedupeChannels(channels, existing) {
  const have = new Set([...existing].map(channelIdOf).filter(Boolean));
  const fresh = []; const dupes = [];
  for (const c of channels) (have.has(c.id) ? dupes : fresh).push(c);
  return { fresh, dupes };
}
