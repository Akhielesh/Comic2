// The Library's set shelves (PUB-3): one extra listing query for public set rows (the same listing rule as every Library
// list, services/publicListing.ts), split into Series and Collections & magazines, plus New from series you follow (one
// `.in` query for this device's followed slugs, on open). ds Shelf rows: swipe on touch, arrows only on fine pointers; an
// h2 per shelf, h3 per card. A shelf with nothing in it does not render. Read-only links to each page (/c/<slug>).

import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../../services/supabase';
import { filterPublicListing } from '../../../services/publicListing';
import { followedSeries } from '../../../services/seriesFollow';
import { SHARE_PATH } from '../../../shared/comic/publication';
import { cn } from '../../../lib/utils';
import { Shelf } from '../../ds/Shelf';
import { COMIC_CARD_STACK } from '../../ds/ComicCard';
import { RatingWord } from './RatingWord';
import { TILE, TILE_COVER, TILE_LINE, TILE_TITLE, type ShelfLook } from './tileLook';
import { foldLine, issueLabels, latestN, setCardLine, setCardOf, setShelves, type SetShelfCard } from './setShelves';

/**
 * Only columns every Library list already reads (services/db.ts GALLERY_CARD_SELECT); the publish time is the mirrored
 * state's `publishedAt` (projects has no published_at column), and the order is the row's created_at, as in the grid.
 */
export const SET_SELECT = 'id,name,created_at,content_rating,is_public,is_forced_private,shareSlug:state->shareSlug,publicCover:state->publicCover,publishedAt:state->publishedAt,studioVersion:state->studioVersion,setKind:state->setKind,setCount:state->setCount,setMembers:state->setMembers';
const SHELF_MAX = 24;
const SHELF_LOOK: ShelfLook = { cardPx: 160 };
const PUBLIC_BUCKET = 'comic-assets';

const coverUrl = (path?: string) => (path ? supabase.storage.from(PUBLIC_BUCKET).getPublicUrl(path).data?.publicUrl || undefined : undefined);
const cardsOf = (data: unknown): SetShelfCard[] => (Array.isArray(data) ? data : []).map((r) => setCardOf({ ...(r as Record<string, unknown>), state: r })).filter((c): c is SetShelfCard => !!c);

export const SetShelfTile: React.FC<{ card: SetShelfCard; note?: string }> = ({ card, note }) => {
  const url = coverUrl(card.coverPath);
  const fold = foldLine(card);
  return (
    <a href={SHARE_PATH(card.slug)} className={TILE} data-set-card={card.kind}>
      <span className={cn(TILE_COVER, card.kind === 'series' && COMIC_CARD_STACK)}>
        {url && <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" />}
      </span>
      <h3 className={TILE_TITLE} dir="auto">
        {card.name}
      </h3>
      <p className={TILE_LINE}>
        <RatingWord rating={card.rating} />
        <span>
          {note ?? setCardLine(card)}
          {fold && !note ? ` · ${fold}` : ''}
        </span>
      </p>
    </a>
  );
};

/** The set rows and the followed ones (one listing query each); a failure of the first throws. */
export async function loadSetRows(): Promise<{ rows: SetShelfCard[]; followed: SetShelfCard[] }> {
  const { data, error } = await filterPublicListing(supabase.from('projects').select(SET_SELECT))
    .not('state->>setKind', 'is', null)
    .order('created_at', { ascending: false, nullsFirst: false })
    .limit(SHELF_MAX);
  if (error) throw error;
  const slugs = followedSeries();
  let followed: SetShelfCard[] = [];
  if (slugs.length) {
    const res = await filterPublicListing(supabase.from('projects').select(SET_SELECT)).in('state->>shareSlug', slugs).limit(slugs.length);
    if (!res.error) followed = cardsOf(res.data);
  }
  return { rows: cardsOf(data), followed };
}

export interface SetShelvesProps {
  kidsOnly?: boolean;
  onIssueLabels?: (labels: Map<string, string>) => void;
  /** Whether there is a shelf to see (Arrange says when a section has nothing right now). */
  onShows?: (shows: boolean) => void;
  /** The covers' size and spacing, the same on every shelf of the page. */
  look?: ShelfLook;
  load?: typeof loadSetRows;
}

/** Loads the set rows once (and the followed ones), renders the shelves, and hands the grid its issue labels. */
export const SetShelves: React.FC<SetShelvesProps> = ({ kidsOnly = false, onIssueLabels, onShows, look = SHELF_LOOK, load = loadSetRows }) => {
  const [rows, setRows] = useState<SetShelfCard[]>([]);
  const [followed, setFollowedRows] = useState<SetShelfCard[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    setState('loading');
    void (async () => {
      try {
        const { rows: found, followed: follows } = await load();
        if (!alive) return;
        setRows(found);
        setFollowedRows(follows);
        setState('ready');
      } catch {
        if (alive) setState('error');
      }
    })();
    return () => {
      alive = false;
    };
  }, [attempt, load]);
  const shelves = useMemo(() => setShelves(rows, followed, kidsOnly), [rows, followed, kidsOnly]);
  useEffect(() => onIssueLabels?.(issueLabels([...rows, ...followed])), [rows, followed, onIssueLabels]);
  const loading = state === 'loading';
  const failed = state === 'error';
  const following = (loading || failed || shelves.following.length > 0) && followedSeries().length > 0;
  const shows = following || failed || shelves.series.length > 0 || shelves.collections.length > 0;
  useEffect(() => onShows?.(shows), [shows, onShows]);
  if (!shows) return null;
  return (
    <div className="library-set-shelves flex flex-col gap-6" data-set-shelves="">
      {following && (
        <Shelf title="New from series you follow" items={shelves.following} getKey={(c) => c.id} {...look} loading={loading} error={failed} onRetry={() => setAttempt((n) => n + 1)} renderItem={(c) => <SetShelfTile card={c} note={`Latest: Issue ${latestN(c)}`} />} />
      )}
      <Shelf title="Series" items={shelves.series} getKey={(c) => c.id} {...look} error={failed} onRetry={() => setAttempt((n) => n + 1)} renderItem={(c) => <SetShelfTile card={c} />} />
      <Shelf title="Collections & magazines" items={shelves.collections} getKey={(c) => c.id} {...look} deferRender={!look.fit} renderItem={(c) => <SetShelfTile card={c} />} />
    </div>
  );
};

export default SetShelves;
