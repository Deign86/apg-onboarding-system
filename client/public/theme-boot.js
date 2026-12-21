// Before the first paint, the theme chosen in Settings on this computer (src/theme.ts), so a light page never opens
// dark for a moment. A plain script, not a module: it runs as the page is read, before anything is drawn.
(function () {
  try {
    var match = document.cookie.match(/(?:^|;\s*)apg_theme=(\w+)/);
    var choice = match ? match[1] : localStorage.getItem('apg:theme');
    if (choice === 'system') choice = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    if (choice === 'light') document.documentElement.setAttribute('data-theme', 'light');
  } catch (e) {
    // Storage blocked: dark, as before.
  }
})();
