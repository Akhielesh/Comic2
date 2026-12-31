import type { TripJob } from '../contract.js';
import { calendarJob } from './calendar.js';
import { climateJob } from './climate.js';
import { entryJob } from './entry.js';
import { flightsJob } from './flights.js';
import { foodJob } from './food.js';
import { groundJob } from './ground.js';
import { moneyJob } from './money.js';
import { newsJob } from './news.js';
import { phraseJob } from './phrase.js';
import { photosJob } from './photos.js';
import { sightsJob } from './sights.js';
import { staysJob } from './stays.js';

/** Every specialist. They run side by side; none reads another's answer. */
export const TRIP_JOBS: TripJob[] = [climateJob, flightsJob, groundJob, staysJob, foodJob, sightsJob, calendarJob, entryJob, moneyJob, newsJob, photosJob, phraseJob];
