// Chat Settings → Memory: "Saved in your account" (dr-chatlink). What DreamStream keeps across products in the person's
// account (server user_memories; GET /api/chat/memory/list), each with Remove (DELETE /api/chat/memory/:id), and a
// Comic Studio filter for the defaults saved with "Remember for my next comics" (product 'comic_studio'; the server
// always includes them, however many newer memories there are). Read once when the tab opens, never on a timer.
// Removing a Comic Studio row also forgets New comic's read of the defaults.

import React, { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { del, get } from '../../services/apiClient';
import { userFacingErrorMessage } from '../../services/apiErrors';
import { Segmented } from '../ds/Segmented';
import { IconButton } from '../ds/IconButton';
import { MUTED } from './studioDesign';
import { cn } from '../../lib/utils';
import { forgetComicDefaults } from '../comicstudio/comicDefaultsCache';

export interface ServerMemoryRow {
  id: string;
  product: string;
  kind: string;
  content: string;
}

export type MemoryFilter = 'all' | 'comic_studio';
export const COMIC_STUDIO_PRODUCT = 'comic_studio';

/** Where a row came from, in plain words. */
export const memorySourceLabel = (product: string): string =>
  product === COMIC_STUDIO_PRODUCT ? 'Comic Studio' : product === 'chat_studio_connected' ? 'Chat · from connected apps' : 'Chat';

export const filterMemories = (rows: readonly ServerMemoryRow[], filter: MemoryFilter): ServerMemoryRow[] =>
  filter === 'comic_studio' ? rows.filter((r) => r.product === COMIC_STUDIO_PRODUCT) : [...rows];

export function ServerMemoryList({ signedIn }: { signedIn: boolean }) {
  const [rows, setRows] = useState<ServerMemoryRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<MemoryFilter>('all');
  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    get<{ memories?: unknown }>('/api/chat/memory/list')
      .then((res) => {
        if (!live) return;
        const list = Array.isArray(res?.memories) ? (res.memories as ServerMemoryRow[]) : [];
        setRows(list.filter((r) => r && typeof r.id === 'string' && typeof r.content === 'string'));
      })
      .catch((err) => live && setError(userFacingErrorMessage(err, 'Couldn’t load what is saved in your account right now.')));
    return () => {
      live = false;
    };
  }, [signedIn]);
  if (!signedIn) return null;
  const remove = async (id: string) => {
    const before = rows;
    const comic = rows?.find((r) => r.id === id)?.product === COMIC_STUDIO_PRODUCT;
    setRows((now) => (now ? now.filter((r) => r.id !== id) : now));
    try {
      await del(`/api/chat/memory/${encodeURIComponent(id)}`);
      // New comic's "Starts with your saved defaults" line reads afresh next time, without the removed row.
      if (comic) forgetComicDefaults();
    } catch (err) {
      setRows(before);
      setError(userFacingErrorMessage(err, 'Couldn’t remove that right now. Try again in a moment.'));
    }
  };
  const shown = rows ? filterMemories(rows, filter) : [];
  return (
    <section aria-labelledby="server-memory-heading" className="space-y-2" data-server-memory>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="server-memory-heading" className="m-0 text-[13px] font-semibold text-[var(--ds-ink)]">Saved in your account</h3>
        <Segmented
          label="Show"
          size="sm"
          value={filter}
          onChange={(v) => setFilter(v === 'comic_studio' ? 'comic_studio' : 'all')}
          options={[{ value: 'all', label: 'All' }, { value: 'comic_studio', label: 'Comic Studio' }]}
        />
      </div>
      {error && <p role="alert" className={cn('m-0 text-[12px]', MUTED)}>{error}</p>}
      {rows === null && !error ? (
        <p className={cn('m-0 text-[12px]', MUTED)} aria-busy="true">Loading…</p>
      ) : rows && !shown.length ? (
        <p className={cn('m-0 text-[12px]', MUTED)}>
          {filter === 'comic_studio' ? 'Nothing saved for Comic Studio. In a comic, Comic settings → Remember for my next comics keeps its look and format.' : 'Nothing saved in your account yet.'}
        </p>
      ) : (
        <ul className="m-0 list-none space-y-1 p-0">
          {shown.map((r) => (
            <li key={r.id} className="flex items-start gap-2 rounded-[var(--ds-radius-control)] border border-[var(--ds-hairline-soft)] px-3 py-2">
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] text-[var(--ds-ink)]">{r.content}</span>
                <span className={cn('block text-[11.5px]', MUTED)}>{memorySourceLabel(r.product)}</span>
              </span>
              <IconButton label={`Remove “${r.content.slice(0, 40)}”`} onClick={() => void remove(r.id)} size="sm">
                <Trash2 className="h-4 w-4" aria-hidden />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
