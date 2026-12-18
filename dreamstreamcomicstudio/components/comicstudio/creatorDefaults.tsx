// Creator preferences in the studio (dr-chatlink): "Remember for my next comics" in Comic settings, and New comic's
// "Starts with your saved defaults" line. Saved only on the person's tap (POST /projects/:id/remember-defaults: the
// server builds the rows from the comic's look and format); read once per New comic form per page session, never on a
// timer. Neither is shown to a young creator (owner decision 6). Free: nothing here spends.

import React, { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { get, post } from '../../services/apiClient';
import { userFacingErrorMessage } from '../../services/apiErrors';
import type { ComicDoc } from '../../shared/comic/doc';
import { creatorPreferenceItems, type CreatorPrefItem } from '../../shared/comic/creatorPrefs';
import { Button } from '../ds/Button';
import { MUTED } from '../chat/studioDesign';
import { cn } from '../../lib/utils';

const known = new Map<string, Promise<CreatorPrefItem[]>>();

/** The person's saved defaults, read once per page session (a failure is not kept: the next New comic asks again). */
export function fetchComicDefaults(accountId: string): Promise<CreatorPrefItem[]> {
  const hit = known.get(accountId);
  if (hit) return hit;
  const promise = get<{ items?: unknown }>('/api/comic/preferences')
    .then((res) => (Array.isArray(res?.items) ? (res.items as CreatorPrefItem[]).filter((i) => i && typeof i.content === 'string') : []))
    .catch(() => {
      known.delete(accountId);
      return [] as CreatorPrefItem[];
    });
  known.set(accountId, promise);
  return promise;
}

/** "Ink wash · storybook · 2:3 pages · …": the saved rows as one line (their labels dropped). */
export const defaultsWords = (items: readonly CreatorPrefItem[]): string =>
  items.map((i) => i.content.replace(/^Comic (look|format):\s*/i, '')).filter(Boolean).join(' · ');

/** New comic's line: what the next comic starts with, when the person saved defaults. */
export function SavedDefaultsLine({ accountId, young }: { accountId?: string; young: boolean }) {
  const [items, setItems] = useState<CreatorPrefItem[]>([]);
  useEffect(() => {
    if (!accountId || young) return;
    let live = true;
    void fetchComicDefaults(accountId).then((next) => live && setItems(next));
    return () => {
      live = false;
    };
  }, [accountId, young]);
  if (young || !items.length) return null;
  return (
    <p className={cn('mx-auto my-0 w-full max-w-[1080px] px-4 pt-3 text-[12.5px] medium:px-8', MUTED)} data-saved-defaults>
      Starts with your saved defaults: <span className="text-[var(--ds-ink)]">{defaultsWords(items)}</span>. Say otherwise and the Director follows you.
    </p>
  );
}

/** Comic settings' "For my next comics": what will be kept, and the one button that keeps it. */
export function RememberDefaults({ doc, accountId }: { doc: ComicDoc; accountId?: string }) {
  const items = creatorPreferenceItems(doc);
  const [state, setState] = useState<{ kind: 'idle' | 'saving' | 'saved' } | { kind: 'error'; text: string }>({ kind: 'idle' });
  const remember = async () => {
    setState({ kind: 'saving' });
    try {
      await post(`/api/comic/projects/${encodeURIComponent(doc.id)}/remember-defaults`, {});
      if (accountId) known.delete(accountId);
      setState({ kind: 'saved' });
    } catch (err) {
      setState({ kind: 'error', text: userFacingErrorMessage(err, 'Couldn’t save your defaults right now. Try again in a moment.') });
    }
  };
  return (
    <div className="space-y-2" data-remember-defaults>
      <p className={cn('m-0 text-[12px]', MUTED)}>
        {items.length ? <>Keep <span className="text-[var(--ds-ink)]">{defaultsWords(items)}</span> as the start for your next comics.</> : 'Choose a look or a format first.'}
      </p>
      <Button variant="outline" size="sm" onClick={() => void remember()} disabled={!items.length || state.kind === 'saving'} loading={state.kind === 'saving'}>
        Remember for my next comics
      </Button>
      <p role="status" className={cn('m-0 text-[12px]', MUTED)}>
        {state.kind === 'saved' ? (
          <span className="inline-flex items-center gap-1.5"><Check className="h-3.5 w-3.5" aria-hidden /> Remembered. See or remove it in Chat Settings → Memory.</span>
        ) : state.kind === 'error' ? state.text : null}
      </p>
    </div>
  );
}
