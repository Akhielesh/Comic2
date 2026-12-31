/**
 * The studio menu's panel, loaded when it is first opened: every place in one fixed order (places.ts), the open one
 * marked. Each row is a link with its real address, so it opens in a new tab like any other; a plain click switches
 * inside the app. A row that leaves for another address says which one, because sign-in is kept per address.
 */
import React, { useState } from 'react';
import { ArrowUpRight, Check, LogIn } from 'lucide-react';
import { cn } from '../../lib/utils';
import { useProductAccess } from '../../services/allowedProducts';
import { MUTED } from '../chat/studioDesign';
import { isOpenDismissable, topDismissable } from '../ds/dismissStack';
import { afterSheetHistory, HeaderPanel, PANEL_ROW, PANEL_ROW_ICON } from './HeaderPanel';
import { PLACE_ICON } from './placeIcons';
import { FIRST_BROWSE_PLACE, isPlainClick, placeLink, visiblePlaces, type PlaceId } from './places';
import { useStudioNav } from './StudioNav';
import type { OwnPlaces } from './StudioSwitcher';

export const STUDIO_PANEL_LABEL = 'Switch studio';

export interface StudioPanelProps {
  id?: string;
  anchorRef: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  /** The place that is open, marked in the list. */
  current: PlaceId | null;
  own?: OwnPlaces;
}

/** Up, Down, Home and End move between the rows, as in any menu; Tab works too. */
const moveFocus = (e: React.KeyboardEvent<HTMLElement>): void => {
  const step = { ArrowDown: 1, ArrowUp: -1, Home: 0, End: 0 }[e.key];
  if (step === undefined) return;
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('a[href], button')];
  if (!rows.length) return;
  e.preventDefault();
  e.stopPropagation(); // the page behind has its own use for these keys: a comic being read turns its pages with them
  const at = rows.indexOf(document.activeElement as HTMLElement);
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : (at + step + rows.length) % rows.length;
  rows[next]?.focus();
};

export function StudioPanel({ id, anchorRef, onClose, current, own }: StudioPanelProps): React.ReactElement {
  const { signedIn, staff, open, signIn } = useStudioNav();
  const rows = visiblePlaces(useProductAccess(), staff).map((place) => ({ ...place, link: placeLink(place.id, { signedIn }) }));
  const away = rows.find((row) => row.link.away)?.link.away;
  // The menu inside a drawer (a comic's panel on a phone): the drawer closes first, so Back never lands on it again.
  // It is what was open on top before this panel was drawn.
  const [drawer] = useState(() => (anchorRef.current?.closest('[role="dialog"]') ? topDismissable() : null));
  const outOfDrawer = (go: () => void) => () => {
    if (!drawer || !isOpenDismissable(drawer)) return go();
    drawer.close();
    afterSheetHistory(go);
  };
  return (
    <HeaderPanel id={id} anchorRef={anchorRef} onClose={onClose} label={STUDIO_PANEL_LABEL} title="Studios" slot="studio-panel" align="start">
      {({ leave, firstRowRef }) => (
        <nav aria-label="DreamStream studios" onKeyDown={moveFocus}>
          <ul className="flex flex-col">
            {rows.map(({ id: place, name, about, link }, i) => {
              const Icon = PLACE_ICON[place];
              const here = place === current;
              const mine = own?.[place];
              return (
                <li key={place} className={cn(place === FIRST_BROWSE_PLACE && 'mt-1 border-t border-[var(--ds-hairline)] pt-1')}>
                  <a
                    href={link.href}
                    ref={i === 0 ? (firstRowRef as React.RefObject<HTMLAnchorElement>) : undefined}
                    aria-current={here ? 'true' : undefined}
                    className={PANEL_ROW}
                    onClick={(e) => {
                      if (!isPlainClick(e)) return;
                      const go = mine ?? (link.view && open ? outOfDrawer(() => open(link.view!)) : null);
                      if (!go) return; // The browser follows the address.
                      e.preventDefault();
                      leave(go);
                    }}
                  >
                    <Icon aria-hidden="true" className={PANEL_ROW_ICON} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span>{name}</span>
                      <span className={cn('text-[length:var(--ds-text-xs)] font-normal', MUTED)}>{about}</span>
                      {link.away && <span className="sr-only">Opens {link.away}</span>}
                    </span>
                    {here && <Check aria-hidden="true" className="size-4 shrink-0" />}
                    {!here && link.away && <ArrowUpRight aria-hidden="true" className={PANEL_ROW_ICON} />}
                  </a>
                </li>
              );
            })}
          </ul>
          {away && (
            <p className={cn('px-3 pb-2 pt-1 text-[length:var(--ds-text-xs)]', MUTED)}>
              <ArrowUpRight aria-hidden="true" className="mr-1 inline size-3" />
              Opens {away}. You may need to sign in there.
            </p>
          )}
          {!signedIn && (
            <button type="button" className={cn(PANEL_ROW, 'mt-1 border-t border-[var(--ds-hairline)]')} onClick={() => leave(signIn)}>
              <LogIn aria-hidden="true" className={PANEL_ROW_ICON} />
              Sign in
            </button>
          )}
        </nav>
      )}
    </HeaderPanel>
  );
}
