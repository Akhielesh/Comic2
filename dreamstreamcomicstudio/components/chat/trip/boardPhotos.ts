// The pictures of a board, in the shape the page shows them. Two rules live here: a picture nobody is named for is not
// shown, and a picture stands for a place only when it is a picture of that place.
import type { TripBoardData, TripPlace } from '../../../shared/trip/types';
import { visitsOf } from './listModel';
import { readPhoto, type Photo } from './photo';

export { readPhoto, type Photo } from './photo';

/** The pictures of the board, each once. */
export const photosOf = (board: Pick<TripBoardData, 'photos'>): Photo[] => {
  const seen = new Set<string>();
  return board.photos.map(readPhoto).filter((p): p is Photo => !!p && !seen.has(p.src) && !!seen.add(p.src));
};

/** The picture a board opens with: one of its own, else one of a sight at the first stop. */
export const coverOf = (board: Pick<TripBoardData, 'photos' | 'sights' | 'brief'>): Photo | null => {
  const first = board.brief.stops[0]?.key;
  return photosOf(board)[0] ?? readPhoto(board.sights.find((s) => s.placeKey === first && s.image)?.image) ?? readPhoto(board.sights.find((s) => s.image)?.image);
};

const plain = (text: string): string => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/**
 * One picture for every stop, each picture once. The research names the wide picture of a town after the town ("Lisbon,
 * Portugal"); without one, a picture of a sight there stands in under the sight's own name. A stop without either has none.
 */
export const stopPhotos = (board: Pick<TripBoardData, 'photos' | 'sights' | 'brief'>): Map<string, Photo> => {
  const own = photosOf(board);
  const used = new Set<string>();
  const out = new Map<string, Photo>();
  const isOf = (p: Photo, stop: TripPlace): boolean => {
    const alt = plain(p.alt);
    const name = plain(stop.name);
    return alt === name || (!!stop.country && alt === `${name}, ${plain(stop.country)}`);
  };
  for (const stop of board.brief.stops) {
    const visits = visitsOf(board.brief, stop.key).map((v) => v.key);
    const found = own.find((p) => !used.has(p.src) && isOf(p, stop))
      ?? board.sights.filter((s) => visits.includes(s.placeKey)).map((s) => readPhoto(s.image)).find((p): p is Photo => !!p && !used.has(p.src));
    if (!found) continue;
    used.add(found.src);
    out.set(stop.key, found);
  }
  return out;
};

/** Another picture of a stop than the one at the head of the page, for where its days begin. */
export const chapterPhotos = (board: Pick<TripBoardData, 'photos' | 'sights' | 'brief'>): Map<string, Photo> => {
  const head = new Set([...stopPhotos(board).values()].map((p) => p.src));
  return stopPhotos({ ...board, photos: photosOf(board).filter((p) => !head.has(p.src)), sights: [] });
};

/** The pictures the page has not shown yet: neither at its head, nor with a day or a place. Nothing is shown twice. */
export const otherPhotos = (board: Pick<TripBoardData, 'photos' | 'sights' | 'brief' | 'stays' | 'food' | 'days'>): Photo[] => {
  const shown = new Set([...stopPhotos(board).values(), ...(board.days.length && board.brief.stops.length > 1 ? chapterPhotos(board).values() : [])].map((p) => p.src));
  for (const item of [...board.stays, ...board.food, ...board.sights]) {
    const photo = readPhoto(item.image);
    if (photo) shown.add(photo.src);
  }
  return photosOf(board).filter((p) => !shown.has(p.src));
};
