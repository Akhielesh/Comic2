import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FlightOffer, FlightResultsArtifact, PlacesResultsArtifact } from '../../../apiTypes';
import { savedCard } from '../../../shared/products/keep';
import { DensityProvider, LiveDataContext, type LiveDataApi } from './kit';
import { FlightResults } from './FlightResults';
import { PlacesResults } from './PlacesResults';

const chatApi = vi.hoisted(() => ({ refreshArtifact: vi.fn() }));
vi.mock('../../../services/chatApi', () => chatApi);
vi.mock('./InlineMap', () => ({ InlineMap: () => <div data-testid="map" /> }));
beforeEach(() => localStorage.clear());

const offer = (over: Partial<FlightOffer>): FlightOffer => ({ airline: 'Air Sample', price: 400, currency: 'USD', durationMinutes: 600, stops: 1, departCode: 'AAA', arriveCode: 'BBB', covers: 'round trip per person, one share of the price for 2 adults', provider: 'Fare Service', checkedAt: new Date().toISOString(), ...over });
const flights = (over: Partial<FlightResultsArtifact> = {}): FlightResultsArtifact => ({
  origin: 'AAA', destination: 'BBB', departureDate: '2027-05-10', returnDate: '2027-05-20', adults: 2, live: true, searchUrl: 'https://www.google.com/travel/flights',
  offers: [
    offer({ layovers: ['2 h in CCC'], departTime: '2027-05-10T22:55:00', arriveTime: '2027-05-12T12:55:00', returnLeg: { departCode: 'BBB', arriveCode: 'AAA', departTime: '2027-05-20T09:00:00', arriveTime: '2027-05-20T21:00:00', durationMinutes: 720, stops: 0 }, bags: { cabin: 1, checked: 0 } }),
    offer({ airline: 'Quick Air', price: 520, durationMinutes: 480, stops: 0, returnLeg: { departCode: 'BBB', arriveCode: 'AAA', durationMinutes: 500 }, url: 'https://fares.example.org/1' })
  ],
  ...over
});
const rowsOf = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>('[data-flight-offer]')];

describe('flight search', () => {
  it('shows both ways with the times on the airports’ clocks, the bags, what the price covers and where to open the fare', () => {
    const { container } = render(<DensityProvider value="detailed"><FlightResults data={flights()} /></DensityProvider>);
    const [first, second] = rowsOf(container);
    expect(first).toHaveTextContent('10:55 PM to 12:55 PM');
    expect(first).toHaveTextContent('10 h, lands 2 days later');
    expect(first).toHaveTextContent('1 stop: 2 h in CCC');
    expect(first).toHaveTextContent('9 AM to 9 PM');
    expect(first).toHaveTextContent('Each person: 1 cabin bag, no checked bag');
    expect(first).toHaveTextContent('$400round trip per person');
    // Nobody stated the bags of this one, or when it flies: nothing is filled in.
    expect(second).not.toHaveTextContent(/bag| AM| PM/);
    expect(within(second).getByRole('link', { name: 'See the Quick Air fare on Fare Service' })).toHaveAttribute('href', 'https://fares.example.org/1');
    expect(container).toHaveTextContent('Prices are round trip per person, one share of the price for 2 adults. Where no bags are shown, they are not stated.');
    expect(container).toHaveTextContent('Live fares from Fare Service');
  });

  it('says what the choice is, and puts the list in the order that is asked for', () => {
    const { container } = render(<DensityProvider value="detailed"><FlightResults data={flights({ offers: [...flights().offers, offer({ airline: 'Third Air', price: 900, durationMinutes: 700, returnLeg: { departCode: 'BBB', arriveCode: 'AAA', durationMinutes: 700 } })] })} /></DensityProvider>);
    expect(container).toHaveTextContent('Air Sample is the cheapest at $400. Quick Air saves 5 h 40 min for $120 more.');
    expect(rowsOf(container)[0]).toHaveTextContent('Air Sample');
    fireEvent.click(screen.getByRole('radio', { name: 'Time' }));
    expect(rowsOf(container).map((r) => r.querySelector('span')!.textContent)).toEqual(['Quick Air', 'Air Sample', 'Third Air']);
  });

  it('compares no amounts in two currencies, and says when fares are not live', () => {
    const { container } = render(<DensityProvider value="detailed"><FlightResults data={flights({ live: false, offers: [offer({}), offer({ airline: 'Other Air', currency: 'EUR', price: 380 })] })} /></DensityProvider>);
    expect(container).not.toHaveTextContent(/cheapest/i);
    expect(container).toHaveTextContent('Fares seen lately on Fare Service');
  });

  it('gives the way to look when there are no fares', () => {
    const { container } = render(<FlightResults data={flights({ offers: [] })} />);
    expect(container).toHaveTextContent('No fares were found for these days. Look on Google Flights for the same route and dates.');
    expect(render(<FlightResults data={flights({ offers: [], searchUrl: undefined })} />).container).toBeEmptyDOMElement();
  });
});

