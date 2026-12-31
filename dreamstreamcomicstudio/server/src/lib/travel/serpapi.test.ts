// @vitest-environment node
// Shape: serpapi.com/google-hotels-api (properties, rate_per_night, reviews_breakdown). Names and figures are made up.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetProviderUsage } from '../providerUsage.js';
import { __resetSerpapi, googleHotels, parseGoogleHotels } from './serpapi.js';

const body = {
  search_metadata: { status: 'Success', google_hotels_url: 'https://www.google.com/_/travel/search?q=hotels' },
  properties: [
    {
      type: 'hotel', name: 'Sample Patio Hotel', link: 'https://patio.example/', gps_coordinates: { latitude: -13.51, longitude: -71.97 }, hotel_class: '3-star hotel',
      rate_per_night: { lowest: '$100', extracted_lowest: 100, before_taxes_fees: '$84', extracted_before_taxes_fees: 84 }, prices: [{ source: 'Booking.com' }],
      overall_rating: 4.4, reviews: 812, amenities: ['Free breakfast', 'Family rooms'],
      reviews_breakdown: [{ name: 'Sleep', description: 'Sleep', total_mentioned: 60, positive: 20, negative: 34, neutral: 6 }]
    },
    { type: 'hotel', name: 'No price here', gps_coordinates: { latitude: -13.5, longitude: -71.9 } }
  ]
};
const ask = { query: 'hotels in Cusco', checkin: '2027-05-10', checkout: '2027-05-14', adults: 2, currency: 'USD' };

describe('Google Hotels through SerpApi', () => {
  let asked: URL[];
  let answer: unknown;
  beforeEach(() => {
    __resetSerpapi();
    __resetProviderUsage();
    asked = [];
    answer = body;
    vi.stubGlobal('fetch', async (u: string) => {
      asked.push(new URL(u));
      return new Response(JSON.stringify(answer));
    });
  });
  afterEach(() => {
    delete process.env.SERPAPI_API_KEY;
    vi.unstubAllGlobals();
  });

  it('reads the price, the score out of 5 and what guests talk about', () => {
    const { hotels, page } = parseGoogleHotels(body, 'USD');
    expect(page).toBe('https://www.google.com/_/travel/search?q=hotels');
    expect(hotels[0]).toMatchObject({
      name: 'Sample Patio Hotel', rating: 4.4, reviews: 812, website: 'https://patio.example/', nightly: { amount: 100, currency: 'USD', withTaxes: true, seller: 'Booking.com' },
      themes: [{ name: 'Sleep', mentions: 60, positive: 20, negative: 34 }]
    });
    expect(hotels[1].nightly).toBeUndefined();
  });
  it('is not asked without a key', async () => {
    expect(await googleHotels(ask)).toBeNull();
    expect(asked).toEqual([]);
  });
  it('one search, kept; an empty answer is an answer and a fault is not', async () => {
    process.env.SERPAPI_API_KEY = 'serp-key';
    await googleHotels(ask);
    await googleHotels(ask);
    expect(asked).toHaveLength(1);
    expect(asked[0].searchParams.get('engine')).toBe('google_hotels');
    expect(asked[0].searchParams.has('children')).toBe(false);
    // The service takes ages from 1 on: a baby under one counts as 1.
    await googleHotels({ ...ask, childAges: [0, 9] });
    expect([asked[1].searchParams.get('children'), asked[1].searchParams.get('children_ages')]).toEqual(['2', '1,9']);
    answer = { error: "Google hasn't returned any results for this query." };
    expect((await googleHotels({ ...ask, query: 'hotels in Nowhere' }))?.hotels).toEqual([]);
    answer = { error: 'Your account has run out of searches.' };
    const err = await googleHotels({ ...ask, query: 'hotels in Elsewhere' }).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).not.toContain('serp-key');
  });
});
