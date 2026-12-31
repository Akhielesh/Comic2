/* Theme before first paint (bridge D5; services/theme.ts is the source of the keys and the values, services/look.ts
   of the cookie). A classic external script in <head>: the page's CSP allows 'self' scripts and hashes its one inline
   script, so this cannot be inline. It puts `.dark` on <html> when the person's look is dark, or "system" on a dark OS,
   so a dark page never flashes light while the bundle loads; initTheme() then finds the class already right. The look
   is the one shared by every DreamStream address (ds_look), unless this address's saved one was chosen later: a later time
   in its stamp (ds.look.at.v1), or a stamp that names another look, because an older copy of the app chose since. A page
   whose <html> carries data-theme (Stream Studio, live.html) gets light or dark there too, and in its
   <meta name="theme-color" media> above this script, so the browser's own bar is the page's colour from the start.
   Inside the DreamStream iOS app (its message handler, the same sign as services/appHost.ts) a studio where nobody has
   chosen a look follows the device; a browser stays light. Every storage, cookie, handler and media-query access is
   guarded: a blocked localStorage (private mode, a sandboxed frame) or an old browser leaves the page light. Nothing is
   written. */
(function () {
  var pref = 'light';
  var paper = false;
  var html = document.documentElement;
  var shared = null;
  try {
    shared = /(?:^|;\s*)ds_look=1\.(light|dark|paper|system)\.([0-9a-z]{1,9})(?=;|$)/.exec(document.cookie || '');
  } catch (e) {
    /* cookies are blocked: this address's own choice stands */
  }
  function takeShared() {
    paper = shared[1] === 'paper';
    pref = paper ? 'light' : shared[1];
  }
  try {
    var saved = window.localStorage.getItem('ds.theme.v1');
    var known = saved === 'light' || saved === 'dark' || saved === 'system';
    paper = window.localStorage.getItem('ds.comic-theme.v1') === 'paper';
    var own = !known && !paper ? '' : paper && (!known || saved === 'light') ? 'paper' : saved;
    var stamp = /^(light|dark|paper|system)\.([0-9a-z]{1,9})$/.exec(window.localStorage.getItem('ds.look.at.v1') || '');
    if (shared && (!own || !stamp || (stamp[1] === own && parseInt(shared[2], 36) >= parseInt(stamp[2], 36)))) {
      takeShared();
    } else if (known) {
      pref = saved;
    } else if (!paper) {
      var app = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.dsBridge;
      if (app && typeof app.postMessage === 'function') pref = 'system';
    }
  } catch (e) {
    if (shared) takeShared();
  }
  try {
    var host = window.location.hostname.toLowerCase().replace(/\.$/, '');
    if (paper && pref === 'light' && (host === 'comics.dreamstreamstudio.ai' || host === 'comic.dreamstreamstudio.ai')) html.setAttribute('data-comic-theme', 'paper');
  } catch (e) {
    /* Atlas is the default. */
  }
  var dark = pref === 'dark';
  if (pref === 'system') {
    try {
      dark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    } catch (e) {
      dark = false;
    }
  }
  try {
    if (dark) html.classList.add('dark');
    if (html.getAttribute('data-theme')) {
      html.setAttribute('data-theme', dark ? 'dark' : 'light');
      var bars = document.querySelectorAll('meta[name="theme-color"][media]');
      for (var i = 0; i < bars.length; i++) bars[i].setAttribute('content', dark ? '#0a0a0a' : '#ffffff');
    }
  } catch (e) {
    /* nothing to do: the app applies the theme once it loads */
  }
})();
