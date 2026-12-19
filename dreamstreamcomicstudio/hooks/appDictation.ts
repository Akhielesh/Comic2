// Where the studio's dictation comes from inside the DreamStream iOS app (Studio bridge v2, EXPERIENCE.md § 6.6): the
// app's own (`dictate`), the keyboard (the app takes dictation but cannot now), or this page's engines. Outside the app
// it is always this page's, at once, and nothing loads. Its own module, so a component reads it without the dictation
// engine (and a test that fakes the engine keeps this real).

import { useSyncExternalStore } from 'react';
import { inAppWebView, loadAppBridge } from '../services/appHost';
import type { AppDictationWay } from '../services/appBridge';

// The iOS app's bridge, once loaded (inside the app only; it never loads outside it). Kept here so a tap can decide
// at once, inside the gesture, whether the take is the app's.
type BridgeModule = typeof import('../services/appBridge');
let bridgeModule: BridgeModule | null = null;

/** Load the bridge (inside the app); null when it cannot load. */
export const loadDictationBridge = (): Promise<BridgeModule | null> =>
  loadAppBridge().then(
    (module) => (bridgeModule = module),
    () => null
  );

/** The bridge if it has loaded (sync, for a tap). */
export const dictationBridge = (): BridgeModule | null => bridgeModule;

/**
 * Where a take comes from right now: 'page' (this page's engines; always outside the app), 'app' or 'keyboard' (the
 * app takes dictation itself, or says it cannot now), null (inside the app, before its hello has answered).
 */
export const dictationWayNow = (): AppDictationWay | null => (!inAppWebView() ? 'page' : bridgeModule ? bridgeModule.appDictationWay() : null);

const subscribeWay = (onChange: () => void): (() => void) => {
  let off: (() => void) | null = null;
  let live = true;
  void loadDictationBridge().then((module) => {
    if (!live || !module) return;
    off = module.subscribeAppBridge(onChange);
    onChange();
  });
  return () => {
    live = false;
    off?.();
  };
};
const noWaySubscribe = (): (() => void) => () => undefined;
const outsideWay = (): AppDictationWay => 'page';

/**
 * How dictation works on this page, for a control's render: 'page' outside the app (a constant, nothing loads), else
 * what the app's bridge says once it has answered ('app' or 'keyboard' hide the page's own engine choice).
 */
export const useAppDictation = (): AppDictationWay | null => {
  const inApp = inAppWebView();
  return useSyncExternalStore(inApp ? subscribeWay : noWaySubscribe, inApp ? dictationWayNow : outsideWay, outsideWay);
};
