// @vitest-environment node
// Shapes: docs.liteapi.travel, version 3.0: POST /hotels/rates (with includeHotelData), GET /data/hotel, /data/reviews,
// /data/hotels and /prices/city. Names and figures are made up; the fields and their nesting are the documented ones.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetProviderUsage } from '../providerUsage.js';
import { __resetLiteapi, cityPriceIndex, hotelDetail, hotelRates, hotelsNear, liteapiIndexReady, liteapiReady, parseHotel, parsePriceIndex, parseRates } from './liteapi.js';

const rates = {
  data: [
    {
      hotelId: 'lp1',
      roomTypes: [
        { rates: [{ name: 'Superior room', boardName: 'Room Only', retailRate: { total: [{ amount: 300, currency: 'USD' }], suggestedSellingPrice: [{ amount: 440, currency: 'USD', source: 'booking.com' }] } }] },
        { rates: [{ name: 'Double room', boardName: 'Breakfast Included', retailRate: { total: [{ amount: 280, currency: 'USD' }], suggestedSellingPrice: [{ amount: 400, currency: 'USD', source: 'booking.com' }] } }] }
      ]
    },
    { hotelId: 'lp2', roomTypes: [{ rates: [{ name: 'Room', retailRate: { total: [{ amount: 90, currency: 'USD' }] } }] }] },
    { hotelId: 'lp3', roomTypes: [] }
  ],
  hotels: [
    { id: 'lp1', name: 'Sample Patio Hotel', main_photo: 'https://img.example/1.jpg', address: 'Calle Uno 1', rating: 8.6, reviewCount: 812, stars: 3, latitude: -13.51, longitude: -71.97 },
    { id: 'lp2', name: 'Sample Inn', main_photo: 'http://img.example/2.jpg', rating: 7.9 }
  ]
};
const detail = {
  data: {
    id: 'lp1', name: 'Sample Patio Hotel', hotelType: 'Hotels', starRating: 3, rating: 8.6, reviewCount: 812, address: 'Calle Uno 1', website: 'https://patio.example',
    location: { latitude: -13.51, longitude: -71.97 }, hotelFacilities: ['Family rooms', 'Oxygen in the room'],
    sentiment_analysis: { pros: ['Friendly staff', 'Quiet courtyard'], cons: ['Weak shower pressure'], categories: [] }
  }
};
const reviews = {
  data: [
    { averageScore: 9, name: 'A', date: '2026-08-02 10:00:00', headline: 'Lovely', pros: 'The courtyard is quiet and the tea is free.', cons: 'Nothing', source: 'Nuitee' },
    { averageScore: 6, date: '2026-07-11 10:00:00', pros: '', cons: 'Hot water ran out every morning before eight.', source: 'Tripadvisor' }
  ]
};

