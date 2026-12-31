// Real pictures for the board: one wide picture of every stop first (the first of them leads the board), then the
// sights chosen for this person. A place without a free, named and matching picture simply has none.

import type { TripImage } from '../../../../../shared/trip/types.js';
import { heroesFor, picturesFor } from '../../../lib/travel/wikimediaPhotos.js';
import { nothing, type TripJob } from '../contract.js';
import { howManyAt } from './sightRead.js';
import { sightsAt } from './sights.js';

const MAX_SIGHTS = 12;

export const photosJob: TripJob = {
  section: 'photos',
  step: 'trip_photos',
  ms: 20_000,
  key: (brief) => JSON.stringify(['photos', brief.stops.map((s) => [s.key, s.name, s.country, s.lat.toFixed(2), s.lng.toFixed(2), howManyAt(s, brief)]), brief.pace, !!brief.children, brief.interests, brief.mustDo, brief.avoid]),
  run: async ({ brief, signal }) => {
    const [heroes, sights] = await Promise.all([
      heroesFor(brief.stops, signal),
      sightsAt(brief, signal).then(async (perStop) => {
        // The first sights of every stop in turn, so a trip of four towns does not show twelve pictures of one.
        const longest = Math.max(0, ...perStop.map((p) => p.chosen.length));
        const inTurn = Array.from({ length: longest }, (_, i) => perStop.flatMap((p) => (p.chosen[i] ? [{ stop: p.stop, l: p.chosen[i].listing }] : []))).flat();
        return picturesFor(
          inTurn.slice(0, MAX_SIGHTS * 2).map(({ stop, l }) => ({
            name: l.name, near: stop,
            ...(l.alt ? { alt: l.alt } : {}), ...(l.image ? { file: l.image } : {}), ...(l.wikipedia ? { article: l.wikipedia } : {}), ...(l.wikidata ? { wikidata: l.wikidata } : {})
          })),
          signal
        );
      })
    ]);
    signal.throwIfAborted();
    const seen = new Set<string>();
    const fresh = (p: TripImage | null): p is TripImage => !!p && !seen.has(p.pageUrl) && !!seen.add(p.pageUrl);
    const first = heroes.filter(fresh);
    const photos = [...first, ...sights.filter(fresh).slice(0, MAX_SIGHTS)];
    if (!photos.length) return nothing('No free picture that surely shows these places was found');
    const n = photos.length - first.length;
    const note = [first.length ? `${first.length} of ${brief.stops.length} ${brief.stops.length === 1 ? 'stop' : 'stops'}` : '', n ? `${n} ${n === 1 ? 'sight' : 'sights'}` : ''].filter(Boolean).join(' and ');
    return { patch: { photos }, state: first.length === brief.stops.length ? 'ready' : 'partial', note: `Pictures of ${note}` };
  }
};
