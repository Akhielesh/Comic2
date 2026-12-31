/**
 * The account panel (navtheme NT-1), loaded only when the account menu first opens, is a press, a pointer-enter or a
 * focus away. Top to bottom:
 *   1. the person: photo or initial, display name and @handle (never the address);
 *   2. Appearance (AppearanceSegmented; Paper where Comic Studio's Paper look applies);
 *   3. Settings: Profile · Usage and API keys · Preferences · Security · Help · Admin console (staff only), each opening
 *      the DreamStream settings inside the app at that tab (requestAccountSettings), so Back returns where the
 *      person was, New comic included (`resume`);
 *   4. after a hairline, Sign out: `await signOut()` from useAuth, then App's signed-out handler, the same two calls
 *      Settings makes (nothing about sign-in, sessions or roles changes here);
 *   Inside an iOS app that owns the account (bridge v2 `embedded`, services/appBridge appOwnsAccount), Profile, Security
 *   and Sign out give way to one Account row that opens the app's own Account sheet (`nav.account`); if the app cannot,
 *   Settings opens at Profile and the panel's own rows come back for the rest of the page.
 *
 * Presentation: components/nav/HeaderPanel.tsx, shared with the studio menu (anchored from 600 px, a bottom sheet below).
 * The panel reads one thing, once per page: the @handle and the photo from the person's public profile row, those two
 * fields only (getProfileFace; App's session data has the name but not those). It never reads usage, money, admin
 * state or the address.
 */
import React, { useEffect, useId } from 'react';
import { HelpCircle, KeyRound, LogOut, Shield, ShieldCheck, SlidersHorizontal, User as UserIcon, type LucideIcon } from 'lucide-react';
import { cn } from '../../lib/utils';
import { MUTED, OVERLINE } from '../chat/studioDesign';
import { useAuth } from '../../contexts/AuthContext';
import { getProfileFace } from '../../services/db';
import { HeaderPanel, PANEL_ROW, PANEL_ROW_ICON } from '../nav/HeaderPanel';
import type { SettingsTab } from '../settingsTabs';
import { AppearanceSegmented } from './AppearanceControl';
import { AccountFace } from './AccountFace';
import { rememberProfileRow, useAccount, usePersonWithProfile } from './AccountContext';
import { APP_ACCOUNT_TABS, requestAccountSettings, type AccountResume } from './accountNav';
import { openAppAccount, useAppOwnsAccount } from '../../services/appBridge';

/** The panel's accessible name (also the sheet's, which keys its history layer). */
export const ACCOUNT_PANEL_LABEL = 'Account and settings';

interface Row {
  tab: SettingsTab;
  label: string;
  Icon: LucideIcon;
  staffOnly?: boolean;
}

/** The Settings rows, in order. "Usage" lives on the API & Models tab (usage left, your own keys, default models). */
export const ACCOUNT_ROWS: readonly Row[] = [
  { tab: 'profile', label: 'Profile', Icon: UserIcon },
  { tab: 'settings', label: 'Usage and API keys', Icon: KeyRound },
  { tab: 'preferences', label: 'Preferences', Icon: SlidersHorizontal },
  { tab: 'security', label: 'Security', Icon: ShieldCheck },
  { tab: 'contact', label: 'Help', Icon: HelpCircle },
  { tab: 'admin', label: 'Admin console', Icon: Shield, staffOnly: true }
];


export interface AccountPanelProps {
  id?: string;
  /** The trigger: the panel sits under it and focus returns to it. */
  anchorRef: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  /** Offer Paper in Appearance. */
  paper?: boolean;
  /** Where Back from Settings resumes (New comic). */
  resume?: AccountResume;
  /** 'sheet' asks for the bottom sheet at every width. */
  presentation?: 'anchored' | 'sheet';
}

