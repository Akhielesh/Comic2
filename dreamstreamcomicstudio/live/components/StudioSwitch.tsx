// The top left of Stream Studio: the mark (its dashboard), then the studio menu, the same button in the same place with
// the same words as in every other DreamStream studio (components/nav/StudioSwitcher.tsx). The list behind it is its
// own small chunk, loaded when the menu is first opened, and drawn from the one list of places (components/nav/places.ts).
import React, { Suspense, useCallback, useId, useRef, useState } from 'react';
import { Icon } from '../ui/icons';
import { StreamStudioMark } from '../ui/logo';

const loadList = () => import('./StudioList');
const StudioList = React.lazy(loadList);

export function StudioSwitch({ onHome }: { /** The mark's press: Stream Studio's dashboard; none where there is none yet. */ onHome?: () => void }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const preload = () => void loadList().catch(() => undefined);
  return (
    <div className="studio-sw">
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
        onClick={() => setOpen((o) => !o)}
      >
        <span className="logo-text"><small>DreamStream</small>Stream Studio</span>
        <Icon name="chevronDown" size={16} />
        <Icon name="apps" size={18} />
      </button>
      {open && <Suspense fallback={null}><StudioList id={listId} anchor={button} onClose={close} /></Suspense>}
    </div>
  );
}
