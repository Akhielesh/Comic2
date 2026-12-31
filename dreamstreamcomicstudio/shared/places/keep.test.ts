import { describe, expect, it } from 'vitest';
import type { PlaceResult, PlacesResultsArtifact } from '../../apiTypes';
import { savedCard, savedTurns } from '../products/keep';
import { placesAway } from './keep';

const lent = (over: Partial<PlaceResult> = {}): PlaceResult => ({
  name: 'Patio', category: 'Tapas Restaurant', lat: 38.7123, lng: -9.1398, distanceKm: 0.4, address: '12 Rua Example', openingHours: 'Open until 23:00',
  website: 'https://patio.example.org/', phone: '+351 210 000 000', image: 'https://pics.example.org/a.jpg', rating: 4.3, ratingScale: 5, reviewCount: 812, price: 2,
  mapUrl: 'https://www.google.com/maps/dir/?api=1&destination=38.7123,-9.1398', source: 'Foursquare', sourceUrl: 'https://foursquare.com/v/abc123', ...over
});
const list = (...results: PlaceResult[]): PlacesResultsArtifact => ({ query: 'restaurants', near: 'Lisbon', anchor: { lat: 38.7123, lng: -9.1398 }, results });
const card = (data: unknown) => ({ type: 'places_results', data, origin: { tool: 'find_places', args: { query: 'restaurants', near: 'Lisbon' } } });
const THEIRS = /38\.7|9\.139|12 Rua|23:00|patio\.example|210 000|pics\.example|4\.3|812|Tapas|distanceKm/;

