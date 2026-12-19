// The studio's sign-in page, inside the iOS app (docs/features/ios-app-bridge.md § 7; README § 3.4 auth.required).
//
// Wherever App would show its sign-in page (a page that started signed out once the hand-off did not work, a session
// that ended, a header's Sign in), a v2 app that hosts the studio (`embedded`) and offers `auth.required` shows its own
// native sign-in instead: this keeps "Signing you in…" on screen while it asks (services/appBridge
// requireSignInFromApp), and the page then follows the one-time link the fresh hand-off returns. Anything else shows the
// sign-in page as today, once: a browser, a v1 app and a web view signed out on purpose (the sign-out hold) at once,
// with no wait; an app that answered anything but success, after it answered, and never asks again on this page.
//
// The decision is made before the sign-in page ever mounts (it reads the network on mount), from the bridge App has
// already loaded; only when that has not answered yet does this wait for it, on the loader.

import React, { useEffect, useState } from 'react';
import { inAppWebView, loadAppBridge, signedOutInApp } from '../../services/appHost';

type Bridge = Awaited<ReturnType<typeof loadAppBridge>>;

/** Show the sign-in page now (`form`), or ask the app first (`asking`). */
export const signInGateStart = (bridge: Bridge | null, inApp: boolean = inAppWebView()): 'form' | 'asking' => {
  if (!inApp || signedOutInApp()) return 'form';
  if (!bridge) return 'asking';
  if (bridge.appSignInPending()) return 'asking';
  return bridge.appBridgeState().ready && !bridge.appSignsIn() ? 'form' : 'asking';
};

export interface AppSignInGateProps {
  /** The bridge module, once App has loaded it (null before, and always outside the app). */
  bridge: Bridge | null;
  /** What shows while the app is asked: App's "Signing you in…" loader. */
  loading: React.ReactNode;
  /** The sign-in page. */
  children: React.ReactNode;
}

export function AppSignInGate({ bridge, loading, children }: AppSignInGateProps): React.ReactElement {
  const [phase, setPhase] = useState<'form' | 'asking'>(() => signInGateStart(bridge));
  useEffect(() => {
    if (phase !== 'asking') return undefined;
    let live = true;
    void loadAppBridge()
      .then((b) => b.requireSignInFromApp())
      .catch(() => 'form' as const)
      .then((result) => {
        // `navigating`: the page is leaving for the one-time link; the loader stays until it goes.
        if (live && result === 'form') setPhase('form');
      });
    return () => {
      live = false;
    };
  }, [phase]);
  return <>{phase === 'form' ? children : loading}</>;
}

export default AppSignInGate;
