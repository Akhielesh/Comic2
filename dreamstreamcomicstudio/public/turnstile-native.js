/* The iOS app's sign-in check — public/turnstile-native.html (docs/ios/README.md § 3.2; services/turnstileNative.ts).
 *
 * Opened by the app as https://comics.dreamstreamstudio.ai/turnstile-native.html?action=native_signin in a throwaway
 * WebKit view. It renders the web sign-in's Turnstile widget with the same public site key and posts each outcome,
 * exactly once, to window.webkit.messageHandlers.dsTurnstile:
 *   a token     {v:1, t:"turnstile", action:"native_signin", token}
 *   it expired  {v:1, t:"turnstile", action:"native_signin", error:"expired"}   (only after a token)
 *   it failed   {v:1, t:"turnstile", action:"native_signin", error:"failed"}    (widget, script or key failure)
 * After an expiry or a failure nothing more is posted: the app reloads the page for a fresh check. The widget never
 * retries or refreshes by itself, so the app never gets a result it did not ask for.
 * Before any result, when the check needs the person (Turnstile's interactive mode), it also posts, at most once,
 *   needs a tap {v:1, t:"turnstile", action:"native_signin", state:"interactive"}
 * so the app can reveal the area it keeps at zero height (EXPERIENCE.md § 3.4). It is never a result: the token, the
 * expiry or the failure still follows, exactly once each as above.
 * Any other `action` shows a plain line, loads nothing and posts nothing. No globals of its own, no storage, no
 * analytics, and the token is never written anywhere but the one message.
 */
(function () {
  'use strict';
  var ACTION = 'native_signin';
  var SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  var KEY_RE = /^[0-9A-Za-z_-]{8,128}$/;
  var NORMAL_WIDTH = 300;

  function byId(id) {
    return document.getElementById(id);
  }

  function say(id, words) {
    var el = byId(id);
    if (el) el.textContent = words;
  }

  /** The app's handler, read each time (never kept, never written). */
  function handler() {
    try {
      var webkit = window.webkit;
      var h = webkit && webkit.messageHandlers && webkit.messageHandlers.dsTurnstile;
      return h && typeof h.postMessage === 'function' ? h : null;
    } catch (e) {
      return null;
    }
  }

  function post(message) {
    var h = handler();
    if (!h) return;
    try {
      h.postMessage(message);
    } catch (e) {
      /* the app went away: nothing to tell */
    }
  }

  var action = null;
  try {
    action = new URLSearchParams(window.location.search).get('action');
  } catch (e) {
    action = null;
  }
  if (action !== ACTION) {
    say('ds-title', 'This page opens from the DreamStream app');
    say('ds-lead', 'To sign in, open the DreamStream app and choose Sign in.');
    var box = byId('ds-turnstile');
    if (box) box.hidden = true;
    return;
  }

  // waiting → issued (a token went to the app) → over (it expired); waiting → over (it failed).
  var state = 'waiting';
  var toldInteractive = false;
  /** The check needs the person: tell the app once, and only while no result has gone. */
  function interactive() {
    if (state !== 'waiting' || toldInteractive) return;
    toldInteractive = true;
    post({ v: 1, t: 'turnstile', action: ACTION, state: 'interactive' });
  }
  function result(kind, token) {
    if (state === 'over') return;
    if (kind === 'success') {
      if (state !== 'waiting') return;
      state = 'issued';
      post({ v: 1, t: 'turnstile', action: ACTION, token: token });
      say('ds-status', 'Done. Taking you back to the app…');
      return;
    }
    if (kind === 'expired') {
      if (state !== 'issued') return;
      state = 'over';
      post({ v: 1, t: 'turnstile', action: ACTION, error: 'expired' });
      say('ds-status', 'This check expired. Starting a fresh one…');
      return;
    }
    state = 'over';
    post({ v: 1, t: 'turnstile', action: ACTION, error: 'failed' });
    say('ds-status', 'The check couldn’t finish. Go back and try again.');
  }

  var meta = document.querySelector('meta[name="ds-turnstile-site-key"]');
  var siteKey = meta ? String(meta.getAttribute('content') || '').trim() : '';
  if (!KEY_RE.test(siteKey)) {
    say('ds-lead', 'Verification isn’t available right now.');
    result('failed');
    return;
  }

  function render() {
    var turnstile = window.turnstile;
    var box = byId('ds-turnstile');
    if (!turnstile || typeof turnstile.render !== 'function' || !box) {
      result('failed');
      return;
    }
    var width = (box.parentElement && box.parentElement.clientWidth) || document.documentElement.clientWidth || 0;
    try {
      turnstile.render(box, {
        sitekey: siteKey,
        action: ACTION,
        theme: 'auto',
        size: width > 0 && width < NORMAL_WIDTH ? 'compact' : 'normal',
        retry: 'never',
        'refresh-expired': 'never',
        callback: function (token) {
          if (typeof token === 'string' && token) result('success', token);
          else result('failed');
        },
        'expired-callback': function () {
          result('expired');
        },
        'before-interactive-callback': function () {
          interactive();
        },
        'error-callback': function () {
          result('failed');
          return true;
        }
      });
    } catch (e) {
      result('failed');
    }
  }

  say('ds-status', 'Checking…');
  var script = document.createElement('script');
  script.src = SCRIPT;
  script.async = true;
  script.onload = render;
  script.onerror = function () {
    result('failed');
  };
  document.head.appendChild(script);
})();
