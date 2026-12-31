// The top left of Stream Studio: the mark (its dashboard), then the studio menu, the same button in the same place with
// the same words as in every other DreamStream studio (components/nav/StudioSwitcher.tsx). The list behind it is its
// own small chunk, loaded when the menu is first opened, and drawn from the one list of places (components/nav/places.ts).
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useMenuCode } from '@/components/nav/useMenuCode';
import { mainAppUrl } from '@/services/liveLink';
import { useAccount } from '../account';
import { Icon } from '../ui/icons';
import { StreamStudioMark } from '../ui/logo';
import { useDismiss } from '../ui/useDismiss';

const loadList = () => import('./StudioList');

export function StudioSwitch({ onHome }: { /** The mark's press: Stream Studio's dashboard; none where there is none yet. */ onHome?: () => void }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  // The list's file did not come (offline, or a release replaced it). The page and a call in progress stay as they are.
  const [missing, setMissing] = useState(false);
  const { code, preload } = useMenuCode(loadList, open, () => {
    close();
    setMissing(true);
  });
  useDismiss(missing, () => setMissing(false), bar);
  // What the account may open is asked with the list, ahead of the press, so no row goes away under a finger.
  const { userId } = useAccount();
  useEffect(() => {
    if (code && userId) void code.askAccess(userId);
  }, [code, userId]);
  return (
    <div ref={bar} className="studio-sw">
      {onHome ? (
        <button className="rail-logo" onClick={onHome} aria-label="Stream Studio, dashboard"><StreamStudioMark /></button>
      ) : (
        <span className="rail-logo"><StreamStudioMark /></span>
      )}
      <button
        ref={button}
        className="sw-btn"
        aria-label="DreamStream Stream Studio, switch studio"
        title="Switch studio"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onPointerEnter={preload}
        onFocus={preload}
        onClick={() => {
          setMissing(false);
          setOpen((o) => !o);
        }}
      >
        <span className="logo-text"><small>DreamStream</small> Stream Studio</span>
        <Icon name="chevronDown" size={16} />
        <Icon name="apps" size={18} />
      </button>
      {open && code && <code.default id={listId} anchor={button} onClose={close} />}
      {missing && (
        <div className="sw-missing" role="alert">
          <b>The menu didn’t open</b>
          <p>Check your connection. If Stream Studio was just updated, reload the page.</p>
          <button onClick={() => location.reload()}>Reload</button>
          <a href={mainAppUrl('/')}>DreamStream home</a>
        </div>
      )}
    </div>
  );
}
