// Is this page inside the DreamStream iOS app? (Studio bridge v1, docs/ios/README.md § 3.1-3.2; docs/features/ios-app-bridge.md)
//
// The app runs the Comic Studio and the public reader in a WKWebView and registers one WebKit message handler,
// `dsBridge`, on it. Its presence is the only signal: nothing here writes a global, adds a listener or asks the app
// anything. Outside the app every function here answers "no" at once (the sign-out hold below is only ever written
// inside it). Kept tiny on purpose: the sign-in page and App
// read it on every page's first load; everything else (the requests, their timeouts, the actions) is in
// services/appBridge.ts, loaded only where it is needed.

/** The WebKit message handler the app registers for the Studio bridge. */
export const APP_BRIDGE_HANDLER = 'dsBridge';

/** WKScriptMessageHandlerWithReply's page side: postMessage answers with a Promise of the app's reply. */
export interface AppBridgePort {
  postMessage(message: unknown): unknown;
}

/** The app's handler when this page runs in the DreamStream app's web view, else null. Reads only. */
export const appBridgePort = (): AppBridgePort | null => {
  if (typeof window === 'undefined') return null;
  try {
    const handlers = (window as unknown as { webkit?: { messageHandlers?: Record<string, unknown> } }).webkit?.messageHandlers;
    const port = handlers?.[APP_BRIDGE_HANDLER] as AppBridgePort | undefined;
    return port && typeof port.postMessage === 'function' ? port : null;
  } catch {
    return null;
  }
};

/** True inside the DreamStream app's web view (the Studio or an embedded reader). */
export const inAppWebView = (): boolean => appBridgePort() !== null;

/** What a device choice is kept in, in the person's words: "for Comic Studio in this app." */
export const thisPlace = (): 'this app' | 'this browser' => (inAppWebView() ? 'this app' : 'this browser');

/**
 * Set when the person signs out of the web Studio inside the app. The Studio then stays signed out, on this page and
 * the next ones, instead of asking the app to sign it straight back in (`auth.handoff`), until someone signs in here or
 * the app itself signs out or switches accounts, which clears this web view's data (docs/ios/README.md § 3.1). This web
 * view's own localStorage; read and written only inside the app.
 */
export const APP_SIGNED_OUT_KEY = 'ds.appSignedOut';

export const noteAppSignOut = (): void => {
  try {
    window.localStorage.setItem(APP_SIGNED_OUT_KEY, '1');
  } catch {
    /* storage unavailable: this page still never asks again (App's own guard) */
  }
};

export const forgetAppSignOut = (): void => {
  try {
    window.localStorage.removeItem(APP_SIGNED_OUT_KEY);
  } catch {
    /* storage unavailable */
  }
};

export const signedOutInApp = (): boolean => {
  try {
    return window.localStorage.getItem(APP_SIGNED_OUT_KEY) === '1';
  } catch {
    return false;
  }
};

/** The bridge client itself, loaded on demand (never in a page's first load). */
export const loadAppBridge = () => import('./appBridge');
