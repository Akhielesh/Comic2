import { afterEach, describe, expect, it, vi } from 'vitest';
import { ACCOUNT_READ_TOOLS, STUDY_TOOLS, TRIP_TOOLS, composeToolset, toolRunnable, type ToolsetInput } from './toolset.js';
import { primaryConnectorToolNames } from '../tools/connectors.js';
import { ROUTABLE_TOOL_NAMES } from '../../../../toolCatalog.js';

const LINKED: Record<string, string[]> = {
  none: [],
  three: ['gmail', 'google_drive', 'google_calendar'],
  five: ['gmail', 'google_drive', 'google_calendar', 'google_sheets', 'google_maps']
};
const menu = (text: string, linked: string[] = [], more: Partial<ToolsetInput> = {}) =>
  composeToolset({ text, max: 14, linked, linkedTools: primaryConnectorToolNames(linked), savesBoards: true, ...more });

afterEach(() => vi.unstubAllEnvs());

describe('composeToolset', () => {
  describe.each(Object.entries(LINKED))('%s linked', (_label, linked) => {
    it('a trip keeps search, reading a page and everything the trip guidance names', () => {
      const names = menu('Plan a trip to Lisbon in May with flights from Boston, hotels, food and weather', linked, { trip: true });
      expect(names.length).toBeLessThanOrEqual(14);
      for (const n of ['web_search', 'read_url', 'ask_user', 'search_flights', ...TRIP_TOOLS]) expect(names, n).toContain(n);
    });

    it('a study turn keeps search, reading a page and the study tools', () => {
      const names = menu('Help me study photosynthesis for my exam', linked, { study: true });
      expect(names.length).toBeLessThanOrEqual(14);
      for (const n of ['web_search', 'read_url', ...STUDY_TOOLS]) expect(names, n).toContain(n);
    });

    it('a plain turn keeps search and the everyday tools', () => {
      const names = menu('Compare solar panels and heat pumps', linked);
      expect(names.length).toBeLessThanOrEqual(14);
      for (const n of ['web_search', 'read_url', 'render_table', 'run_python']) expect(names, n).toContain(n);
    });
  });

  it('files bring the sandbox even on a trip with five accounts', () => {
    expect(menu('Plan a trip to Lisbon', LINKED.five, { trip: true, files: true })).toEqual(expect.arrayContaining(['run_python', 'web_search', 'plan_trip']));
  });

  it('what may be a trip has the planner on the menu, without the rest of a trip turn', () => {
    const names = menu('safari ya siku 5 Zanzibar', LINKED.five, { mayBeTrip: true });
    expect(names).toEqual(expect.arrayContaining(['web_search', 'read_url', 'plan_trip']));
    expect(names.length).toBeLessThanOrEqual(14);
    expect(menu('safari ya siku 5 Zanzibar')).not.toContain('plan_trip');
  });

  it('a question about an account gets that account, whatever words it uses', () => {
    expect(menu('am I free on Friday', LINKED.five)).toContain('calendar_find_free_time');
    expect(menu('what did my boss send me?', LINKED.five).slice(0, 4)).toContain('gmail_search');
  });

  it('an ordinary turn still carries the linked readers while places are free', () => {
    const names = menu('Tell me something about maple syrup', LINKED.three);
    expect(names).toEqual(expect.arrayContaining(['connected_data_search', 'gmail_search']));
  });

  it('never offers a reader for an account that is not linked, and keeps drafts and event cards', () => {
    const names = menu('Check my email and my calendar, then draft an email to Kim and remind me tomorrow at 9');
    expect(names.filter((n) => ACCOUNT_READ_TOOLS.has(n))).toEqual([]);
    expect(names).toEqual(expect.arrayContaining(['gmail_compose', 'calendar_create_events']));
    expect(menu('check my calendar', ['gmail']).filter((n) => n.startsWith('calendar_agenda'))).toEqual([]);
  });

  it('leaves out tools this server cannot run', () => {
    vi.stubEnv('STUDIO_VIDEO_RENDER_URL', '');
    vi.stubEnv('NANGO_SECRET_KEY', '');
    expect(toolRunnable('render_video')).toBe(false);
    expect(menu('render an mp4 video animation')).not.toContain('render_video');
    vi.stubEnv('STUDIO_VIDEO_RENDER_URL', 'https://render.example.com');
    expect(menu('render an mp4 video animation')).toContain('render_video');
  });

  it('routes market questions the catalogue words miss', () => {
    for (const text of ['live quote for NVDA', 'NVDA?', 'how is Nvidia doing today']) expect(menu(text).slice(0, 5), text).toContain('get_stock');
  });

  it('a board is there for something worth following, and only where boards are saved', () => {
    expect(menu('NVDA price')).toContain('pin_live_board');
    expect(menu('NVDA price', [], { savesBoards: false })).not.toContain('pin_live_board');
  });

  it('only names tools that exist', () => {
    for (const n of [...TRIP_TOOLS, ...STUDY_TOOLS, ...ACCOUNT_READ_TOOLS]) expect(ROUTABLE_TOOL_NAMES, n).toContain(n);
  });
});