/** Read the @handle and photo once per page (person-initiated: the panel only mounts on open; Settings refreshes them). */
const useProfileRead = (id: string | undefined, known: boolean): void => {
  useEffect(() => {
    if (!id || known) return undefined;
    let live = true;
    void getProfileFace(id)
      .then((row) => {
        if (live && row) rememberProfileRow(id, row);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // Once per person: `known` turns true when the row lands.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
};

function PanelBody({ paper, resume, leave, firstRowRef }: {
  paper: boolean;
  resume?: AccountResume;
  /** Close the panel, then act (a sheet first lets its history entry go). */
  leave: (action: () => void) => void;
  firstRowRef: React.RefObject<HTMLButtonElement>;
}) {
  const { person: given, staff, onSignedOut } = useAccount();
  const person = usePersonWithProfile(given);
  const { signOut } = useAuth();
  const settingsId = useId();
  useProfileRead(given?.id, given?.username !== undefined || person?.username !== undefined);

  const open = (tab: SettingsTab) => {
    leave(() => requestAccountSettings(tab, resume ? { resume } : {}));
  };
  const signOutNow = () =>
    leave(() => {
      void (async () => {
        await signOut();
        onSignedOut();
      })();
    });
  // Inside an iOS app that owns the account: its Account sheet, or the studio's own Profile when it cannot.
  const appAccount = useAppOwnsAccount();
  const openAccount = () =>
    leave(() => {
      void openAppAccount().then((where) => {
        if (where === 'web') requestAccountSettings('profile', resume ? { resume } : {});
      });
    });

  const rows = ACCOUNT_ROWS.filter((row) => (!row.staffOnly || staff) && !(appAccount && APP_ACCOUNT_TABS.has(row.tab)));
  return (
    <div className="flex flex-col gap-1" data-slot="account-panel-body">
      {person && (
        <div className="flex min-w-0 items-center gap-3 px-3 pb-2 pt-1">
          <AccountFace person={person} size="md" />
          <div className="min-w-0">
            <p className="truncate text-[length:var(--ds-text-base)] font-semibold text-[var(--ds-ink)]">{person.name || 'Your account'}</p>
            {person.username && <p className={cn('truncate text-[length:var(--ds-text-sm)]', MUTED)}>@{person.username}</p>}
          </div>
        </div>
      )}
      <div className="border-t border-[var(--ds-hairline)] px-3 pb-3 pt-3">
        <p aria-hidden="true" className="mb-2 text-[length:var(--ds-text-sm)] font-medium text-[var(--ds-ink)]">
          Appearance
        </p>
        <AppearanceSegmented paper={paper} fullWidth />
      </div>
      <div className="border-t border-[var(--ds-hairline)] pt-2">
        <p className={cn('px-3 pb-1', OVERLINE)} id={settingsId}>
          Settings
        </p>
        <ul aria-labelledby={settingsId} className="flex flex-col">
          {appAccount && (
            <li>
              <button type="button" ref={firstRowRef} className={PANEL_ROW} onClick={openAccount} data-slot="app-account">
                <UserIcon aria-hidden className={PANEL_ROW_ICON} />
                Account
              </button>
            </li>
          )}
          {rows.map(({ tab, label, Icon }, i) => (
            <li key={tab}>
              <button type="button" ref={i === 0 && !appAccount ? firstRowRef : undefined} className={PANEL_ROW} onClick={() => open(tab)}>
                <Icon aria-hidden className={PANEL_ROW_ICON} />
                {label}
              </button>
            </li>
          ))}
        </ul>
      </div>
      {/* Inside an app that owns the account, Sign out lives in its Account sheet. */}
      {!appAccount && (
        <div className="mt-1 border-t border-[var(--ds-hairline)] pt-1">
          <button type="button" className={PANEL_ROW} onClick={signOutNow}>
            <LogOut aria-hidden className={PANEL_ROW_ICON} />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

export function AccountPanel({ id, anchorRef, onClose, paper = false, resume, presentation = 'anchored' }: AccountPanelProps): React.ReactElement {
  return (
    <HeaderPanel id={id} anchorRef={anchorRef} onClose={onClose} label={ACCOUNT_PANEL_LABEL} title="Account" slot="account-panel" presentation={presentation}>
      {({ leave, firstRowRef }) => <PanelBody paper={paper} resume={resume} leave={leave} firstRowRef={firstRowRef as React.RefObject<HTMLButtonElement>} />}
    </HeaderPanel>
  );
}

export default AccountPanel;
