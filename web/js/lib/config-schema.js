// Pure validation + normalisation of a parsed feeds.yaml object.
// No Node APIs, no DOM. Used by the collector, the builder page and the server.
//
// validateConfig(obj) -> { config, errors: [{path,message}], warnings: [{path,message}] }
// Never throws.

import { detectSource, SOURCE_TYPES, slugify } from './source-detect.js';

export const DEFAULT_SETTINGS = {
  title: 'SignalNews',
  retention_days: 30,
  collect_time: '04:00',
  max_items_per_source: 40,
  transcripts: true,
  full_text: false,
  site_url: '',
  repo: '',
};

const RULE_ACTIONS = ['tag', 'hide', 'highlight'];
const TYPE_KEYS = ['channel', 'playlist', 'search', 'show', 'subreddit', 'repo', 'handle', 'query'];
const SELECTOR_KEYS = ['item', 'title', 'link', 'summary', 'date', 'image'];

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const isStr = (v) => typeof v === 'string' && v.trim() !== '';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

export function normaliseTag(t) {
  return String(t ?? '').trim().toLowerCase().replace(/\s+/g, '-').replace(/[^\p{L}\p{N}_-]+/gu, '');
}

function tagList(v, path, errors) {
  if (v == null) return [];
  if (typeof v === 'string') v = v.split(',');
  if (!Array.isArray(v)) {
    errors.push({ path, message: 'tags must be a list, for example tags: [news, world]' });
    return [];
  }
  const out = [];
  for (const t of v) {
    const n = normaliseTag(t);
    if (n && !out.includes(n)) out.push(n);
  }
  return out;
}

function inferTypeFromKeys(s) {
  if (s.channel || s.playlist) return 'youtube';
  if (s.search) return 'podcast';
  if (s.show) return 'spotify';
  if (s.subreddit) return 'reddit';
  if (s.repo) return 'github';
  if (s.handle) return detectSource(String(s.handle))?.type ?? null;
  if (s.query) return 'google-news';
  return null;
}

function validateSettings(raw, errors, warnings) {
  const s = { ...DEFAULT_SETTINGS };
  if (raw == null) return s;
  if (!isObj(raw)) {
    errors.push({ path: 'settings', message: 'settings must be a mapping (key: value pairs)' });
    return s;
  }
  for (const k of Object.keys(raw)) {
    if (!(k in DEFAULT_SETTINGS) && k !== 'gtm_id') warnings.push({ path: `settings.${k}`, message: `unknown setting "${k}" (ignored)` });
  }
  if (raw.title != null) { if (isStr(raw.title)) s.title = raw.title.trim(); else errors.push({ path: 'settings.title', message: 'title must be text' }); }
  if (raw.retention_days != null) {
    const n = raw.retention_days;
    if (!isNum(n) || !Number.isInteger(n) || n < 1 || n > 365) {
      errors.push({ path: 'settings.retention_days', message: 'retention_days must be a whole number of days between 1 and 365 (30 or 90 recommended)' });
    } else {
      s.retention_days = n;
      if (n !== 30 && n !== 90) warnings.push({ path: 'settings.retention_days', message: `retention_days: ${n} works, but 30 or 90 are the supported presets` });
    }
  }
  if (raw.collect_time != null) {
    if (typeof raw.collect_time === 'string' && /^([01]?\d|2[0-3]):[0-5]\d$/.test(raw.collect_time.trim())) {
      const [h, m] = raw.collect_time.trim().split(':');
      s.collect_time = `${h.padStart(2, '0')}:${m}`;
    } else errors.push({ path: 'settings.collect_time', message: 'collect_time must look like "04:00" (UTC, 24 hour clock, in quotes)' });
  }
  if (raw.max_items_per_source != null) {
    const n = raw.max_items_per_source;
    if (!isNum(n) || !Number.isInteger(n) || n < 1 || n > 500) errors.push({ path: 'settings.max_items_per_source', message: 'max_items_per_source must be a whole number between 1 and 500' });
    else s.max_items_per_source = n;
  }
  for (const k of ['transcripts', 'full_text']) {
    if (raw[k] != null) { if (typeof raw[k] === 'boolean') s[k] = raw[k]; else errors.push({ path: `settings.${k}`, message: `${k} must be true or false` }); }
  }
  for (const k of ['site_url', 'repo']) {
    if (raw[k] != null) { if (typeof raw[k] === 'string') s[k] = raw[k].trim(); else errors.push({ path: `settings.${k}`, message: `${k} must be text` }); }
  }
  if (raw.gtm_id != null && raw.gtm_id !== '') {
    if (typeof raw.gtm_id === 'string' && /^(GTM|G)-[A-Z0-9]{4,}$/.test(raw.gtm_id.trim())) s.gtm_id = raw.gtm_id.trim();
    else errors.push({ path: 'settings.gtm_id', message: 'gtm_id must look like GTM-XXXXXXX (Tag Manager) or G-XXXXXXXXXX (Google Analytics 4)' });
  }
  return s;
}

