import { describe, expect, it } from 'vitest';
import {
  categoryOf,
  iconFor,
  iconForFile,
  iconForMode,
  iconForPlace,
  iconForProduct,
  iconForWeather,
  iconForWords,
  searchIcons
} from './meaning';
import { ICON_NAMES } from './registry';

const each = (table: Record<string, string>, look: (text: string) => string | null | undefined) => {
  const got = Object.fromEntries(Object.keys(table).map((key) => [key, look(key)]));
  expect(got).toEqual(table);
};

describe('iconFor', () => {
  it('knows every icon by its own name', () => {
    expect(ICON_NAMES.filter((name) => iconFor(name) !== name)).toEqual([]);
  });

  it('reads plain words, plurals, accents and the shapes tools send', () => {
    each(
      {
        train: 'train',
        'Train station': 'train',
        fast_food: 'burger',
        'sushi restaurant': 'sushi',
        'Italian restaurant': 'pizza',
        'chocolate cake': 'cake',
        Café: 'coffee',
        Movies: 'film',
        movie: 'film',
        'Museum of Modern Art': 'museum',
        'hotels in Kyoto': 'hotel',
        'Flight to Paris': 'plane',
        'table for two': 'servings',
        stockQuote: 'candlestick',
        news_results: 'newspaper',
        News: 'newspaper',
        new: 'plus',
        'Niagara Falls': 'waterfall',
        'https://example.com': 'link'
      },
      (text) => iconFor(text)
    );
  });

  it('tells files, weather codes and words apart', () => {
    expect(iconFor('report.pdf')).toBe('file-pdf');
    expect(iconFor('Budget 2026.xlsx')).toBe('file-sheet');
    expect(iconFor('image/png')).toBe('file-image');
    expect(iconFor('.ts')).toBe('file-code');
    expect(iconFor('key')).toBe('key');
    expect(iconFor(61)).toBe('rain');
    expect(iconFor({ weather: 0, isDay: false })).toBe('moon');
  });

  it('does not guess: nothing fits, so the fallback or null', () => {
    expect(iconFor('zzzz')).toBeNull();
    expect(iconFor('zzzz', 'info')).toBe('info');
    expect(iconFor('')).toBeNull();
    expect(iconFor(undefined)).toBeNull();
    expect(iconFor(1000)).toBeNull();
    expect(iconFor('日本', 'pin')).toBe('pin');
    // A word that is only an icon on its own does not pick one from inside a sentence.
    expect(iconForWords('no')).toBe('close');
    expect(iconForWords('no idea what zzzz')).toBe('idea');
  });
});

describe('the look-ups for one kind of thing', () => {
  it('covers every way the trip data travels', () => {
    each(
      {
        flight: 'plane', train: 'train', bus: 'bus', shuttle: 'van', taxi: 'taxi', rideshare: 'rideshare',
        car: 'car', ferry: 'ferry', metro: 'metro', walk: 'walk', bike: 'bike', teleport: 'route'
      },
      (mode) => iconForMode(mode)
    );
  });

  it('reads the categories maps send', () => {
    each(
      {
        restaurant: 'restaurant',
        'amenity=fast_food': 'burger',
        'catering.restaurant.italian': 'pizza',
        'tourism:museum': 'museum',
        tourist_attraction: 'monument',
        place_of_worship: 'temple',
        subway_entrance: 'metro',
        aerodrome: 'plane',
        supermarket: 'basket',
        'shop=books': 'book',
        'tourism=caravan_site': 'tent',
        'amenity=police': 'shield',
        greek_restaurant: 'restaurant',
        vegan_restaurant: 'vegan',
        'natural=peak': 'mountain',
        courts: 'tennis',
        sight: 'monument',
        other: 'pin'
      },
      (category) => iconForPlace(category)
    );
    expect(iconForPlace(undefined)).toBe('pin');
    expect(iconForPlace('zzzz', 'monument')).toBe('monument');
  });

  it('reads files by name, ending and MIME type', () => {
    each(
      {
        'a.PDF': 'file-pdf',
        docx: 'file-text',
        '.csv': 'file-sheet',
        'talk.key.pptx': 'file-slides',
        'song.flac': 'file-audio',
        'bundle.tar.gz': 'file-archive',
        'novel.epub': 'file-book',
        'part.stl': 'file-3d',
        'https://example.com/a/b.json?x=1': 'file-data',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'file-text',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'file-sheet',
        'text/plain; charset=utf-8': 'file-text',
        README: 'file'
      },
      (file) => iconForFile(file)
    );
  });

  it('follows the weather codes, by day and by night', () => {
    expect([0, 2, 3, 45, 53, 57, 63, 65, 75, 81, 86, 95, 99].map((code) => iconForWeather(code))).toEqual([
      'sun', 'cloud-sun', 'cloud', 'fog', 'drizzle', 'sleet', 'rain', 'downpour', 'snow', 'rain', 'snow', 'thunder', 'hail'
    ]);
    expect(iconForWeather(0, false)).toBe('moon');
    expect(iconForWeather(2, false)).toBe('cloud-moon');
    expect(iconForWeather(63, false)).toBe('rain');
    expect(iconForWeather('Light rain shower')).toBe('rain');
    expect(iconForWeather('Snow showers')).toBe('snow');
    expect(iconForWeather('Partly cloudy', false)).toBe('cloud-moon');
    expect(iconForWeather(null)).toBe('cloud-sun');
  });

  it('reads product categories and titles', () => {
    each(
      {
        'Electronics > Audio > Headphones': 'headphones',
        "Men's running shoes": 'shoe',
        'Air fryer': 'pot',
        '4K TV': 'television',
        'Winter jacket': 'coat',
        'Desk lamp': 'lamp',
        'Food, Beverages & Tobacco': 'restaurant',
        'Wine glasses': 'wine',
        Sunglasses: 'glasses',
        'Phone charger': 'plug',
        Kindle: 'e-reader',
        Zzzz: 'package'
      },
      (product) => iconForProduct(product)
    );
  });
});

describe('searchIcons', () => {
  it('finds by meaning, best first', () => {
    expect(searchIcons('rain')[0]).toBe('rain');
    expect(searchIcons('delivery')[0]).toBe('delivery');
    expect(searchIcons('no gluten')[0]).toBe('gluten-free');
    expect(searchIcons('excel')[0]).toBe('file-sheet');
    expect(searchIcons('heart rate')[0]).toBe('heartbeat');
    expect(searchIcons('chart').slice(0, 5).every((name) => name.startsWith('chart'))).toBe(true);
  });

  it('shows all for an empty search, and none for nonsense', () => {
    expect(searchIcons('')).toHaveLength(ICON_NAMES.length);
    expect(searchIcons('zzzz')).toEqual([]);
    expect(searchIcons('???')).toEqual([]);
  });

  it('stays inside a category', () => {
    expect(searchIcons('', 'Weather')).toContain('fog');
    expect(searchIcons('train', 'Weather')).toEqual([]);
    expect(categoryOf('fog')).toBe('Weather');
  });
});