describe('prices', () => {
  it('shows only the suggested selling price, the cheapest room, a night at a time', () => {
    const [a, b, ...more] = parseRates(rates, { nights: 4 }, '2026-12-01T10:00:00.000Z')!;
    expect(a.price).toEqual({ total: 400, nightly: 100, nights: 4, currency: 'USD', seller: 'booking.com', room: 'Double room', board: 'Breakfast Included', checkedAt: '2026-12-01T10:00:00.000Z' });
    // The lower net rate must not be shown to the public, so this one has no price.
    expect(b.name).toBe('Sample Inn');
    expect(b.price).toBeUndefined();
    expect(b.photo).toBeUndefined();
    expect(more).toEqual([]);
  });
  it('counts the fees a hotel asks for on the spot, and keeps them apart from the taxes in the price', () => {
    const one = (taxesAndFees: unknown, extra: object = {}) => ({
      hotels: [{ id: 'h', name: 'Sample Resort' }],
      data: [{ hotelId: 'h', roomTypes: [{ rates: [{ name: 'Room', retailRate: { taxesAndFees, suggestedSellingPrice: [{ amount: 400, currency: 'USD', source: 'booking.com' }] } }] }, ...(extra as { more?: object[] }).more ?? []] }]
    });
    const price = (fees: unknown, extra?: object) => parseRates(one(fees, extra), { nights: 4 }, 'x')![0].price!;
    expect(price(null)).toMatchObject({ total: 400, nightly: 100 });
    expect(price(null).fees).toBeUndefined();
    expect(price([{ included: true, description: 'VAT', amount: 40, currency: 'USD' }]).fees).toBeUndefined();
    // Two fees of 60 for the stay: 130 a night is what they really pay.
    expect(price([{ included: false, description: 'Resort fee', amount: 60, currency: 'USD' }, { included: false, description: 'City tax', amount: 60, currency: 'USD' }])).toMatchObject({ total: 400, nightly: 130, fees: { amount: 120, currency: 'USD', names: 'resort fee and city tax' } });
    // Another money is said, not added.
    expect(price([{ included: false, description: 'City tax', amount: 16, currency: 'EUR' }])).toMatchObject({ nightly: 100, fees: { amount: 16, currency: 'EUR' } });
    // The room that is cheaper with its fee is the cheaper room.
    const more = [{ rates: [{ name: 'No fee', retailRate: { suggestedSellingPrice: [{ amount: 440, currency: 'USD' }] } }] }];
    expect(price([{ included: false, description: 'Resort fee', amount: 60, currency: 'USD' }], { more })).toMatchObject({ room: 'No fee', nightly: 110 });
  });
  describe('taxes and fees, in each form the service sends them', () => {
    const price = (taxesAndFees: unknown) =>
      parseRates({ hotels: [{ id: 'h', name: 'Sample Resort' }], data: [{ hotelId: 'h', roomTypes: [{ rates: [{ name: 'Room', retailRate: { total: [{ amount: 380, currency: 'USD' }], taxesAndFees, suggestedSellingPrice: [{ amount: 400, currency: 'USD' }] } }] }] }] }, { nights: 4 }, 'x')![0].price!;
    const fee = (over: object) => ({ included: false, description: 'City tax', amount: 40, currency: 'USD', ...over });

    it('one marked as included is in the price and is never added again', () => {
      const p = price([fee({ included: true, description: 'VAT' }), fee({ included: true })]);
      expect(p).toMatchObject({ nightly: 100, taxesListed: true });
      expect([p.fees, p.otherFees, p.unclear]).toEqual([undefined, undefined, undefined]);
    });
    it('one marked as not included is paid at the hotel, and an included one beside it stays out of the sum', () => {
      expect(price([fee({ included: true, description: 'VAT' }), fee({})])).toMatchObject({ nightly: 110, taxesListed: true, fees: { amount: 40, currency: 'USD', names: 'city tax' } });
    });
    it('fees in two currencies are all told, and the one in the money of the room is in the sum whichever comes first', () => {
      const [euro, dollar] = [fee({ currency: 'EUR', amount: 12 }), fee({ description: 'Resort fee' })];
      for (const list of [[euro, dollar], [dollar, euro]]) {
        expect(price(list)).toMatchObject({ nightly: 110, fees: { amount: 40, currency: 'USD', names: 'resort fee' }, otherFees: [{ amount: 12, currency: 'EUR', names: 'city tax' }] });
      }
    });
    it('one that does not say whether it is in the price is counted, so the sum is never too low, and is named', () => {
      for (const included of [undefined, null, 'maybe']) {
        const p = price([fee({ included })]);
        expect(p).toMatchObject({ nightly: 110, unclear: [{ amount: 40, currency: 'USD', names: 'city tax' }] });
        expect(p.fees).toBeUndefined();
      }
      // In another money it cannot be counted, and is named all the same.
      expect(price([fee({ included: undefined, currency: 'EUR' })])).toMatchObject({ nightly: 100, unclear: [{ amount: 40, currency: 'EUR', names: 'city tax' }] });
      // No money named: it is taken for the money of the room, and not taken for certain.
      expect(price([fee({ currency: undefined })])).toMatchObject({ nightly: 110, unclear: [{ amount: 40, currency: 'USD', names: 'city tax' }] });
    });
    it('nothing said about taxes is not "taxes included"', () => {
      for (const none of [undefined, null, []]) expect(price(none).taxesListed).toBeUndefined();
    });
  });
  it('calls one hotel by one', () => {
    const kind = (hotelType: string) => parseHotel({ data: { ...detail.data, hotelType } })!.kind;
    expect(['Hotels', 'Guest houses', 'Bed and breakfast', 'Motel'].map(kind)).toEqual(['Hotel', 'Guest house', 'Bed and breakfast', 'Motel']);
  });
  it('sample data is never an answer', () => {
    expect(parseRates({ ...rates, sandbox: true }, { nights: 4 }, 'x')).toBeNull();
    expect(parseHotel({ ...detail, sandbox: true })).toBeNull();
  });
  it('a month needs most of its days', () => {
    const day = (m: string, d: number, p: number) => ({ day: `2027-${m}-${String(d).padStart(2, '0')}`, avgPriceUsd: p });
    const prices = [...Array.from({ length: 28 }, (_, i) => day('05', i + 1, 80 + i)), day('06', 1, 200)];
    expect(parsePriceIndex({ prices })).toEqual([{ month: '2027-05', low: 80, high: 107, days: 28 }]);
  });
});

