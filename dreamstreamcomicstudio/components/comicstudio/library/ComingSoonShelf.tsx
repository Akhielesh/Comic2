// The Library's Coming soon shelf (PUB-5; docs/features/public-library.md § Coming soon): public comics scheduled for
// later, soonest first, from one listing query on open (services/publicListing.ts filterComingSoon: the same rule as
// every list, with the release clause inverted). Each card says when it comes out in the reader's own zone ("Out Fri
// 18 Dec") and links to its Coming soon page. Nothing refreshes it on a timer: a comic whose time passes joins the
// other lists the next time the Library is opened. A shelf with nothing in it does not render; one to three cards have
// their words beside the cover.

import React, { useEffect, useState } from 'react';
import { supabase } from '../../../services/supabase';
import { filterComingSoon } from '../../../services/publicListing';
import { SHARE_PATH, SLUG_RE } from '../../../shared/comic/publication';
import { isContentRating, type ContentRating } from '../../../shared/comic/safety';
import { deviceZone, outShort, readReleaseAt } from '../../../shared/comic/release/schedule';
import { cn } from '../../../lib/utils';
import { Shelf } from '../../ds/Shelf';
import { RatingWord } from './RatingWord';
import { PICK_LOOK, SHORT_ROW_MAX } from './shelfLook';
import { TILE, TILE_BESIDE, TILE_BESIDE_WORDS, TILE_COVER, TILE_LINE, TILE_TITLE, type ShelfLook } from './tileLook';

/** Only columns the Library lists already read, plus the mirrored release time. */
export const COMING_SOON_SELECT = 'id,name,content_rating,is_public,is_forced_private,shareSlug:state->shareSlug,publicCover:state->publicCover,studioVersion:state->studioVersion,releaseAt:state->releaseAt';
const SHELF_MAX = 12;
const SHELF_LOOK: ShelfLook = { cardPx: 160 };
const PUBLIC_BUCKET = 'comic-assets';

export interface ComingSoonCard {
  id: string;
  slug: string;
  name: string;
  releaseAt: number;
  coverPath?: string;
  rating?: ContentRating;
}

/** A row the query returned, shape-checked (anything odd is left out). */
export const comingSoonCardOf = (r: Record<string, unknown>): ComingSoonCard | null => {
  const raw = r.releaseAt;
  const releaseAt = readReleaseAt(typeof raw === 'string' && /^\d{13}$/.test(raw) ? Number(raw) : raw);
  if (typeof r.id !== 'string' || typeof r.shareSlug !== 'string' || !SLUG_RE.test(r.shareSlug) || releaseAt === undefined) return null;
  return {
    id: r.id,
    slug: r.shareSlug,
    name: typeof r.name === 'string' && r.name.trim() ? r.name.trim() : 'Untitled comic',
    releaseAt,
    ...(typeof r.publicCover === 'string' && r.publicCover.startsWith('pub/') ? { coverPath: r.publicCover } : {}),
    ...(isContentRating(r.content_rating) ? { rating: r.content_rating } : {})
  };
};

/** The scheduled public comics, soonest first (a failure throws). */
export async function loadComingSoon(now: number = Date.now()): Promise<ComingSoonCard[]> {
  const { data, error } = await filterComingSoon(supabase.from('projects').select(COMING_SOON_SELECT), now)
    .order('state->>releaseAt', { ascending: true })
    .limit(SHELF_MAX);
  if (error) throw error;
  return (Array.isArray(data) ? data : []).map((r) => comingSoonCardOf(r as Record<string, unknown>)).filter((c): c is ComingSoonCard => !!c);
}

export const ComingSoonTile: React.FC<{ card: ComingSoonCard; tz: string; beside?: boolean }> = ({ card, tz, beside = false }) => {
  const url = card.coverPath ? supabase.storage.from(PUBLIC_BUCKET).getPublicUrl(card.coverPath).data?.publicUrl : undefined;
  const words = (
    <>
      <h3 className={cn(TILE_TITLE, beside && 'mt-0')} dir="auto">
        {card.name}
      </h3>
      <p className={cn(TILE_LINE, 'tabular-nums')}><RatingWord rating={card.rating} /><span>{outShort(card.releaseAt, tz)}</span></p>
    </>
  );
  return (
    <a href={SHARE_PATH(card.slug)} className={beside ? TILE_BESIDE : TILE} data-coming-soon="">
      <span className={TILE_COVER}>
        {url && <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" />}
      </span>
      {beside ? <span className={TILE_BESIDE_WORDS}>{words}</span> : words}
    </a>
  );
};

export interface ComingSoonShelfProps {
  kidsOnly?: boolean;
  /** Whether there is a shelf to see (Arrange says when a section has nothing right now). */
  onShows?: (shows: boolean) => void;
  /** The covers' size and spacing, the same on every shelf of the page. */
  look?: ShelfLook;
  load?: () => Promise<ComingSoonCard[]>;
}

/** Loads once on open; a kids-only Library shows the G and PG ones. */
export const ComingSoonShelf: React.FC<ComingSoonShelfProps> = ({ kidsOnly = false, onShows, look = SHELF_LOOK, load = loadComingSoon }) => {
  const [cards, setCards] = useState<ComingSoonCard[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [tz] = useState(deviceZone);
  useEffect(() => {
    let alive = true;
    setState('loading');
    load()
      .then((found) => {
        if (!alive) return;
        setCards(found);
        setState('ready');
      })
      .catch(() => {
        if (alive) setState('error');
      });
    return () => {
      alive = false;
    };
  }, [attempt, load]);
  const shown = kidsOnly ? cards.filter((c) => c.rating === 'G' || c.rating === 'PG') : cards;
  // Loading and empty render nothing (a shelf that may well be empty never flashes skeletons); a failure says so.
  const shows = state === 'error' || (state === 'ready' && shown.length > 0);
  useEffect(() => onShows?.(shows), [shows, onShows]);
  if (!shows) return null;
  const beside = shown.length <= SHORT_ROW_MAX;
  return (
    <Shelf
      title="Coming soon"
      items={shown}
      getKey={(c) => c.id}
      {...(beside ? PICK_LOOK : look)}
      error={state === 'error'}
      onRetry={() => setAttempt((n) => n + 1)}
      renderItem={(c) => <ComingSoonTile card={c} tz={tz} beside={beside} />}
    />
  );
};

export default ComingSoonShelf;