function validateRules(raw, errors, warnings) {
  const out = [];
  if (raw == null) return out;
  if (!Array.isArray(raw)) { errors.push({ path: 'rules', message: 'rules must be a list' }); return out; }
  raw.forEach((r, i) => {
    const p = `rules[${i}]`;
    if (!isObj(r)) { errors.push({ path: p, message: 'a rule needs name, match and optionally add_tags / action' }); return; }
    if (!isStr(r.match)) { errors.push({ path: `${p}.match`, message: 'rule needs a match: pattern (a regular expression, matched case-insensitively against title + summary)' }); return; }
    try { new RegExp(r.match, 'i'); } catch (e) {
      errors.push({ path: `${p}.match`, message: `match is not a valid regular expression (${String(e.message).replace(/^Invalid regular expression: /, '')}). Remember to double the backslashes inside quotes: "\\\\bAI\\\\b"` });
      return;
    }
    let action = 'tag';
    if (r.action != null) {
      if (RULE_ACTIONS.includes(r.action)) action = r.action;
      else { errors.push({ path: `${p}.action`, message: `action must be one of: hide, highlight, tag (got "${r.action}")` }); return; }
    }
    let where = 'all';
    if (r.in != null) {
      if (['title', 'summary', 'all'].includes(r.in)) where = r.in;
      else { errors.push({ path: `${p}.in`, message: `in must be one of: title, summary, all (got "${r.in}")` }); return; }
    }
    const add_tags = tagList(r.add_tags, `${p}.add_tags`, errors);
    if (action === 'tag' && !add_tags.length) warnings.push({ path: p, message: 'rule has no add_tags and no action, so it does nothing' });
    out.push({ name: isStr(r.name) ? r.name.trim() : `rule-${i + 1}`, match: r.match, add_tags, action, in: where });
  });
  return out;
}

function validateCredibility(raw, errors, warnings) {
  const out = { trusted: [], untrusted: [], satire: [] };
  if (raw == null) return out;
  if (!isObj(raw)) { errors.push({ path: 'credibility', message: 'credibility must have trusted / untrusted / satire lists' }); return out; }
  for (const k of Object.keys(raw)) {
    if (!(k in out)) { warnings.push({ path: `credibility.${k}`, message: `unknown list "${k}" (use trusted, untrusted or satire)` }); continue; }
    if (!Array.isArray(raw[k])) { errors.push({ path: `credibility.${k}`, message: `${k} must be a list of domains, for example [reuters.com]` }); continue; }
    out[k] = [...new Set(raw[k].map((d) => String(d).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '')).filter(Boolean))];
  }
  return out;
}

