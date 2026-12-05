// The privacy choice bar. Shown only when analytics could run here (meta present, host matches,
// no Global Privacy Control) and the visitor has not chosen yet. Non-modal: it never blocks reading.
// External module: the container CSP blocks inline scripts.
import { shouldAsk, parseAnalyticsMeta } from './lib/analytics-gate.js';
import { readConsent, writeConsent, CONSENT_EVENT, CONSENT_LATER_KEY } from './lib/consent.js';

(function start() {
  let cfg = null;
  try { cfg = parseAnalyticsMeta(document.querySelector('meta[name="signalnews-analytics"]')?.content); } catch { /* ignore */ }
  if (!cfg) return;
  let store = null;
  try { store = localStorage; } catch { return; } // storage blocked: a choice could not be kept, so do not nag
  const facts = { hostname: location.hostname, host: cfg.host, id: cfg.id, gpc: navigator.globalPrivacyControl, consent: readConsent(store) };
  if (!shouldAsk(facts)) return;
  try { if (sessionStorage.getItem(CONSENT_LATER_KEY) === '1') return; } catch { /* ignore */ }
  if (document.body?.dataset.page === 'privacy') return; // that page carries the same choice inline

  let bar = null;

  function close() {
    ro?.disconnect(); ro = null;
    bar?.remove(); bar = null;
    document.documentElement.classList.remove('has-consent');
    document.documentElement.style.removeProperty('--consent-top');
  }

  // Toasts sit above the bar while it is open (see consent.css): tell the stylesheet how tall it stands.
  let ro = null;
  function measure() {
    if (bar) document.documentElement.style.setProperty('--consent-top', `${Math.max(0, Math.round(window.innerHeight - bar.getBoundingClientRect().top))}px`);
  }

  function decide(value) {
    const hadFocus = bar?.contains(document.activeElement);
    writeConsent(store, value);
    close();
    window.dispatchEvent(new CustomEvent(CONSENT_EVENT, { detail: value }));
    if (hadFocus) document.querySelector('main, #list')?.focus?.({ preventScroll: true });
  }

  function later() {
    try { sessionStorage.setItem(CONSENT_LATER_KEY, '1'); } catch { /* ignore */ }
    close();
  }

  function mount() {
    bar = document.createElement('section');
    bar.className = 'consent';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Privacy choice');
    bar.setAttribute('aria-describedby', 'consent-text');
    bar.tabIndex = -1;
    bar.innerHTML = `
      <p class="consent__text" id="consent-text">SignalNews can count visits with Google Analytics to see which features people use. No ads, no selling data. Allow anonymous usage statistics?</p>
      <div class="consent__actions">
        <button class="btn consent__btn" type="button" data-consent="granted">Allow</button>
        <button class="btn consent__btn" type="button" data-consent="denied">No thanks</button>
      </div>
      <a class="consent__link" href="privacy.html">Privacy notice</a>`;
    bar.addEventListener('click', (e) => {
      const b = e.target.closest('[data-consent]');
      if (b) decide(b.dataset.consent);
    });
    // Esc means "decide later": hide for this session only. Only when focus is inside, so it never steals Esc from dialogs.
    bar.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); later(); document.querySelector('main, #list')?.focus?.({ preventScroll: true }); }
    });
    const skip = document.querySelector('.skip-link');
    if (skip) skip.after(bar); else document.body.prepend(bar);
    document.documentElement.classList.add('has-consent');
    measure();
    if (window.ResizeObserver) { ro = new ResizeObserver(measure); ro.observe(bar); }
    window.addEventListener('resize', measure);
  }

  // a choice made elsewhere (Settings, the privacy page, another script) removes the bar
  window.addEventListener(CONSENT_EVENT, close);

  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount, { once: true });
})();
