// "Use this look" landing in one of the person's comics (STY-5; style-from-drawings.md § Studio Originals as looks): the
// Library's sheet opened this comic with a Studio Original's look to add. Once the comic has loaded, the look is adopted
// exactly as the studio's own tiles adopt it (library_use `original:<key>`, free, instant), and the Undo toast says
// "Added the look of West of the Glass Hills · free · Undo". Already there: one plain line. A rule that refuses it (a G
// comic) posts its note with the closest looks in the chat; when there is no note, the toast says the one sentence.
// Runs once per comic opening; nothing is fetched here and nothing repeats.

import React, { useEffect, useRef } from 'react';
import { toast as showToast } from '../../ds/Toast';
import type { StudioController } from '../types';
import { kitAdoptItem } from './sourceModel';
import { useAdopt } from './useAdopt';

export interface PendingLookAdoptProps {
  studio: StudioController;
  /** The kit key ("glass-hills"). */
  lookKey: string;
  /** Told once the adoption has been asked for (App forgets the request). */
  onDone?: () => void;
}

export const PendingLookAdopt: React.FC<PendingLookAdoptProps> = ({ studio, lookKey, onDone }) => {
  const adopter = useAdopt(studio);
  const started = useRef(false);
  const ready = !!studio.doc;
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const adopterRef = useRef(adopter);
  adopterRef.current = adopter;

  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    const item = kitAdoptItem(lookKey);
    if (!item) {
      doneRef.current?.();
      return;
    }
    void adopterRef.current
      .adopt(item, { kind: 'style' }, { kind: 'this' })
      .then((out) => {
        if (!out.ok && 'words' in out && !adopterRef.current.noteFor(item.itemId, out.from)) showToast({ title: out.words });
      })
      .catch(() => showToast({ title: `The look of ${item.title} couldn't be added. Try Use this look again.` }))
      .finally(() => doneRef.current?.());
  }, [ready, lookKey]);

  // The Undo toast lives as long as the comic is open (not only while App still holds the request).
  return <>{adopter.toast}</>;
};

export default PendingLookAdopt;