function validateSource(raw, path, ctx) {
  const { errors, warnings, folderPath, inherited, settings } = ctx;
  if (!isObj(raw)) { errors.push({ path, message: 'a source must be a mapping with at least a url, for example: { name: BBC, url: https://… }' }); return null; }

  const s = {};
  for (const k of Object.keys(raw)) s[k] = raw[k];
  for (const k of ['url', ...TYPE_KEYS]) if (s[k] != null) s[k] = String(s[k]).trim();
  const hasTypeKey = TYPE_KEYS.some((k) => isStr(s[k]));
  const hasUrl = isStr(s.url);

  let type = s.type == null || s.type === '' ? 'auto' : String(s.type).trim().toLowerCase();
  let detected = null;
  if (type !== 'auto' && !SOURCE_TYPES[type]) {
    errors.push({ path: `${path}.type`, message: `unknown type "${s.type}". Use auto or one of: ${Object.keys(SOURCE_TYPES).join(', ')}` });
    return null;
  }
  if (type === 'auto') {
    if (hasUrl) detected = detectSource(s.url);
    else if (hasTypeKey) { const t = inferTypeFromKeys(s); if (t) detected = { type: t }; }
    if (!detected) {
      errors.push({ path, message: 'needs a url, or a type-specific key like channel:, playlist:, search:, show:, subreddit:, repo:, handle: or query:' });
      return null;
    }
    type = detected.type;
    if (type === 'google-news' && hasUrl && !s.query) { errors.push({ path: `${path}.url`, message: `"${s.url}" is not a URL; use type: google-news with query: for searches` }); return null; }
    // fill type keys from detection without overriding the user
    for (const k of TYPE_KEYS) if (!isStr(s[k]) && detected[k]) s[k] = detected[k];
  } else if (hasUrl) {
    const d = detectSource(s.url);
    if (d && d.type === type) for (const k of TYPE_KEYS) if (!isStr(s[k]) && d[k]) s[k] = d[k];
  }

  // required keys for the type
  const need = SOURCE_TYPES[type].keys.filter((k) => k !== 'selectors');
  const optionalQuery = type === 'hackernews';
  if (!optionalQuery && !need.some((k) => isStr(s[k]))) {
    errors.push({ path, message: `type ${type} needs ${need.map((k) => `${k}:`).join(' or ')}` });
    return null;
  }
  if (hasUrl) {
    try { const u = new URL(s.url); if (!/^https?:$/.test(u.protocol)) throw new Error('x'); } catch {
      errors.push({ path: `${path}.url`, message: `"${s.url}" is not a valid http(s) URL` });
      return null;
    }
  }
  if (type === 'hackernews' && !isStr(s.query)) s.query = 'frontpage';

  const own = tagList(s.tags, `${path}.tags`, errors);
  const tags = [...new Set([...inherited, ...own])];

  let name = isStr(s.name) ? s.name.trim() : null;
  const autoName = !name;
  if (!name) {
    name = detected?.name ?? null;
    if (!name && hasUrl) { try { name = new URL(s.url).hostname.replace(/^www\./, ''); } catch { /* */ } }
    if (!name) name = s.channel || s.playlist || s.search || s.show || s.subreddit || s.repo || s.handle || s.query || type;
  }

  const out = {
    id: isStr(s.id) ? slugify(s.id) : slugify(`${folderPath} ${name}`),
    explicitId: isStr(s.id),
    name,
    autoName,
    type,
    url: hasUrl ? s.url : null,
    tags,
    folder: folderPath,
    enabled: s.enabled === undefined ? true : s.enabled !== false && s.enabled !== 'false',
    max_items: settings.max_items_per_source,
    weight: 1,
    credibility: null,
    full_text: settings.full_text,
    transcripts: settings.transcripts,
  };
  for (const k of TYPE_KEYS) if (isStr(s[k])) out[k] = s[k];
  if (s.enabled !== undefined && typeof s.enabled !== 'boolean') warnings.push({ path: `${path}.enabled`, message: 'enabled should be true or false' });

  if (s.max_items != null) {
    if (isNum(s.max_items) && Number.isInteger(s.max_items) && s.max_items >= 1 && s.max_items <= 500) out.max_items = s.max_items;
    else errors.push({ path: `${path}.max_items`, message: 'max_items must be a whole number between 1 and 500' });
  }
  if (s.weight != null) {
    if (isNum(s.weight) && s.weight >= 0.5 && s.weight <= 3) out.weight = s.weight;
    else errors.push({ path: `${path}.weight`, message: 'weight must be a number between 0.5 and 3' });
  }
  if (s.credibility != null) {
    if (isNum(s.credibility) && s.credibility >= 0 && s.credibility <= 100) out.credibility = s.credibility;
    else errors.push({ path: `${path}.credibility`, message: 'credibility must be a number between 0 and 100' });
  }
  for (const k of ['full_text', 'transcripts']) {
    if (s[k] != null) { if (typeof s[k] === 'boolean') out[k] = s[k]; else errors.push({ path: `${path}.${k}`, message: `${k} must be true or false` }); }
  }
  if (s.selectors != null) {
    if (!isObj(s.selectors)) errors.push({ path: `${path}.selectors`, message: 'selectors must be a mapping with item, title, link, summary, date, image' });
    else {
      const sel = {};
      for (const k of Object.keys(s.selectors)) {
        if (!SELECTOR_KEYS.includes(k)) warnings.push({ path: `${path}.selectors.${k}`, message: `unknown selector "${k}" (use ${SELECTOR_KEYS.join(', ')})` });
        else if (isStr(s.selectors[k])) sel[k] = s.selectors[k];
      }
      if (!sel.item) errors.push({ path: `${path}.selectors.item`, message: 'selectors needs item: (the CSS selector for one article block)' });
      else out.selectors = sel;
    }
  }
  if (s.kind && type === 'github') out.kind = String(s.kind);
  if (s.min_points != null && isNum(s.min_points)) out.min_points = s.min_points;
  if (s.lang) out.lang = String(s.lang);
  if (s.region) out.region = String(s.region);
  return out;
}

