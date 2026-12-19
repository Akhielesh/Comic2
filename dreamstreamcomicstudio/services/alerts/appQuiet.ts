// The DreamStream iPhone app notifies for the studio (bridge v2 `alerts.mute`, docs/ios/README.md § 3.4): while it says
// so, the alert core holds comic alerts' chime, toast and tab count (rules.ts `held`), so nobody hears both. Set only by
// the bridge (services/appBridge.ts, a v2 app's `window.dsStudio.receive`); outside the app it is never set. Page
// scope: every page starts unmuted, and the app says it again after each hello. No imports: the core and the bridge
// both read it without pulling in each other.

let muted = false;

/** The app notifies for the studio's alerts now. */
export const appNotifies = (): boolean => muted;

/** The app's `alerts.mute`: true while its own notifications are on. */
export const setAppNotifies = (on: boolean): void => {
  muted = on === true;
};