describe('asking', () => {
  let asked: { url: URL; init?: RequestInit }[];
  const ask = { lat: -13.51681, lng: -71.97877, radiusM: 5_000, checkin: '2027-05-10', checkout: '2027-05-14', nights: 4, adults: 2, currency: 'USD', nationality: 'US' };
  beforeEach(() => {
    __resetLiteapi();
    __resetProviderUsage();
    asked = [];
    vi.stubGlobal('fetch', async (u: string, init?: RequestInit) => {
      const url = new URL(u);
      asked.push({ url, init });
      const body = url.pathname.endsWith('/rates') ? rates : url.pathname.endsWith('/reviews') ? reviews : url.pathname.endsWith('/hotels') ? { data: rates.hotels } : detail;
      return new Response(JSON.stringify(body));
    });
  });
  afterEach(() => {
    delete process.env.LITEAPI_API_KEY;
    delete process.env.LITEAPI_PRICE_INDEX;
    vi.unstubAllGlobals();
  });

  it('without a key, or with a sandbox key, nobody is asked', async () => {
    expect(await hotelRates(ask)).toBeNull();
    process.env.LITEAPI_API_KEY = 'sand_abc';
    expect(liteapiReady()).toBe(false);
    expect(await hotelDetail('lp1')).toBeNull();
    expect(asked).toEqual([]);
  });
  it('sends the dates and a rounded place, and the key only as a header', async () => {
    process.env.LITEAPI_API_KEY = 'prod_abc';
    expect(await hotelRates(ask)).toHaveLength(2);
    await hotelRates(ask);
    expect(asked).toHaveLength(1);
    const sent = JSON.parse(String(asked[0].init!.body));
    expect(sent).toMatchObject({ checkin: '2027-05-10', checkout: '2027-05-14', latitude: -13.517, longitude: -71.979, occupancies: [{ adults: 2 }], guestNationality: 'US' });
    expect(sent.occupancies).toEqual([{ adults: 2, children: [] }]);
    await hotelRates({ ...ask, childAges: [4, 9] });
    expect(JSON.parse(String(asked[1].init!.body)).occupancies).toEqual([{ adults: 2, children: [4, 9] }]);
    expect(asked[0].url.href).not.toContain('prod_abc');
    expect(String(asked[0].init!.body)).not.toContain('prod_abc');
    expect((asked[0].init!.headers as Record<string, string>)['X-API-Key']).toBe('prod_abc');
  });
  it('reads what guests like, what they complain about and who said it', async () => {
    process.env.LITEAPI_API_KEY = 'prod_abc';
    const h = (await hotelDetail('lp1'))!;
    expect(h).toMatchObject({ name: 'Sample Patio Hotel', rating: 8.6, reviews: 812, pros: ['Friendly staff', 'Quiet courtyard'], cons: ['Weak shower pressure'], closed: false });
    // "Nothing" in the complaints box is not a complaint.
    expect(h.quotes).toEqual([
      { side: 'liked', text: 'The courtyard is quiet and the tea is free.', source: 'Nuitee', date: '2026-08-02' },
      { side: 'complaint', text: 'Hot water ran out every morning before eight.', source: 'Tripadvisor', date: '2026-07-11' }
    ]);
    expect((await hotelsNear(ask, 3_000, 10))?.map((x) => x.name)).toEqual(['Sample Patio Hotel', 'Sample Inn']);
  });
  it('the paid price index stays off until it is turned on', async () => {
    process.env.LITEAPI_API_KEY = 'prod_abc';
    expect(liteapiIndexReady()).toBe(false);
    expect(await cityPriceIndex('PE', 'Cusco', '2027-05-01', '2027-06-30')).toEqual([]);
    expect(asked).toEqual([]);
  });
});
