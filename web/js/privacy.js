// Privacy notice page: theme toggle, and the live "Your choice" panel (same consent record as the banner and Settings).
import { mountThemeToggle } from './theme.js';
import { analyticsState, parseAnalyticsMeta } from './lib/analytics-gate.js';
import { readConsent, writeConsent, CONSENT_EVENT, clearGaCookies } from './lib/consent.js';

mountThemeToggle();

const $ = (id) => document.getElementById(id);
const cfg = parseAnalyticsMeta(document.querySelector('meta[name="signalnews-analytics"]')?.content);
let store = null;
try { store = localStorage; } catch { /* blocked */ }

const COPY = {
  on: ['Allowed', 'Anonymous usage statistics are on. Switching off stops them from the next page load and removes the analytics cookies.'],
  off: ['Not allowed', 'Nothing is collected and no Google script is loaded.'],
  ask: ['Not decided yet', 'Nothing is collected until you say yes.'],
  gpc: ['Not allowed (Global Privacy Control)', 'Your browser sends Global Privacy Control, so this site treats that as a no. Nothing is collected.'],
  'other-host': ['Not available here', 'This copy is not the owner’s published site, so usage statistics are never collected here.'],
  unconfigured: ['Not available here', 'This copy has no analytics tag configured, so nothing is collected.'],
};

function render() {
  const consent = store ? readConsent(store) : undefined;
  const st = analyticsState({ hostname: location.hostname, host: cfg?.host, id: cfg?.id, gpc: navigator.globalPrivacyControl, consent });
  const [state, why] = COPY[st];
  $('choice-state').textContent = state;
  $('choice-why').textContent = store ? why : 'Your browser blocks local storage, so a choice cannot be kept and nothing is collected.';
  const box = $('choice-actions');
  box.replaceChildren();
  if (!store || st === 'gpc' || st === 'other-host' || st === 'unconfigured') return;
  const add = (label, value) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn'; b.textContent = label; b.dataset.value = value;
    box.append(b);
  };
  if (st === 'on') add('Withdraw consent', 'denied');
  else { add('Allow', 'granted'); if (st === 'ask') add('No thanks', 'denied'); }
}

$('choice-actions').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-value]');
  if (!b || !store) return;
  const value = b.dataset.value;
  writeConsent(store, value);
  if (value === 'denied') clearGaCookies();
  window.dispatchEvent(new CustomEvent(CONSENT_EVENT, { detail: value }));
  render();
  $('choice-state').focus?.();
});
$('choice-state').tabIndex = -1;
render();
