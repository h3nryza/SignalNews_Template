// Visual filter builder <-> query string. Pure. The builder edits a model; the model is
// written as a query (architecture.md section 7) so the text box and builder never disagree.

import { parseQuery, astToQuery, quoteValue } from './query.js';

export function emptyModel() {
  return {
    text: '', tags: [], notTags: [], folders: [], sources: [], types: [],
    cred: 0, imp: 0, size: 0, hasMedia: false, hasTranscript: false,
    read: 'any', starred: false, later: false, rest: '',
  };
}

const MULTI = { tag: 'tags', folder: 'folders', source: 'sources', type: 'types' };
const NUM = { credibility: 'cred', importance: 'imp', size: 'size' };

function anyOf(field, values) {
  const parts = values.map((v) => `${field}:${quoteValue(v)}`);
  if (parts.length <= 1) return parts.join('');
  return `(${parts.join(' OR ')})`;
}

export function modelToQuery(m) {
  const model = { ...emptyModel(), ...(m || {}) };
  const out = [];
  if (model.text.trim()) out.push(model.text.trim());
  if (model.folders.length) out.push(anyOf('folder', model.folders));
  if (model.sources.length) out.push(anyOf('source', model.sources));
  if (model.tags.length) out.push(anyOf('tag', model.tags));
  for (const t of model.notTags) out.push(`-tag:${quoteValue(t)}`);
  if (model.types.length) out.push(anyOf('type', model.types));
  if (model.cred > 0) out.push(`cred>=${model.cred}`);
  if (model.imp > 0) out.push(`imp>=${model.imp}`);
  if (model.size > 1) out.push(`size>=${model.size}`);
  if (model.hasMedia) out.push('has:media');
  if (model.hasTranscript) out.push('has:transcript');
  if (model.read === 'unread') out.push('is:unread');
  if (model.read === 'read') out.push('is:read');
  if (model.starred) out.push('is:starred');
  if (model.later) out.push('is:later');
  if (model.rest.trim()) out.push(model.rest.trim());
  return out.join(' ');
}

function sameFieldOr(node) {
  if (node.type !== 'or' || !node.children.every((c) => c.type === 'term')) return null;
  const f = node.children[0].field;
  if (!MULTI[f] || !node.children.every((c) => c.field === f)) return null;
  return { key: MULTI[f], values: node.children.map((c) => c.value) };
}

/** Parse a query into the builder model; anything the builder cannot show goes to `rest`. */
export function queryToModel(str) {
  const model = emptyModel();
  const ast = parseQuery(str);
  const kids = ast.type === 'and' ? ast.children : ast.type === 'all' ? [] : [ast];
  const rest = []; const text = [];
  for (const k of kids) {
    if (k.type === 'term') {
      const f = k.field;
      if (f === 'text') { text.push(k.quoted || /\s/.test(k.value) ? `"${k.value}"` : k.value); continue; }
      if (MULTI[f] && !model[MULTI[f]].length) { model[MULTI[f]].push(k.value); continue; }
      if (NUM[f] && (k.op === '>=' || k.op === '>') && !model[NUM[f]]) {
        model[NUM[f]] = k.op === '>' ? k.value + 1 : k.value; continue;
      }
      if (f === 'has' && k.value === 'media') { model.hasMedia = true; continue; }
      if (f === 'has' && k.value === 'transcript') { model.hasTranscript = true; continue; }
      if (f === 'is' && (k.value === 'unread' || k.value === 'read') && model.read === 'any') { model.read = k.value; continue; }
      if (f === 'is' && k.value === 'starred') { model.starred = true; continue; }
      if (f === 'is' && k.value === 'later') { model.later = true; continue; }
    } else if (k.type === 'not' && k.child.type === 'term' && k.child.field === 'tag') {
      model.notTags.push(k.child.value); continue;
    } else {
      const multi = sameFieldOr(k);
      if (multi && !model[multi.key].length) { model[multi.key].push(...multi.values); continue; }
    }
    rest.push(astToQuery(k, false));
  }
  model.text = text.join(' ');
  model.rest = rest.join(' ');
  return model;
}

/** Number of active builder constraints (for the filter button badge). */
export function activeCount(m) {
  const x = { ...emptyModel(), ...(m || {}) };
  return [x.text.trim(), x.rest.trim()].filter(Boolean).length + x.tags.length + x.notTags.length
    + x.folders.length + x.sources.length + x.types.length
    + (x.cred > 0) + (x.imp > 0) + (x.size > 1) + x.hasMedia + x.hasTranscript
    + (x.read !== 'any') + x.starred + x.later;
}
