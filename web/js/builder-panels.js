// Rules, credibility ("Trust") and Settings tabs.

import { h, icon, field, chipInput, segmented, switchInput, normaliseDomain, plural, toast } from './builder-dom.js';
import * as M from './lib/yaml-model.js';

export function compileRule(match) {
  if (!String(match ?? '').trim()) return { error: 'Add a pattern. Words separated by | match any of them, for example: sponsored|advertorial' };
  try { return { re: new RegExp(match, 'i') }; } catch (e) {
    return { error: `Not a valid pattern: ${String(e.message).replace(/^Invalid regular expression: /, '').replace(/^\/.*\/[a-z]*: /, '')}` };
  }
}

/** Run the rules over a headline the way the collector does. */
export function testRules(rules, text) {
  const fired = []; const tags = new Set(); let hide = false; let highlight = false;
  for (const r of rules) {
    const c = compileRule(r.match);
    if (!c.re || !text) continue;
    if (c.re.test(text)) {
      fired.push(r._id);
      (r.add_tags || []).forEach((t) => tags.add(t));
      if (r.action === 'hide') hide = true;
      if (r.action === 'highlight') highlight = true;
    }
  }
  return { fired, tags: [...tags], hide, highlight };
}

const PRESETS = [
  { label: 'Hide sponsored posts', rule: { name: 'No sponsored content', match: '\\b(sponsored|advertorial|partner content)\\b', action: 'hide' } },
  { label: 'Highlight breaking news', rule: { name: 'Breaking news', match: '^(breaking|live)\\b', action: 'highlight' } },
  { label: 'Tag AI stories', rule: { name: 'AI', match: '\\b(AI|LLMs?|GPT-?\\d*|Claude|OpenAI|Anthropic)\\b', add_tags: ['ai'] } },
  { label: 'Tag security stories', rule: { name: 'Security', match: '\\b(CVE-\\d+|ransomware|breach|zero-day|malware)\\b', add_tags: ['security'] } },
];

