// The user's usage left, kept fresh WITHOUT a timer (P1-LIMITS): read on mount, when the person comes back (the resume
// coordinator's `later` lane, services/resume.ts: after the studio's own catch-up, never in the same instant), and
// shortly after something was spent (`refreshKey` changes — e.g. a comic's spend total). The backend container sleeps
// when idle; nothing here may poll it.

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { onReturn } from '../../services/resume';
import {
  getLastAllowanceStatus,
  refreshAllowanceStatus,
  subscribeAllowanceStatus,
  type AllowanceStatus
} from '../../services/usageAllowance';

const FOCUS_MIN_AGE_MS = 60_000;
const AFTER_SPEND_DELAY_MS = 1_500;

/**
 * `enabled: false` (default true) reads nothing and returns null: a surface that also renders for guests (the Models
 * workspace) never asks a signed-out visitor's browser to call the usage endpoint.
 */
export const useUsageAllowance = (opts: { refreshKey?: unknown; enabled?: boolean } = {}): AllowanceStatus | null => {
  const enabled = opts.enabled !== false;
  const [status, setStatus] = useState<AllowanceStatus | null>(() => getLastAllowanceStatus());

  useEffect(() => {
    if (!enabled) return;
    setStatus(getLastAllowanceStatus());
    const unsubscribe = subscribeAllowanceStatus(setStatus);
    void refreshAllowanceStatus();
    const offReturn = onReturn(() => void refreshAllowanceStatus(FOCUS_MIN_AGE_MS), { lane: 'later' });
    return () => {
      unsubscribe();
      offReturn();
    };
  }, [enabled]);

  // Something was spent: re-read once, shortly after (one debounced request, not a poll).
  const seen = useRef(opts.refreshKey);
  useEffect(() => {
    if (!enabled || Object.is(seen.current, opts.refreshKey)) return;
    seen.current = opts.refreshKey;
    const t = setTimeout(() => void refreshAllowanceStatus(0), AFTER_SPEND_DELAY_MS);
    return () => clearTimeout(t);
  }, [opts.refreshKey, enabled]);

  return enabled ? status : null;
};

/**
 * Whether the signed-in person is on DreamStream's allowance (governed), from the shared status this page already
 * reads; a status not read yet counts as governed (fail closed). Reads nothing itself: the Settings page and the studio
 * read the status. Used by the buy-link rule inside the iOS app (services/appBridge buyLinksAllowed).
 */
export const useGovernedViewer = (): boolean => {
  const status = useSyncExternalStore(subscribeAllowanceStatus, getLastAllowanceStatus, getLastAllowanceStatus);
  return status?.governed !== false;
};
