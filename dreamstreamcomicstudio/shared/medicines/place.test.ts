// The country behind a time zone or a language, and none where they do not say.
import { describe, expect, it } from 'vitest';
import { EMERGENCY_COUNTRIES } from './emergency.js';
import { countryHere } from './place.js';

const at = (timeZone?: string, ...languages: string[]) => countryHere({ timeZone, languages });

describe('the country somebody is probably in', () => {
  it('comes from the time zone, before the language', () => {
    expect([at('Europe/Berlin', 'en-GB'), at('America/Chicago'), at('Asia/Kolkata', 'en-US'), at('Asia/Calcutta'), at('Australia/Hobart'), at('America/Argentina/Salta'), at('Pacific/Honolulu')]).toEqual(['DE', 'US', 'IN', 'IN', 'AU', 'AR', 'US']);
  });
  it('is not guessed for a zone that is not on the list, whatever the language is', () => expect([at('Asia/Kabul', 'en-GB'), at('Europe/Simferopol', 'ru-RU'), at('Asia/Famagusta', 'tr-TR')]).toEqual([undefined, undefined, undefined]));
  it('comes from the language when the browser hides its zone, and not from the one that half the world is set to', () => {
    expect([at('UTC', 'en-GB'), at('', 'zh-Hant-TW'), at(undefined, 'de', 'de-AT'), at('Etc/GMT+5', 'en-US', 'en'), at('UTC', 'en-US'), at('UTC'), at()]).toEqual(['GB', 'TW', 'AT', undefined, undefined, undefined, undefined]);
  });
  it('knows a zone in every country that has a number', () => {
    const zones = Intl.supportedValuesOf('timeZone');
    const known = new Set(zones.map((z) => at(z)));
    expect(EMERGENCY_COUNTRIES.filter((c) => !known.has(c))).toEqual([]);
  });
});
