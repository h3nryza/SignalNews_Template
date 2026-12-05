// Load feeds.yaml, map validation errors to line numbers, normalise.
import { promises as fs } from 'node:fs';
import * as yaml from 'js-yaml';
import { validateConfig } from '../../web/js/lib/config-schema.js';

const indentOf = (l) => l.match(/^ */)[0].length;
const isBlank = (l) => /^\s*(#.*)?$/.test(l);

/** Best-effort: find the 1-based line of a path like folders[1].sources[0].url inside YAML text. */
export function lineForPath(text, p) {
  const lines = text.split(/\r?\n/);
  if (!p) return 1;
  const segs = [...p.matchAll(/([^.[\]]+)|\[(\d+)\]/g)].map((m) => (m[2] !== undefined ? Number(m[2]) : m[1]));
  let start = 0;
  let end = lines.length;
  let line = 1;
  for (const seg of segs) {
    if (typeof seg === 'string') {
      let found = -1;
      let blockIndent = Infinity;
      for (let i = start; i < end; i++) if (!isBlank(lines[i])) blockIndent = Math.min(blockIndent, indentOf(lines[i].replace(/^(\s*)- /, '$1  ')));
      for (let i = start; i < end; i++) {
        const l = lines[i];
        if (isBlank(l)) continue;
        const stripped = l.replace(/^(\s*)- /, '$1  ');
        if (indentOf(stripped) === blockIndent && new RegExp(`^\\s*${seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:`).test(stripped)) { found = i; break; }
      }
      if (found < 0) break;
      const ind = indentOf(lines[found].replace(/^(\s*)- /, '$1  '));
      let e = found + 1;
      while (e < end && (isBlank(lines[e]) || indentOf(lines[e]) > ind || (indentOf(lines[e]) === ind && /^\s*- /.test(lines[e]) && !/^\s*- /.test(lines[found]) && false))) e++;
      // list items may sit at the same indent as their key
      while (e < end && indentOf(lines[e]) === ind && /^\s*- /.test(lines[e])) { e++; while (e < end && (isBlank(lines[e]) || indentOf(lines[e]) > ind)) e++; }
      line = found + 1;
      start = found + 1;
      end = e;
    } else {
      const items = [];
      let itemIndent = null;
      for (let i = start; i < end; i++) {
        const l = lines[i];
        if (isBlank(l) || !/^\s*- /.test(l)) continue;
        if (itemIndent === null) itemIndent = indentOf(l);
        if (indentOf(l) === itemIndent) items.push(i);
      }
      if (seg >= items.length) break;
      const s = items[seg];
      const e = seg + 1 < items.length ? items[seg + 1] : end;
      line = s + 1;
      start = s;
      end = e;
      // after entering a list item, the first line holds "- key: v"; keep it in range
    }
  }
  return line;
}

export function parseConfigText(text, file = 'feeds.yaml') {
  let doc;
  try {
    doc = yaml.load(text, { filename: file });
  } catch (e) {
    const line = e.mark ? e.mark.line + 1 : null;
    return { config: null, errors: [{ path: '', line, message: `YAML syntax error${line ? ` on line ${line}` : ''}: ${e.reason ?? e.message}` }], warnings: [] };
  }
  const res = validateConfig(doc);
  const addLine = (x) => ({ ...x, line: lineForPath(text, x.path) });
  return { config: res.config, errors: res.errors.map(addLine), warnings: res.warnings.map(addLine) };
}

export async function loadConfig(file) {
  let text;
  try { text = await fs.readFile(file, 'utf8'); } catch (e) {
    return { config: null, errors: [{ path: '', line: null, message: `cannot read ${file}: ${e.code === 'ENOENT' ? 'file not found' : e.message}` }], warnings: [] };
  }
  return parseConfigText(text, file);
}

export function formatIssue(file, x, kind) {
  const where = `${file}${x.line ? `:${x.line}` : ''}`;
  return `${kind} ${where}  ${x.path ? `${x.path}: ` : ''}${x.message}`;
}
