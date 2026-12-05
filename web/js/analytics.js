// Google Tag Manager / GA4, opt-in. Nothing is requested until the visitor allows it (POPIA, GDPR).
// External file: the container CSP blocks inline scripts.
// Config comes from <meta name="signalnews-analytics" content='{"id":"GTM-…","host":"…"}'>, injected by scripts/build.mjs.
// Consent is a stored record (lib/consent.js). The banner (consent.js) and Settings announce changes with a window event.
import { shouldLoad, parseAnalyticsMeta } from './lib/analytics-gate.js';
import { readConsent, CONSENT_EVENT, clearGaCookies } from './lib/consent.js';

(function start() {
  let cfg = null;
  try { cfg = parseAnalyticsMeta(document.querySelector('meta[name="signalnews-analytics"]')?.content); } catch { /* ignore */ }
  if (!cfg) return;

  let store = null;
  try { store = localStorage; } catch { /* storage blocked: no stored choice, so no tracking */ }
  const facts = (consent) => ({ hostname: location.hostname, host: cfg.host, gpc: navigator.globalPrivacyControl, id: cfg.id, consent });
  // The page is not eligible at all (other host, Global Privacy Control, bad id): do not even set up gtag.
  // With consent 'granted' standing in, shouldLoad answers exactly "could analytics run here?".
  if (!shouldLoad(facts('granted'))) return;

  const dl = (window.dataLayer = window.dataLayer || []);
  window.gtag = function gtag() { dl.push(arguments); }; // eslint-disable-line prefer-rest-params

  // Google Consent Mode v2: everything denied before any tag can run. The site has no ads, so ad storage stays denied.
  window.gtag('consent', 'default', {
    ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied',
    functionality_storage: 'granted', security_storage: 'granted', wait_for_update: 500,
  });

  let loaded = false;
  let granted = false;

  function loadTag() {
    if (loaded) return;
    loaded = true;
    window.gtag('js', new Date());
    const s = document.createElement('script');
    s.async = true;
    if (cfg.id.startsWith('GTM-')) {
      dl.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
      s.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(cfg.id)}`;
    } else {
      s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(cfg.id)}`;
      window.gtag('config', cfg.id);
    }
    document.head.append(s);
  }

  function grant() {
    if (granted) return;
    granted = true;
    window.gtag('consent', 'update', { analytics_storage: 'granted' });
    loadTag();
  }

  function withdraw() {
    if (!granted) return;
    granted = false;
    // Stops sending right away where the tag is already running; a fresh page load then never loads it.
    window.gtag('consent', 'update', { analytics_storage: 'denied' });
    clearGaCookies();
  }

  window.addEventListener(CONSENT_EVENT, (e) => (e.detail === 'granted' ? grant() : withdraw()));

  // hash-routed SPA: report each view change, only while allowed
  window.addEventListener('hashchange', () => {
    if (!granted) return;
    dl.push({ event: 'virtual_page_view', page_path: location.pathname + location.hash, page_title: document.title });
  });

  if (store && readConsent(store) === 'granted') grant();
})();