export function validateConfig(obj) {
  const errors = [];
  const warnings = [];
  const config = { settings: { ...DEFAULT_SETTINGS }, rules: [], credibility: { trusted: [], untrusted: [], satire: [] }, folders: [], sources: [] };
  try {
    if (obj == null || obj === '') {
      errors.push({ path: '', message: 'the file is empty. Start with settings: and folders: (see docs/architecture.md section 2)' });
      return { config, errors, warnings };
    }
    if (!isObj(obj)) {
      errors.push({ path: '', message: 'the top level of feeds.yaml must be a mapping with settings:, rules:, credibility: and folders:' });
      return { config, errors, warnings };
    }
    for (const k of Object.keys(obj)) {
      if (!['settings', 'rules', 'credibility', 'folders'].includes(k)) warnings.push({ path: k, message: `unknown top-level key "${k}" (ignored)` });
    }
    config.settings = validateSettings(obj.settings, errors, warnings);
    config.rules = validateRules(obj.rules, errors, warnings);
    config.credibility = validateCredibility(obj.credibility, errors, warnings);

    const usedIds = new Map();
    const walk = (list, basePath, parentPath, inherited) => {
      const nodes = [];
      if (list == null) return nodes;
      if (!Array.isArray(list)) { errors.push({ path: basePath, message: 'folders must be a list' }); return nodes; }
      list.forEach((f, i) => {
        const p = `${basePath}[${i}]`;
        if (!isObj(f)) { errors.push({ path: p, message: 'a folder needs a name: and sources: (or nested folders:)' }); return; }
        if (!isStr(f.name)) { errors.push({ path: `${p}.name`, message: 'folder needs a name' }); return; }
        const name = f.name.trim();
        const path = parentPath ? `${parentPath}/${name}` : name;
        const tags = [...new Set([...inherited, ...tagList(f.tags, `${p}.tags`, errors)])];
        const node = { name, path, tags, children: [], sources: [] };
        if (f.sources != null && !Array.isArray(f.sources)) errors.push({ path: `${p}.sources`, message: 'sources must be a list' });
        const srcs = Array.isArray(f.sources) ? f.sources : [];
        srcs.forEach((raw, j) => {
          const sp = `${p}.sources[${j}]`;
          const src = validateSource(raw, sp, { errors, warnings, folderPath: path, inherited: tags, settings: config.settings });
          if (!src) return;
          let id = src.id;
          if (usedIds.has(id)) {
            if (src.explicitId) errors.push({ path: `${sp}.id`, message: `duplicate id "${id}" (also used at ${usedIds.get(id)})` });
            let n = 2;
            while (usedIds.has(`${src.id}-${n}`)) n++;
            id = `${src.id}-${n}`;
            if (!src.explicitId) warnings.push({ path: sp, message: `id "${src.id}" already taken, using "${id}". Set id: to keep it stable` });
          }
          usedIds.set(id, sp);
          src.id = id;
          delete src.explicitId;
          config.sources.push(src);
          node.sources.push(id);
        });
        node.children = walk(f.folders, `${p}.folders`, path, tags);
        nodes.push(node);
      });
      return nodes;
    };
    if (obj.folders == null) warnings.push({ path: 'folders', message: 'no folders defined, so there is nothing to collect' });
    config.folders = walk(obj.folders, 'folders', '', []);
    if (obj.folders != null && !config.sources.length && !errors.length) warnings.push({ path: 'folders', message: 'no sources found in any folder' });
  } catch (e) {
    errors.push({ path: '', message: `unexpected problem while validating: ${e.message}` });
  }
  return { config, errors, warnings };
}
