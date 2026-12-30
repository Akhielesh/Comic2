// The studio menu's list in Stream Studio: every DreamStream place in the one fixed order (components/nav/places.ts),
// Stream Studio marked. Rows are links with their real address, so a new tab works; a plain click keeps the sign-in
// where the two apps can hand it over (services/liveLink.ts).
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PLACES, isPlainClick, placeLink, visiblePlaces, type Place, type PlaceId } from '@/components/nav/places';
import { mainAppUrl } from '@/services/liveLink';
import { useAccount } from '../account';
import { Icon } from '../ui/icons';
import { go } from './StudiosCard';
import './studioList.css';

const ICON: Record<PlaceId, string> = { comics: 'book', images: 'image', chat: 'chat', stream: 'broadcast', library: 'layers', models: 'sparkles' };
const WIDTH = 288;
const GAP = 8;

export default function StudioList({ id, anchor, onClose }: { id: string; anchor: React.RefObject<HTMLElement | null>; onClose: () => void }) {
  const account = useAccount();
  const signedIn = account.status === 'member' || account.status === 'needs_code';
  const [places, setPlaces] = useState<readonly Place[]>(PLACES);
  const [at, setAt] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  // The list never waits: an account kept to some studios loses the other rows once that is known.
  useEffect(() => {
    if (!signedIn) return undefined;
    let live = true;
    void import('@/services/productAccess')
      .then((m) => m.getAllowedProducts())
      .then((allowed) => live && setPlaces(visiblePlaces(allowed)))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [signedIn, account.userId]);

  useLayoutEffect(() => {
    const place = () => {
      const r = anchor.current?.getBoundingClientRect();
      if (!r) return;
      const top = r.bottom + GAP;
      setAt({ left: Math.max(GAP, Math.min(r.left, window.innerWidth - WIDTH - GAP)), top, maxHeight: window.innerHeight - top - GAP });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [anchor]);

  // Escape and a press elsewhere close it; the button gets the focus back.
  useEffect(() => {
    const button = anchor.current;
    box.current?.querySelector<HTMLElement>('a')?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    const onPress = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !button?.contains(t)) onClose();
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPress);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPress);
      const active = document.activeElement;
      if (!active || active === document.body) button?.focus({ preventScroll: true });
    };
  }, [anchor, onClose]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const rows = [...(box.current?.querySelectorAll<HTMLElement>('a') ?? [])];
    const from = rows.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: from + 1, ArrowUp: from - 1, Home: 0, End: rows.length - 1, Tab: from + (e.shiftKey ? -1 : 1) }[e.key];
    if (to === undefined || !rows.length) return;
    e.preventDefault();
    rows[(to + rows.length) % rows.length]?.focus();
  };

  const rows = places.map((place) => ({ ...place, link: placeLink(place.id, { signedIn }) }));
  const away = rows.find((row) => row.link.away)?.link.away;
  return createPortal(
    <div ref={box} id={id} className="studio-list" role="dialog" aria-label="Switch studio" style={at ?? { visibility: 'hidden' }} onKeyDown={onKeyDown}>
      <nav aria-label="DreamStream studios">
        {rows.map(({ id: place, name, about, link }) => {
          const here = place === 'stream';
          return (
            <a
              key={place}
              className={place === 'library' ? 'browse' : undefined}
              href={here || link.away ? link.href : mainAppUrl(link.href)}
              aria-current={here ? 'true' : undefined}
              onClick={(e) => {
                if (!isPlainClick(e.nativeEvent)) return;
                e.preventDefault();
                onClose();
                if (here) location.hash = '#/';
                else go(link.href);
              }}
            >
              <Icon name={ICON[place]} size={16} />
              <span><b>{name}</b><small>{about}</small></span>
              {here ? <Icon name="check" size={16} /> : link.away ? <Icon name="arrowRight" size={16} /> : null}
            </a>
          );
        })}
      </nav>
      {away && <p>Opens {away}. You may need to sign in there.</p>}
    </div>,
    document.body,
  );
}
