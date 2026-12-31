// The board tab each comic was last on, kept across days (docs/features/reliability.md): opened again tomorrow or in a new
// tab, a comic's board shows the page the person left, not one picked by rule. The way back within a day is the snapshot
// next door (studioSnapshot.ts), which knows the comic too and always wins.
//
//   - In this browser's localStorage, one small record per account: comic id → tab and when. Nothing of the comic itself.
//   - Only the latest LAST_TABS_MAX comics; the oldest go first.
//   - Every storage call is guarded (a private window, a full quota, a record somebody changed): without a tab the studio
//     picks one from the comic, as it does for a comic never opened here.

import { identityKey } from '../../../services/sessionIdentity';
import type { StudioTab } from '../types';

const PREFIX = 'ds.studio.lastTab.v1.';
export const lastTabKey = (accountId: string): string => PREFIX + identityKey(accountId);
/** Comics remembered per account. */
export const LAST_TABS_MAX = 50;

interface LastTab {
  tab: string;
  at: number;
}

const readAll = (accountId: string): Record<string, LastTab> => {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(lastTabKey(accountId)) ?? '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed as Record<string, Partial<LastTab> | null>).filter((e): e is [string, LastTab] => typeof e[1]?.tab === 'string' && typeof e[1].at === 'number')
    );
  } catch {
    return {};
  }
};

const writeAll = (accountId: string, all: Record<string, LastTab>): void => {
  try {
    const latest = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, LAST_TABS_MAX);
    if (latest.length) window.localStorage.setItem(lastTabKey(accountId), JSON.stringify(Object.fromEntries(latest)));
    else window.localStorage.removeItem(lastTabKey(accountId));
  } catch {
    /* no storage: the next visit picks a tab from the comic */
  }
};

/** The board of this comic is on `tab` (the person chose it, or their pages being drawn brought it there). */
export function rememberLastTab(accountId: string, projectId: string, tab: StudioTab): void {
  if (!accountId || !projectId) return;
  writeAll(accountId, { ...readAll(accountId), [projectId]: { tab, at: Date.now() } });
}

/** The tab this account last had this comic's board on, in this browser, or null. The caller checks it is still a tab. */
export function recallLastTab(accountId: string, projectId: string): string | null {
  if (!accountId || !projectId) return null;
  const all = readAll(accountId);
  return Object.prototype.hasOwnProperty.call(all, projectId) ? all[projectId].tab : null;
}

/** This comic is gone, or no longer this account's. */
export function forgetLastTab(accountId: string, projectId: string): void {
  const all = readAll(accountId);
  if (!Object.prototype.hasOwnProperty.call(all, projectId)) return;
  delete all[projectId];
  writeAll(accountId, all);
}

/** Test-only: forget every remembered tab on this device (a test file's comics never open on another test's tab). */
export const __resetLastTabsForTests = (): void => {
  try {
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const k = window.localStorage.key(i);
      if (k?.startsWith(PREFIX)) window.localStorage.removeItem(k);
    }
  } catch {
    /* storage unavailable */
  }
};

if (import.meta.env.MODE === 'test') {
  (globalThis as { __resetLastTabsForTests?: () => void }).__resetLastTabsForTests = __resetLastTabsForTests;
}
