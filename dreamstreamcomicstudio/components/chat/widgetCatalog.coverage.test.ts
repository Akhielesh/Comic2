import { describe, it, expect } from 'vitest';
import { REFRESHABLE_TOOLS } from '../../apiTypes';
import { ALL_TOOL_NAMES } from '../../toolCatalog';
import { AI_CHAT_TILE, WIDGET_BY_TOOL, WIDGET_CATALOG, buildTileFromFields, searchWidgets } from './widgetCatalog';

// The other half of the "everything is addable" contract: every refreshable
// live-data tool MUST appear in the dashboard's Add-widget catalog. If you
// whitelist a new tool in REFRESHABLE_TOOLS without a catalog entry, this fails.
/**
 * Tools whose card a board cannot make by itself, and why. Each of them still goes on a board: pinned from the chat, as
 * the card it is (services/customDashboards.ts, pinned_artifact).
 */
const ONLY_FROM_A_CHAT: Record<string, string> = {
  check_claim: 'What each source says is sorted for and against in the chat; a board runs no model.',
  rent_or_buy: 'Its figures are what somebody pays and owes, said once in a chat. There is nothing to read again later.',
  cook_along: 'One recipe with its steps said again in the chat. A board has the kitchen tile (my_kitchen) for a plan.',
  find_recipe: 'It opens as cook_along.',
  find_cocktail: 'It opens as cook_along.',
  show_reading_shelf: 'It draws the list of books somebody keeps. That list is their own data, and no tile shows it by itself yet.'
};

describe('widget catalog coverage', () => {
  it('has every tool of the newer widgets, or says why a board cannot make it', () => {
    const newer = ['search_books', 'show_reading_shelf', 'find_products', 'check_recalls', 'check_claim', 'read_medicine_label', 'sky_tonight', 'compare_cars', 'rent_or_buy', 'find_game_deals', 'cook_along', 'find_recipe', 'find_cocktail'];
    expect(newer.filter((t) => !WIDGET_BY_TOOL[t]).sort()).toEqual(Object.keys(ONLY_FROM_A_CHAT).sort());
    expect(newer.filter((t) => !ALL_TOOL_NAMES.includes(t))).toEqual([]);
  });

  it('covers every REFRESHABLE_TOOL', () => {
    const missing = REFRESHABLE_TOOLS.filter((t) => !WIDGET_BY_TOOL[t]);
    expect(missing).toEqual([]);
  });

  it('includes the AI chat tile and has no duplicate tools', () => {
    expect(WIDGET_BY_TOOL[AI_CHAT_TILE]).toBeTruthy();
    const tools = WIDGET_CATALOG.map((w) => w.tool);
    expect(new Set(tools).size).toBe(tools.length);
  });

  it('every entry has picker copy and a category', () => {
    for (const w of WIDGET_CATALOG) {
      expect(w.label.length).toBeGreaterThan(1);
      expect(w.blurb.length).toBeGreaterThan(4);
      expect(w.category.length).toBeGreaterThan(2);
    }
  });
});

describe('searchWidgets', () => {
  it('filters by label/blurb/category, case-insensitive', () => {
    expect(searchWidgets('').length).toBe(WIDGET_CATALOG.length);
    expect(searchWidgets('CRYPTO').some((w) => w.tool === 'crypto_price')).toBe(true);
    expect(searchWidgets('directions').map((w) => w.tool)).toContain('get_directions');
    expect(searchWidgets('zzz-no-match')).toEqual([]);
  });
});

describe('buildTileFromFields', () => {
  it('requires non-optional fields', () => {
    const weather = WIDGET_BY_TOOL.get_weather;
    expect(buildTileFromFields(weather, {}, 'compact')).toBeNull();
    const tile = buildTileFromFields(weather, { location: 'Tokyo' }, 'detailed');
    expect(tile).toEqual({ tool: 'get_weather', args: { location: 'Tokyo' }, label: 'Tokyo', density: 'detailed' });
  });

  it('splits list fields and shapes portfolio holdings', () => {
    const map = buildTileFromFields(WIDGET_BY_TOOL.show_map, { places: 'Eiffel Tower, Louvre' }, 'detailed');
    expect(map?.args.places).toEqual(['Eiffel Tower', 'Louvre']);
    const pf = buildTileFromFields(WIDGET_BY_TOOL.build_portfolio, { holdings: 'aapl, nvda' }, 'detailed');
    expect(pf?.args.holdings).toEqual([{ symbol: 'AAPL' }, { symbol: 'NVDA' }]);
  });

  it('lets a news query override the section', () => {
    const def = WIDGET_BY_TOOL.get_news;
    const tile = buildTileFromFields(def, { topic: 'top', query: 'AI chips' }, 'compact');
    expect(tile?.args).toEqual({ query: 'AI chips' });
    const sectionOnly = buildTileFromFields(def, { topic: 'business' }, 'compact');
    expect(sectionOnly?.args).toEqual({ topic: 'business' });
  });

  it('zero-config widgets build instantly with empty args', () => {
    const tile = buildTileFromFields(WIDGET_BY_TOOL.get_yield_curve, {}, 'compact');
    expect(tile).toEqual({ tool: 'get_yield_curve', args: {}, label: 'Yield curve', density: 'compact' });
  });
});