export function renderRulesPanel(root, ctx) {
  const cfg = ctx.state.config;
  root.replaceChildren();
  const testInput = h('input', { class: 'input', id: 'rule-test', type: 'text', value: ctx.state.ui.sample || '', placeholder: 'Breaking: new LLM beats GPT-5 on benchmark', autocomplete: 'off', 'aria-describedby': 'rule-test-out' });
  const testOut = h('div', { class: 'tester__out', id: 'rule-test-out', role: 'status', 'aria-live': 'polite' });
  const cards = h('div', { class: 'rules' });
  const badges = new Map();

  const runTester = () => {
    const text = testInput.value;
    ctx.state.ui.sample = text;
    const res = testRules(cfg.rules, text);
    for (const [id, b] of badges) {
      const on = res.fired.includes(id);
      b.replaceChildren(...(text.trim() ? [icon(on ? 'check' : 'close', 'icon--sm'), on ? 'Fires' : 'No match'] : []));
      b.className = `badge ${text.trim() ? (on ? 'badge--ok' : '') : ''}`;
      b.hidden = !text.trim();
      b.closest('.rule')?.classList.toggle('is-firing', on && !!text.trim());
    }
    if (!text.trim()) { testOut.replaceChildren(h('span', { class: 'hint' }, 'Type a headline to see which rules fire.')); return; }
    if (!res.fired.length) { testOut.replaceChildren(h('span', null, 'No rule matches this headline.')); return; }
    const bits = [];
    if (res.tags.length) bits.push(h('span', null, 'tagged ', ...res.tags.map((t) => h('span', { class: 'tagchip tagchip--static' }, t))));
    if (res.highlight) bits.push(h('span', { class: 'badge badge--accent' }, 'highlighted'));
    if (res.hide) bits.push(h('span', { class: 'badge badge--bad' }, 'hidden from the reader'));
    testOut.replaceChildren(h('span', null, `${plural(res.fired.length, 'rule')} fire${res.fired.length === 1 ? 's' : ''}: `), ...bits.flatMap((b, i) => (i ? [' and ', b] : [b])));
  };
  testInput.addEventListener('input', runTester);

  root.append(
    h('div', { class: 'panelhead' }, h('h2', null, 'Rules'), h('p', { class: 'panelhead__sub' }, 'Rules run in order on every story, matching the title and summary without caring about capitals. Use them to tag topics, highlight what matters or hide what does not.')),
    h('div', { class: 'tester card' },
      h('label', { class: 'label', for: 'rule-test' }, 'Try a headline'),
      testInput, testOut));

  function ruleCard(r, i) {
    const nameId = `rule-${r._id}-name`; const matchId = `rule-${r._id}-match`;
    const nameInp = h('input', { class: 'input', id: nameId, type: 'text', value: r.name ?? '', autocomplete: 'off', dataset: { field: 'name' } });
    nameInp.addEventListener('input', () => { ctx.touch(`rn-${r._id}`); r.name = nameInp.value; ctx.changed(); });
    const err = h('p', { class: 'field-error', id: `${matchId}-err`, hidden: true });
    const matchInp = h('input', { class: 'input input--mono', id: matchId, type: 'text', value: r.match ?? '', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'sponsored|advertorial', dataset: { field: 'match' }, 'aria-describedby': `${matchId}-err` });
    const check = () => { const c = compileRule(matchInp.value); err.hidden = !c.error; err.textContent = c.error || ''; matchInp.setAttribute('aria-invalid', c.error && matchInp.value.trim() ? 'true' : 'false'); if (!matchInp.value.trim()) { err.hidden = true; matchInp.setAttribute('aria-invalid', 'false'); } };
    matchInp.addEventListener('input', () => { ctx.touch(`rm-${r._id}`); r.match = matchInp.value; check(); ctx.changed(); runTester(); });
    check();
    const seg = segmented({
      label: 'Action', value: r.action || 'tag',
      options: [{ value: 'tag', label: 'Tag only' }, { value: 'highlight', label: 'Highlight' }, { value: 'hide', label: 'Hide' }],
      onChange: (v) => { ctx.touch(`ra-${r._id}`); if (v === 'tag') delete r.action; else r.action = v; ctx.changed(); runTester(); },
    });
    const tags = chipInput({ id: `rule-${r._id}-tags`, value: r.add_tags || [], suggestions: () => ctx.tags(), onChange: (l) => { ctx.touch(`rt-${r._id}`); r.add_tags = l; ctx.changed(); runTester(); } });
    tags.input.dataset.field = 'add_tags';
    const badge = h('span', { class: 'badge', hidden: true });
    badges.set(r._id, badge);
    const actionHint = h('p', { class: 'hint' }, 'Tag only adds the tags. Highlight pins the story to the top of Briefing. Hide removes it from every list.');
    return h('article', { class: 'rule card', dataset: { ruleId: r._id }, 'aria-label': `Rule ${i + 1}: ${r.name || 'untitled'}` },
      h('div', { class: 'rule__head' },
        h('span', { class: 'rule__order num', title: 'Rules run top to bottom' }, String(i + 1)),
        h('div', { class: 'rule__name' }, h('label', { class: 'visually-hidden', for: nameId }, 'Rule name'), nameInp),
        badge,
        h('div', { class: 'rule__tools' },
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Move rule ${r.name || i + 1} up`, disabled: i === 0, onclick: () => ctx.commit(() => M.moveRule(ctx.state.config, r._id, -1), { focus: `[data-rule-id="${r._id}"] [data-field=name]` }) }, icon('up')),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Move rule ${r.name || i + 1} down`, disabled: i === cfg.rules.length - 1, onclick: () => ctx.commit(() => M.moveRule(ctx.state.config, r._id, 1), { focus: `[data-rule-id="${r._id}"] [data-field=name]` }) }, icon('down')),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Delete rule ${r.name || i + 1}`, onclick: () => { const nm = r.name; ctx.commit(() => M.removeRule(ctx.state.config, r._id)); toast(`Deleted rule ${nm || ''}`.trim(), { action: { label: 'Undo', run: () => ctx.undo() } }); } }, icon('trash')))),
      field('Match (regular expression)', matchInp, { id: matchId, hint: 'Case-insensitive. | means "or", \\b marks a word edge, ^ means "starts with".' }), err,
      h('div', { class: 'field' }, h('span', { class: 'label', id: `${r._id}-act` }, 'Action'), seg.el, actionHint),
      field('Add these tags', tags.el, { id: `rule-${r._id}-tags` }));
  }

  cfg.rules.forEach((r, i) => cards.append(ruleCard(r, i)));
  if (!cfg.rules.length) cards.append(h('div', { class: 'empty empty--small' }, h('p', null, 'No rules yet. Start from a preset below or add your own.')));
  root.append(cards);
  const add = h('button', { class: 'btn btn--primary', type: 'button', onclick: () => { let r; ctx.commit(() => { r = M.addRule(ctx.state.config); }, { focus: null }); ctx.focusSelector(`[data-rule-id="${r._id}"] [data-field=name]`); } }, icon('plus'), 'Add rule');
  root.append(h('div', { class: 'presets' }, add,
    h('div', { class: 'presets__list', role: 'group', 'aria-label': 'Rule presets' }, h('span', { class: 'hint' }, 'Presets:'),
      ...PRESETS.map((p) => h('button', { class: 'chip', type: 'button', onclick: () => { let r; ctx.commit(() => { r = M.addRule(ctx.state.config, structuredClone(p.rule)); }); ctx.focusSelector(`[data-rule-id="${r._id}"] [data-field=name]`); } }, icon('plus', 'icon--sm'), p.label)))));
  runTester();
}

const CRED = [
  { key: 'trusted', title: 'Trusted domains', icon: 'shield', text: 'Stories from these sites count as credible and add weight when several outlets run the same story.', placeholder: 'reuters.com' },
  { key: 'untrusted', title: 'Untrusted domains', icon: 'alert', text: 'Stories from these sites are flagged as low credibility and never count as corroboration.', placeholder: 'example-rumours.com' },
  { key: 'satire', title: 'Satire domains', icon: 'message', text: 'Marked as satire so a joke headline is not mistaken for news.', placeholder: 'theonion.com' },
];

export function renderTrustPanel(root, ctx) {
  const cfg = ctx.state.config;
  root.replaceChildren(
    h('div', { class: 'panelhead' }, h('h2', null, 'Source trust'), h('p', { class: 'panelhead__sub' }, 'SignalNews ships with built-in lists. Add domains here to extend them. Credibility is a heuristic and the reader always shows its reasons.')),
    ...CRED.map((c) => {
      const chips = chipInput({
        id: `cred-${c.key}`, value: cfg.credibility[c.key] || [], normalise: normaliseDomain, noun: 'domain', placeholder: `Add a domain, like ${c.placeholder}`,
        suggestions: () => [], invalidMessage: (p) => `"${p}" is not a domain. Use something like ${c.placeholder}.`,
        onChange: (l) => { ctx.touch(`cred-${c.key}`); cfg.credibility[c.key] = l; ctx.changed(); },
      });
      chips.input.dataset.field = c.key;
      return h('section', { class: 'card trust', dataset: { cred: c.key } },
        h('div', { class: 'trust__head' }, icon(c.icon), h('h3', null, c.title), h('span', { class: 'badge num' }, String((cfg.credibility[c.key] || []).length))),
        h('p', { class: 'hint' }, c.text),
        h('label', { class: 'visually-hidden', for: `cred-${c.key}` }, c.title), chips.el);
    }));
}

export function renderSettingsPanel(root, ctx) {
  const s = ctx.state.config.settings;
  const D = M.DEFAULT_SETTINGS;
  const set = (k, v) => { ctx.touch(`set-${k}`); if (v === '' || v === undefined || (typeof v === 'number' && Number.isNaN(v))) delete s[k]; else s[k] = v; ctx.changed(); };
  const text = (k, label, attrs = {}, hint) => {
    const inp = h('input', { class: 'input', id: `set-${k}`, type: 'text', value: s[k] ?? '', autocomplete: 'off', dataset: { field: k }, ...attrs });
    inp.addEventListener('input', () => set(k, inp.value));
    return field(label, inp, { id: `set-${k}`, hint });
  };
  const retention = s.retention_days ?? D.retention_days;
  const seg = segmented({ label: 'Retention', value: retention === 90 ? 90 : retention === 30 ? 30 : retention, options: [{ value: 30, label: '30 days' }, { value: 90, label: '90 days' }], onChange: (v) => { set('retention_days', v); storage(); } });
  const storage = () => { note.textContent = (s.retention_days ?? 30) >= 90 ? 'About three times the storage of 30 days (roughly 15 to 40 MB of JSON for 40 sources). Search and history go further back; the site loads one day at a time so it stays quick.' : 'Keeps the site light: roughly 5 to 15 MB of JSON for 40 sources. Items older than 30 days are deleted at each collection run.'; };
  const note = h('p', { class: 'hint', id: 'retention-note' });
  storage();
  seg.el.setAttribute('aria-describedby', 'retention-note');
  const time = h('input', { class: 'input', id: 'set-collect_time', type: 'time', value: s.collect_time ?? D.collect_time, dataset: { field: 'collect_time' } });
  time.addEventListener('input', () => set('collect_time', time.value));
  const max = h('input', { class: 'input', id: 'set-max_items_per_source', type: 'number', inputmode: 'numeric', min: 1, max: 500, step: 1, value: s.max_items_per_source ?? '', placeholder: String(D.max_items_per_source), dataset: { field: 'max_items_per_source' } });
  max.addEventListener('input', () => set('max_items_per_source', max.value === '' ? '' : Number(max.value)));
  const repoWarn = h('p', { class: 'field-error', hidden: true });
  const repo = h('input', { class: 'input', id: 'set-repo', type: 'text', value: s.repo ?? '', placeholder: 'your-name/your-repo', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', dataset: { field: 'repo' } });
  const checkRepo = () => { const bad = repo.value.trim() && !/^[\w.-]+\/[\w.-]+$/.test(repo.value.trim()); repoWarn.hidden = !bad; repoWarn.textContent = bad ? 'Use the form owner/name, for example h3nryza/SignalNews.' : ''; repo.setAttribute('aria-invalid', bad ? 'true' : 'false'); };
  repo.addEventListener('input', () => { set('repo', repo.value.trim()); checkRepo(); }); checkRepo();

  root.replaceChildren(
    h('div', { class: 'panelhead' }, h('h2', null, 'Settings'), h('p', { class: 'panelhead__sub' }, 'Global options for the whole desk. Individual sources can override the limits.')),
    h('section', { class: 'card form-card' },
      h('h3', null, 'Site'),
      text('title', 'Site title', { placeholder: D.title }, 'Shown in the reader header and browser tab.'),
      text('site_url', 'Site address', { type: 'url', placeholder: 'https://your-name.github.io/your-repo/' }, 'Where the site is published. Used for links in the newsletter.'),
      field('GitHub repository', repo, { id: 'set-repo', hint: 'Lets "Open in GitHub" jump straight to the editor for feeds.yaml.' }), repoWarn,
      text('gtm_id', 'Analytics tag ID', { placeholder: 'GTM-XXXXXXX or G-XXXXXXXXXX' }, 'Optional Google Tag Manager or GA4 id. It loads only on the site address above, and readers can switch it off. Leave empty to turn analytics off.')),
    h('section', { class: 'card form-card' },
      h('h3', null, 'Collecting'),
      h('div', { class: 'field' }, h('span', { class: 'label', id: 'ret-label' }, 'Keep items for'), seg.el, note),
      field('Collect time (UTC)', time, { id: 'set-collect_time', hint: 'Only used by the self-hosted container. On GitHub Pages the schedule lives in the workflow file.' }),
      field('Max items per source', max, { id: 'set-max_items_per_source', hint: `Each run keeps at most this many of the newest items per source. Default ${D.max_items_per_source}.` }),
      switchInput({ id: 'set-transcripts', label: 'Fetch YouTube transcripts', hint: 'Best effort. Powers search inside videos.', checked: s.transcripts ?? D.transcripts, onChange: (v) => set('transcripts', v) }),
      switchInput({ id: 'set-full_text', label: 'Fetch full article text', hint: 'Slower runs, but stories can be read in the reader view. Can be switched per source.', checked: s.full_text ?? D.full_text, onChange: (v) => set('full_text', v) })));
}