describe('a saved list of places', () => {
  it('keeps the name and the page of a place that was only lent, and the search that found it', () => {
    const saved = savedCard(card(list(lent())));
    expect(JSON.stringify(saved)).not.toMatch(THEIRS);
    expect(saved.data).toEqual({ query: 'restaurants', near: 'Lisbon', lent: 'away', results: [{ name: 'Patio', source: 'Foursquare', sourceUrl: 'https://foursquare.com/v/abc123' }] });
    expect(saved.origin.args).toEqual({ query: 'restaurants', near: 'Lisbon' });
    expect(placesAway(saved)).toBe(true);
    // Saved and read many times over: it is the same card.
    expect(savedCard(saved)).toBe(saved);
    expect(savedCard(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  });

  it('keeps our words about the diet, and not the kind the service files the place under', () => {
    const said = (matchWhy: string, diet: PlaceResult['diet']) => (savedCard(card(list(lent({ matchWhy, diet })))).data as PlacesResultsArtifact).results[0];
    expect(said('Foursquare lists it as Vegan and Vegetarian Restaurant. Confirm with the kitchen before you order.', 'marked')).toMatchObject({ diet: 'marked', matchWhy: 'Confirm with the kitchen before you order.' });
    expect(said('Foursquare lists it as Halal Restaurant.', 'marked')).not.toHaveProperty('matchWhy');
    expect(said('Foursquare does not say what this kitchen can cook: ask.', 'ask').matchWhy).toBe('Foursquare does not say what this kitchen can cook: ask.');
  });

  it('leaves the open map, hotels and damaged lists as they are', () => {
    for (const data of [list(lent({ source: 'OpenStreetMap' })), list(lent({ source: 'LiteAPI' })), list(lent({ source: undefined })), { results: 'none' }, null, { results: [null, 3] }]) {
      const c = card(data);
      expect(savedCard(c)).toBe(c);
    }
  });

  it('reaches the list inside a card that keeps an eye on it', () => {
    const watching = { type: 'live_monitor', data: { tool: 'find_places', args: {}, intervalSec: 300, artifact: card(list(lent())) } };
    expect(JSON.stringify(savedCard(watching))).not.toMatch(THEIRS);
    const other = { type: 'live_monitor', data: { tool: 'get_weather', args: {}, intervalSec: 300, artifact: { type: 'weather', data: {} } } };
    expect(savedCard(other)).toBe(other);
  });

  it('reaches the lists inside a stack of cards', () => {
    const weather = { type: 'weather', data: {} };
    const stack = { type: 'widget_stack', data: { label: 'Tonight', items: [weather, card(list(lent()))] } };
    const saved = savedCard(stack);
    expect(JSON.stringify(saved)).not.toMatch(THEIRS);
    expect(saved.data.items[0]).toBe(weather);
    // The search stays with the card, so the stack can look it up again.
    expect(saved.data.items[1]).toMatchObject({ data: { lent: 'away' }, origin: { tool: 'find_places' } });
    expect(savedCard(saved)).toBe(saved);
    const plain = { type: 'widget_stack', data: { items: [weather, null] } };
    expect(savedCard(plain)).toBe(plain);
  });

  it('hands a damaged card back, and still reads the ones beside it', () => {
    const damaged = { type: 'product_finder', data: { products: [{ ids: ['1'], offers: [{ price: 3 }] }] } };
    const [saved] = savedTurns([{ role: 'assistant', content: 'x', artifacts: [damaged, card(list(lent()))] }]);
    expect(saved.artifacts[0]).toBe(damaged);
    expect(JSON.stringify(saved.artifacts[1])).not.toMatch(THEIRS);
  });
});

describe('the sources of a saved answer', () => {
  it('keep the name and address of a map service, and not what it said of the journey', () => {
    const maps = { url: 'https://www.google.com/maps/dir/?api=1', title: 'Google Maps: A to B', snippet: '3 h from door to door', credit: 'Google Maps' };
    const guide = { url: 'https://guide.example.org/', title: 'A guide', snippet: 'Trains run', credit: 'Wikivoyage, CC BY-SA 4.0' };
    const [saved] = savedTurns([{ role: 'assistant', content: 'x', citations: [maps, guide], variants: [{ content: 'y', citations: [maps] }] }]);
    const { snippet: _said, ...bare } = maps;
    expect(saved.citations).toEqual([bare, guide]);
    expect(saved.variants[0].citations).toEqual([bare]);
    expect(savedTurns([saved])[0]).toBe(saved);
  });
});

describe('the steps and findings of a saved answer', () => {
  const step = { tool: 'find_places', query: 'restaurants', ok: true, summary: 'Found 2 restaurants near Lisbon:\n[1] Patio · 0.4 km · 4.3 of 5 from 812 reviews' };
  const maps = { tool: 'maps_lookup', query: 'tapas', ok: true, summary: 'Google Maps results for "tapas" (1). Cite the sources:\n1. Patio\n   12 Rua Example' };
  const other = { tool: 'web_search', ok: true, summary: 'Two pages\nand more' };
  const found = [{ tool: 'find_places', text: '[1] Patio · 4.3 of 5' }, { tool: 'web_search', text: 'A page' }];

  it('say what was looked for, without the places it brought', () => {
    const answer = { id: '2', role: 'assistant', content: 'Patio is rated 4.3 there.', toolEvents: [step, maps, other], activity: [{ ...step, status: 'done' }], gathered: found };
    const trace = { type: 'swarm_trace', data: { goal: 'g', agents: [{ id: 'places', toolEvents: [step] }] } };
    const turns = [{ id: '1', role: 'user', content: 'Tapas?' }, { ...answer, artifacts: [trace], variants: [{ content: 'Before', toolEvents: [step], gathered: found }] }];
    const [question, saved] = savedTurns(turns) as typeof turns;
    expect(question).toBe(turns[0]);
    const { content, ...rest } = saved as typeof answer;
    expect(JSON.stringify(rest)).not.toMatch(THEIRS);
    expect(rest.toolEvents.map((e) => e.summary)).toEqual(['Found 2 restaurants near Lisbon', 'Google Maps results for "tapas" (1). Cite the sources', other.summary]);
    expect(rest.gathered).toEqual([found[1]]);
    // The words of the answer are what the next question is about: they stay.
    expect(content).toBe(answer.content);
    expect(savedTurns([question, saved])[1]).toBe(saved);
  });
});
