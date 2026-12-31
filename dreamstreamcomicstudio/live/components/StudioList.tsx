// The studio menu's list in Stream Studio: every DreamStream place in the one fixed order (components/nav/places.ts),
// Stream Studio marked. Rows are links with their real address, so a new tab works; a plain click keeps the sign-in
// where the two apps can hand it over (services/liveLink.ts).
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BrandMark } from '@/components/brand/BrandMark';
import { PLACES, STUDIO_MARK, isPlainClick, isStudioPlace, placeLink, visiblePlaces, type PlaceId, type StudioPlace } from '@/components/nav/places';
import { mainAppUrl } from '@/services/liveLink';
import { useAccount } from '../account';
import { callCenter } from '../calls/callCenter';
import { Icon } from '../ui/icons';
import { go } from './StudiosCard';
// As text, in this file's own bundle: a style sheet of its own that failed once is never asked for again, and the list
// would then open unstyled at the foot of the page.
import css from './studioList.css?inline';

/** The line icons of the places that are no studio; a studio shows its own mark, in the same 20 px column. */
const ICON: Record<Exclude<PlaceId, StudioPlace>, string> = { images: 'image', library: 'books', models: 'chip' };
const WIDTH = 288;
const GAP = 8;

/** The places an account may open, once known. */
let known: { userId: string; ids: ReadonlySet<PlaceId> } | null = null;
let asking: { userId: string; answer: Promise<ReadonlySet<PlaceId> | null> } | null = null;
/** Asked once for the button and its list together; a late answer about an account that has left is nobody's. */
export const askAccess = (userId: string): Promise<ReadonlySet<PlaceId> | null> => {
  if (asking?.userId === userId) return asking.answer;
  const answer = import('@/services/allowedProducts')
    .then((access) => access.getAllowedProducts())
    .then((allowed) => {
      const ids = new Set(visiblePlaces(allowed).map((place) => place.id));
      if (asking?.answer === answer) known = { userId, ids };
      return ids;
    })
    .catch(() => null)
    .finally(() => {
      if (asking?.answer === answer) asking = null;
    });
  asking = { userId, answer };
  return answer;
};

/** Leaving the page ends a call for both people: ask first, then hang up properly. */
const mayLeave = (): boolean => {
  const call = callCenter.snapshot().active;
  if (!call || call.state === 'ended') return true;
  if (!window.confirm('Leaving Stream Studio ends your call. Leave now?')) return false;
  callCenter.hangup();
  return true;
};

/** Stream Studio's dashboard, whatever the address holds (a recap keeps its event in the query). */
const toDashboard = (): void => {
  if (location.search || !['', '#/'].includes(location.hash)) {
    history.pushState(null, '', location.pathname);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }
  window.scrollTo(0, 0);
};

export default function StudioList({ id, anchor, onClose }: { id: string; anchor: React.RefObject<HTMLElement | null>; onClose: () => void }) {
  const account = useAccount();
  // Also while the account check has no answer, or its second step is still owed: the sign-in is here.
  const signedIn = account.status !== 'signed_out' && account.status !== 'loading';
  const userId = account.userId;
  // The rows stay where they are while the list is open: a studio found to be closed to the account goes quiet in place
  // and is left out from the next opening on.
  const [first] = useState(() => (known && known.userId === userId ? known.ids : null));
  const [allowed, setAllowed] = useState(first);
  const [at, setAt] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!signedIn || !userId) return undefined;
    let live = true;
    void askAccess(userId).then((ids) => live && ids && setAllowed(ids));
    return () => {
      live = false;
    };
  }, [signedIn, userId]);

  // The row that had the focus is one the account may not open: it is no link any more, so the next one takes the focus.
  useEffect(() => {
    const now = document.activeElement;
    if (now === document.body || (box.current?.contains(now) && !now?.matches('a[href]'))) box.current?.querySelector<HTMLElement>('a[href]')?.focus({ preventScroll: true });
  }, [allowed]);

  useLayoutEffect(() => {
    const place = () => {
      const r = anchor.current?.getBoundingClientRect();
      if (!r) return;
      // The button left the screen (a turned phone swaps the header for the rail): so does its list.
      if (!r.width && !r.height && box.current?.getBoundingClientRect().width) return onClose();
      const top = r.bottom + GAP;
      setAt({ left: Math.max(GAP, Math.min(r.left, window.innerWidth - WIDTH - GAP)), top, maxHeight: window.innerHeight - top - GAP });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [anchor, onClose]);

  // Escape and a press elsewhere close it; the button gets the focus back.
  useEffect(() => {
    const button = anchor.current;
    box.current?.querySelector<HTMLElement>('a[href]')?.focus({ preventScroll: true });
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
    const rows = [...(box.current?.querySelectorAll<HTMLElement>('a[href]') ?? [])];
    const from = rows.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: from + 1, ArrowUp: from - 1, Home: 0, End: rows.length - 1, Tab: from + (e.shiftKey ? -1 : 1) }[e.key];
    if (to === undefined || !rows.length) return;
    e.preventDefault();
    rows[(to + rows.length) % rows.length]?.focus();
  };

  const rows = PLACES.filter((place) => !first || first.has(place.id)).map((place) => ({
    ...place,
    link: placeLink(place.id, { signedIn }),
    closed: !!allowed && !allowed.has(place.id),
  }));
  const away = rows.find((row) => row.link.away)?.link.away;
  return createPortal(
    <div ref={box} id={id} className="studio-list" role="dialog" aria-label="Switch studio" style={at ?? { opacity: 0 }} onKeyDown={onKeyDown}>
      <style>{css}</style>
      <nav aria-label="DreamStream studios">
        {rows.map(({ id: place, name, about, link, closed }) => {
          const here = place === 'stream';
          return (
            <a
              key={place}
              className={place === 'library' ? 'browse' : undefined}
              href={closed ? undefined : here || link.away ? link.href : mainAppUrl(link.href)}
              aria-disabled={closed || undefined}
              aria-current={here ? 'true' : undefined}
              onClick={(e) => {
                if (!isPlainClick(e.nativeEvent)) return;
                e.preventDefault();
                if (closed) return;
                onClose();
                if (here) toDashboard();
                else if (mayLeave()) go(link.href);
              }}
            >
              {isStudioPlace(place) ? <BrandMark mark={STUDIO_MARK[place]} size={20} /> : <Icon name={ICON[place]} size={18} />}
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
