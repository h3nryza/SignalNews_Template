// Apply theme + density before first paint (no flash). Shared by index, builder and news. External file so the container's
// strict CSP (script-src 'self') allows it; loaded synchronously from <head>.
try {
  var s = JSON.parse(localStorage.getItem('signaldesk:state:v1') || 'null');
  var p = (s && s.prefs) || {};
  if (p.theme === 'light' || p.theme === 'dark') {
    document.documentElement.dataset.theme = p.theme;
    // a manual theme beats the media-query theme-color metas above this script
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) metas[i].content = p.theme === 'dark' ? '#07080a' : '#e9ebee'; // THEME_COLOR in theme.js
  }
  if (p.density === 'compact') document.documentElement.dataset.density = 'compact';
  // reader: icon rail on tablets (or when collapsed on desktop) from the first frame; app.js keeps it in sync
  var l = JSON.parse(localStorage.getItem('signaldesk:local:v1') || 'null') || {};
  var mm = window.matchMedia;
  if (mm && !mm('(max-width: 699.98px)').matches && (!mm('(min-width: 1280px)').matches || l.railCollapsed)) document.documentElement.classList.add('rail-mini');
} catch (e) {}
