// Config rules (architecture.md section 2): regex on title, summary or both (`in:`).
export function compileRules(rules = []) {
  return rules.flatMap((r) => {
    try { return [{ ...r, re: new RegExp(r.match, 'i') }]; } catch { return []; }
  });
}

/** Mutates item. Returns false when the item must be dropped (action: hide). */
export function applyRules(item, compiled) {
  const texts = { title: item.title ?? '', summary: item.summary ?? '', all: `${item.title}\n${item.summary ?? ''}` };
  for (const r of compiled) {
    if (!r.re.test(texts[r.in] ?? texts.all)) continue;
    if (r.action === 'hide') return false;
    if (r.action === 'highlight') item.highlight = true;
    for (const t of r.add_tags ?? []) if (!item.tags.includes(t)) item.tags.push(t);
  }
  return true;
}
