// Text-to-speech helpers: rank Web Speech voices and chunk text. Pure (voices are plain
// objects shaped like SpeechSynthesisVoice: { name, lang, localService, default, voiceURI }).

const QUALITY = [
  [/natural/i, 60], [/neural/i, 55], [/premium/i, 50], [/enhanced/i, 45], [/siri/i, 42],
  [/google/i, 35], [/online/i, 20], [/wavenet|studio|journey|polyglot/i, 50],
];
const POOR = [/compact/i, /espeak/i, /\bmbrola\b/i, /novelty/i, /whisper|bells|bad news|boing|bubbles|cellos|jester|organ|trinoids|zarvox|superstar|wobble|albert|bahh|fred|junior|ralph|kathy|good news/i];

export function langBase(l) { return String(l || '').toLowerCase().replace('_', '-').split('-')[0]; }

/** Score one voice for a target language (e.g. 'en' or 'en-GB'). */
export function scoreVoice(v, lang = 'en', uiLang = 'en') {
  if (!v || typeof v.name !== 'string') return -Infinity;
  let s = 0;
  const vl = String(v.lang || '').toLowerCase().replace('_', '-');
  const want = String(lang || uiLang || 'en').toLowerCase().replace('_', '-');
  if (vl === want) s += 100;
  else if (langBase(vl) === langBase(want)) s += 80;
  else if (langBase(vl) === langBase(uiLang)) s += 30;
  else s -= 100;
  for (const [re, pts] of QUALITY) if (re.test(v.name)) { s += pts; break; }
  if (POOR.some((re) => re.test(v.name))) s -= 70;
  if (v.default) s += 4;
  if (v.localService) s += 2; // local voices do not stop mid-sentence on network hiccups
  return s;
}

/** Sort voices best-first for the item language, falling back to the UI language. */
export function rankVoices(voices, lang, uiLang = 'en') {
  const list = Array.isArray(voices) ? voices.filter((v) => v && typeof v.name === 'string') : [];
  return list
    .map((v, i) => ({ v, i, s: scoreVoice(v, lang || uiLang, uiLang) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.v);
}

export function bestVoice(voices, lang, uiLang = 'en', preferredName = null) {
  const list = Array.isArray(voices) ? voices : [];
  if (preferredName) {
    const p = list.find((v) => v && v.name === preferredName);
    if (p && langBase(p.lang) === langBase(lang || uiLang)) return p;
  }
  return rankVoices(list, lang, uiLang)[0] || null;
}

/** Friendly label: 'Samantha (Enhanced) - English (US)'. */
export function voiceLabel(v) {
  if (!v) return 'System default';
  const name = String(v.name).replace(/^Microsoft\s+/, '').replace(/\s+Online\s*\(Natural\)/i, ' (Natural)');
  return `${name} · ${v.lang || ''}`.trim();
}

/**
 * Split text into speakable chunks at sentence boundaries, each <= max chars
 * (Chrome stops utterances after ~15 seconds, roughly 200-250 characters).
 */
export function chunkText(text, max = 220) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?…]+(?:[.!?…]+["'”’)\]]*|$)\s*/g) || [clean];
  const out = [];
  let cur = '';
  const push = () => { if (cur.trim()) out.push(cur.trim()); cur = ''; };
  for (const sRaw of sentences) {
    const s = sRaw.trim();
    if (!s) continue;
    if (s.length > max) {
      push();
      // split long sentences at commas/semicolons, then at spaces
      let rest = s;
      while (rest.length > max) {
        let cut = Math.max(rest.lastIndexOf(', ', max), rest.lastIndexOf('; ', max), rest.lastIndexOf(': ', max));
        if (cut < max * 0.4) cut = rest.lastIndexOf(' ', max);
        if (cut <= 0) cut = max;
        out.push(rest.slice(0, cut + 1).trim());
        rest = rest.slice(cut + 1).trim();
      }
      if (rest) cur = rest;
      continue;
    }
    if ((cur + ' ' + s).trim().length > max) push();
    cur = cur ? `${cur} ${s}` : s;
  }
  push();
  return out;
}

/** Estimated seconds to speak text at a rate (about 15 chars/sec at 1x). */
export function estimateSeconds(text, rate = 1) {
  return Math.round(String(text ?? '').length / (15 * (Number(rate) || 1)));
}
