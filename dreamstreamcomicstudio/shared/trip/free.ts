// A sight nobody pays for. "No ticket price found" is wrong of it, on the board and in the sum of the trip.
import type { TripSight } from './types.js';

/** The good point a sight gets when its page says that entry is free for everybody, at any time. */
export const FREE_TO_ENTER = 'Free to enter';
export const entersFree = (s: Pick<TripSight, 'pros' | 'price'>): boolean => !s.price && s.pros.some((p) => p.text === FREE_TO_ENTER);