const places = (results: PlacesResultsArtifact['results']): PlacesResultsArtifact => ({ query: 'restaurants', near: 'Old Town', results });
const rows = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>('[data-place]')];
const detailed = (data: PlacesResultsArtifact) => render(<DensityProvider value="detailed"><PlacesResults data={data} /></DensityProvider>).container;

describe('places nearby', () => {
  it('says how each kitchen fits the diet and why, in words, and credits the map', () => {
    const c = detailed(places([
      { name: 'Green Table', lat: 1, lng: 1, distanceKm: 0.2, cuisine: 'vegetarian', openingHours: 'Mo-Fr 11:00-22:00; Sa 12:00-20:00; Su off', diet: 'all', matchWhy: 'OpenStreetMap: diet:vegetarian=only', source: 'OpenStreetMap', sourceUrl: 'https://www.openstreetmap.org/node/2' },
      { name: 'Bridge Tavern', lat: 1, lng: 1.1, diet: 'ask', matchWhy: 'The map does not say what this kitchen can cook: ask.', source: 'OpenStreetMap' }
    ]));
    const [green, tavern] = rows(c);
    expect(green).toHaveTextContent('Vegetarian, 200 m away');
    expect(green).toHaveTextContent('The whole kitchen fits the diet. OpenStreetMap lists it as vegetarian only');
    expect(green).toHaveTextContent('Mon to Fri 11 AM to 10 PM, Sat 12 PM to 8 PM. Closed Sun');
    expect(c.textContent).not.toMatch(/diet:|Mo-Fr/);
    expect(within(green).getByRole('link', { name: 'OpenStreetMap lists it as vegetarian only' })).toHaveAttribute('href', 'https://www.openstreetmap.org/node/2');
    expect(tavern).toHaveTextContent('Ask before you go');
    expect(within(c).getByRole('link', { name: '© OpenStreetMap contributors' })).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright');
  });

  it('puts the figures side by side with the scale and the number of reviews, and says what is not known', () => {
    const point = (text: string) => ({ text, source: 'Guest reviews', url: 'https://reviews.example.org/' });
    const c = detailed(places([
      { name: 'Patio', lat: 1, lng: 1, distanceKm: 1.24, rating: 4.3, ratingScale: 5, reviewCount: 812, price: 2, source: 'Foursquare', pros: [point('Friendly staff')], cons: [point('Weak shower')] },
      { name: 'Quay', lat: 1, lng: 1.1, distanceKm: 0.4, source: 'Foursquare' }
    ]));
    const [patio, quay] = rows(c);
    expect(patio).toHaveTextContent('Rating4.3 of 5812 reviewsPrice level2 of 4Distance1.2 km');
    expect(patio).toHaveTextContent('Guests likedFriendly staffGuests complained aboutWeak shower');
    expect(quay).toHaveTextContent('RatingNot knownPrice levelNot knownDistance400 m');
    expect(within(c).getByRole('link', { name: 'Powered by Foursquare' })).toBeInTheDocument();
  });

  it('draws no picture frame without a picture, and closes it when the picture does not load', () => {
    const c = detailed(places([{ name: 'Patio', lat: 1, lng: 1, image: 'https://pics.example.org/a.jpg', website: 'https://patio.example.org/' }, { name: 'Quay', lat: 1, lng: 1.1 }]));
    expect(rows(c)[1].querySelector('figure')).toBeNull();
    expect(rows(c)[0]).toHaveTextContent('Photo: patio.example.org');
    const img = rows(c)[0].querySelector('img');
    if (img) fireEvent.error(img);
    if (img) expect(rows(c)[0].querySelector('figure')).toBeNull();
  });

  describe('in a saved chat', () => {
    const saved = (near = 'Old Town') => savedCard({ type: 'places_results', data: { ...places([
      { name: 'Patio', lat: 1, lng: 1, rating: 4.3, address: '12 Example Street', openingHours: 'Mo-Su 10:00-22:00', image: 'https://pics.example.org/a.jpg', source: 'Foursquare', sourceUrl: 'https://foursquare.com/v/abc', diet: 'ask', matchWhy: 'Foursquare does not say what this kitchen can cook: ask.' },
      { name: 'Quay', lat: 1, lng: 1.1, source: 'Foursquare' }
    ]), near } }).data;
    const shown = (data: PlacesResultsArtifact, live: Partial<LiveDataApi> = {}, density: 'compact' | 'detailed' = 'detailed') =>
      render(<LiveDataContext.Provider value={{ canRefresh: true, refreshing: false, refresh: async () => undefined, ...live }}><DensityProvider value={density}><PlacesResults data={data} /></DensityProvider></LiveDataContext.Provider>).container;

    it('shows the names and the links, and looks the rest up only when it is pressed', () => {
      const refresh = vi.fn(async () => undefined);
      const c = shown(saved(), { refresh });
      expect(rows(c)).toHaveLength(2);
      expect(c).toHaveTextContent('Only the names and links are saved. What Foursquare says about each place, like its address and hours, is looked up again when you ask.');
      expect(c.textContent).not.toMatch(/4\.3|12 Example|Not known|undefined|NaN/);
      expect(rows(c)[0]).toHaveTextContent('Ask before you go');
      expect(within(c).getByRole('link', { name: 'Patio on Foursquare' })).toHaveAttribute('href', 'https://foursquare.com/v/abc');
      expect(within(c).getByRole('link', { name: 'Directions to Quay' })).toHaveAttribute('href', expect.stringContaining('destination=Quay%2C%20Old%20Town'));
      expect(refresh).not.toHaveBeenCalled();
      fireEvent.click(within(c).getByRole('button', { name: 'Look them up again' }));
      expect(refresh).toHaveBeenCalledTimes(1);
    });

    it('says that a search around the person looks where they are now', () => {
      const c = shown(saved('your location'));
      expect(c).toHaveTextContent('This looks around where you are now.');
      expect(within(c).queryByRole('link', { name: 'Directions to Quay' })).toBeNull();
    });

    it('stands in the small size, and where nothing can be looked up it leads to the page', () => {
      expect(shown(saved(), {}, 'compact')).toHaveTextContent('Patio');
      const still = shown(saved(), { canRefresh: false });
      expect(within(still).queryByRole('button')).toBeNull();
      expect(still).toHaveTextContent('is on its page');
    });
  });

  it('opens the shortlist with the page of a place whose address is not kept, and looks the address up on a press', async () => {
    const lent = { name: 'Patio', lat: 38.7123, lng: -9.1398, address: '12 Rua Example', source: 'Foursquare', sourceUrl: 'https://foursquare.com/v/abc123' };
    const c = detailed(places([lent, { name: 'Horta', lat: 38.71, lng: -9.13, address: '1 Open Street', source: 'OpenStreetMap' }]));
    for (const name of ['Patio', 'Horta']) fireEvent.click(within(c).getByRole('button', { name: `Put ${name} on your shortlist` }));
    fireEvent.click(within(c).getByRole('button', { name: 'Open your shortlist, 2 saved' }));
    const list = within(screen.getByRole('dialog'));
    expect(list.getByText('1 Open Street')).toBeInTheDocument();
    expect(list.getByRole('link', { name: 'Directions: Horta' })).toHaveAttribute('href', expect.stringContaining('destination=38.71,-9.13'));
    expect(list.queryByText('12 Rua Example')).toBeNull();
    expect(list.getByRole('link', { name: 'Patio on Foursquare' })).toHaveAttribute('href', 'https://foursquare.com/v/abc123');
    expect(list.getByRole('link', { name: 'Directions: Patio' }).getAttribute('href')).toMatch(/destination=Patio%2C%20/);
    expect(list.queryByRole('button', { name: 'Look up the address of Horta' })).toBeNull();
    chatApi.refreshArtifact.mockResolvedValue({ artifacts: [{ type: 'places_results', data: places([lent]) }] });
    fireEvent.click(list.getByRole('button', { name: 'Look up the address of Patio' }));
    expect(await list.findByText('12 Rua Example')).toBeInTheDocument();
    expect(localStorage.getItem('ds.shortlist.v1')).not.toContain('12 Rua');
  });

  it('keeps a place on the shortlist', () => {
    const c = detailed(places([{ name: 'Patio', lat: 1, lng: 1 }]));
    fireEvent.click(within(c).getByRole('button', { name: 'Put Patio on your shortlist' }));
    expect(within(c).getByRole('button', { name: 'Take Patio off your shortlist' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(c).getByRole('button', { name: 'Open your shortlist, 1 saved' })).toBeInTheDocument();
  });
});
