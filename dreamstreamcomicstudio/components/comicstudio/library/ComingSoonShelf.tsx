// The Library's Coming soon shelf (PUB-5; docs/features/public-library.md § Coming soon): public comics scheduled for
// later, soonest first, from one listing query on open (services/publicListing.ts filterComingSoon: the same rule as
// every list, with the release clause inverted). Each card says when it comes out in the reader's own zone ("Out Fri
// 18 Dec") and links to its Coming soon page. Nothing refreshes it on a timer: a comic whose time passes joins the
// other lists the next time the Library is opened. A shelf with nothing in it does not render.

import React, { useEffect, useState } from 'react';
import { supabase } from '../../../services/supabase';
import { filterComingSoon } from '../../../services/publicListing';
import { SHARE_PATH, SLUG_RE } from '../../../shared/comic/publication';
import { isContentRating, type ContentRating } from '../../../shared/comic/safety';
import { deviceZone, outShort, readReleaseAt } from '../../../shared/comic/release/schedule';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, RADIUS_CONTROL } from '../../chat/studioDesign';
import { Shelf } from '../../ds/Shelf';
import { RatingBadge } from '../safety/RatingBadge';

/** Only columns the Library lists already read, plus the mirrored release time. */
export const COMING_SOON_SELECT = 'id,name,content_rating,is_public,is_forced_private,shareSlug:state->shareSlug,publicCover:state->publicCover,studioVersion:state->studioVersion,releaseAt:state->releaseAt';
const SHELF_MAX = 12;
const CARD_PX = 160;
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

export const ComingSoonTile: React.FC<{ card: ComingSoonCard; tz: string }> = ({ card, tz }) => {
  const url = card.coverPath ? supabase.storage.from(PUBLIC_BUCKET).getPublicUrl(card.coverPath).data?.publicUrl : undefined;
  return (
    <a href={SHARE_PATH(card.slug)} className={cn('block', RADIUS_CONTROL, FOCUS_RING)} data-coming-soon="">
      <span className={cn('relative block aspect-[2/3] overflow-hidden bg-[var(--ds-well)]', RADIUS_CONTROL)}>
        {url && <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" />}
        {card.rating && (
          <span className="absolute left-1.5 top-1.5">
            <RatingBadge rating={card.rating} onArt />
          </span>
        )}
      </span>
      <h3 className="m-0 mt-2 line-clamp-2 text-[14px] font-semibold text-[var(--ds-ink)] [overflow-wrap:anywhere]" dir="auto">
        {card.name}
      </h3>
      <p className="m-0 text-[12px] tabular-nums text-[var(--ds-muted)]">{outShort(card.releaseAt, tz)}</p>
    </a>
  );
};

/** Loads once on open; a kids-only Library shows the G and PG ones. */
export const ComingSoonShelf: React.FC<{ kidsOnly?: boolean; load?: () => Promise<ComingSoonCard[]> }> = ({ kidsOnly = false, load = loadComingSoon }) => {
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
  if (state === 'loading' || (state === 'ready' && !shown.length)) return null;
  return (
    <Shelf
      title="Coming soon"
      items={shown}
      getKey={(c) => c.id}
      cardPx={CARD_PX}
      error={state === 'error'}
      onRetry={() => setAttempt((n) => n + 1)}
      renderItem={(c) => <ComingSoonTile card={c} tz={tz} />}
    />
  );
};

export default ComingSoonShelf;
