// Is this page inside the DreamStream iOS app? (Studio bridge v1, docs/ios/README.md § 3.1-3.2; docs/features/ios-app-bridge.md)
//
// The app runs the Comic Studio and the public reader in a WKWebView and registers one WebKit message handler,
// `dsBridge`, on it. Its presence is the only signal: nothing here writes a global, adds a listener or asks the app
// anything. Outside the app every function here answers "no" at once. Kept tiny on purpose: the sign-in page and App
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

/** The bridge client itself, loaded on demand (never in a page's first load). */
export const loadAppBridge = () => import('./appBridge');
