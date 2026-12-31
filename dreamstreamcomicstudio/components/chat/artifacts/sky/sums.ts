// The heavy half of the sky: another night, or the dates ahead. It loads the star library, so only the worker and the
// way round it import this file.
import { aheadOf } from '../../../../shared/sky/ahead';
import { nightOf } from '../../../../shared/sky/night';
import type { SkyAhead, SkyNight, SkyPlace } from '../../../../shared/sky/types';

export interface SkyJob { place: SkyPlace; date: string; /** Also the dates ahead, from this moment. */ now?: number }
export interface SkySums { night: SkyNight; ahead?: SkyAhead[] }
export const doSums = ({ place, date, now }: SkyJob): SkySums => ({ night: nightOf(place, date), ...(now === undefined ? {} : { ahead: aheadOf(place, now) }) });
