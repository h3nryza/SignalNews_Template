// Best-effort YouTube transcripts. Returns text or null; throws only on blocking so callers can count it.
const HEADERS = { cookie: 'CONSENT=YES+1; SOCS=CAI', 'accept-language': 'en-US,en;q=0.9' };

function extractJsonArray(html, key) {
  const i = html.indexOf(`"${key}":`);
  if (i < 0) return null;
  const start = html.indexOf('[', i);
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let j = start; j < html.length; j++) {
    const ch = html[j];
    if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === '[') depth++;
    else if (ch === ']') { depth--; if (depth === 0) { try { return JSON.parse(html.slice(start, j + 1)); } catch { return null; } } }
  }
  return null;
}

export function transcriptFromJson3(json) {
  const parts = [];
  for (const ev of json?.events ?? []) {
    if (!ev.segs) continue;
    const line = ev.segs.map((s) => s.utf8 ?? '').join('').replace(/\s+/g, ' ').trim();
    if (line) parts.push(line);
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

export function transcriptFromXml(xml) {
  const out = [];
  for (const m of xml.matchAll(/<(?:text|p)\b[^>]*>([\s\S]*?)<\/(?:text|p)>/g)) {
    const t = m[1].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
    if (t) out.push(t);
  }
  return out.join(' ').trim();
}

export async function fetchTranscript(ctx, videoId, { maxChars = 20000 } = {}) {
  const page = await ctx.http.get(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&hl=en`, { headers: HEADERS, accept: 'text/html', retries: 0 });
  const tracks = extractJsonArray(page.text, 'captionTracks');
  if (!tracks?.length) return null; // no captions (or blocked / consent page)
  const pick = tracks.find((t) => /^en/.test(t.languageCode) && t.kind !== 'asr') || tracks.find((t) => /^en/.test(t.languageCode)) || tracks[0];
  if (!pick?.baseUrl) return null;
  const base = pick.baseUrl.replace(/\\u0026/g, '&');
  let text = '';
  try {
    const j = await ctx.http.json(`${base}&fmt=json3`, { headers: HEADERS, retries: 0 });
    text = transcriptFromJson3(j);
  } catch { /* fall back to XML */ }
  if (!text) {
    const x = await ctx.http.get(base, { headers: HEADERS, retries: 0 });
    text = transcriptFromXml(x.text);
  }
  if (!text) {
    const e = new Error('caption download returned an empty body (YouTube requires a proof-of-origin token)');
    e.blocked = true;
    throw e;
  }
  return text.slice(0, maxChars);
}
