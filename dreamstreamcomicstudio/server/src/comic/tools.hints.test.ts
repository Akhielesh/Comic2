// Per-turn tool budget vs dialogue phrasing (agent-editor plan §0 spot-check 5, §3 B3, §4 0a).
//
// The director offers core tools plus the feature groups whose words appear in the turn (GROUP_HINTS), trimmed to
// MAX_TOOLS_PER_TURN. Before 0a, "move Mira's line to the top left" and "swap the order of these two lines" lost the
// whole lettering group: the lettering hint had no line / top / corner words, while breakdown's bare `left` and the
// timeline's move / swap made those groups hot and they took the budget. These tests run the REAL registry
// (toolGroups()) on two golden fixtures, exactly as director.ts builds a turn.

import { describe, expect, it } from 'vitest';
import { LAKE_MODEL, makeLakeComic } from '../../../shared/comic/__fixtures__/lakeComic.js';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities.js';
import type { ComicDoc } from '../../../shared/comic/doc.js';
import type { StudioFocus } from '../../../shared/comic/events.js';
import { MAX_TOOLS_PER_TURN } from './extensions.js';
import { lakeDrawnDoc, sixPageDrawnDoc } from './golden/fixtures.js';
import { newSession, plannedDoc, testContext } from './orchestrator.fakes.js';
import { GROUP_HINTS, MAX_TOOL_LOADS, RESERVED_CORE_TOOLS, RETIRED_CORE_TOOLS, buildDirectorTools, buildTurnToolset, createDirectorTurn, namesAnotherComic, styleTurnRelevant } from './tools.js';
import { toolGroups } from './tools/index.js';
import { LANGUAGE_HINT_RE } from './tools/languageAsk.js';
import { isLanguageAsk } from './tools/i18n.js';

/** The dialogue phrases of plan §0 spot-check 5 / §3 B4 (the first and fifth were trimmed before 0a). */
const PHRASES = [
  "move Mira's line to the top left",
  'make it a whisper',
  'turn that into a thought bubble',
  'put the narration in a caption box at the bottom',
  'swap the order of these two lines',
  'arch the sound effect on page 2',
  'the second panel needs a shout',
  'the tail should point at the robot'
];

const FIXTURES: Record<string, () => ComicDoc> = { plannedDoc: () => plannedDoc(), lakeDrawnDoc };

/** A drawn, model-locked five-page book whose pages have versions: the fullest set of tools a book can ask for. */
const lockedLakeDoc = () => makeLakeComic((d) => (d.imageModel = { modelId: LAKE_MODEL, lockedAt: 1, origin: 'first_render' }));
const TIMELINE_PAGE_TOOLS = ['move_page', 'insert_page', 'duplicate_page', 'delete_page'];

const offered = (doc: ComicDoc, userText: string, focus?: StudioFocus) => {
  const ctx = testContext(newSession(doc));
  const set = buildTurnToolset(ctx, createDirectorTurn({ userText, ...(focus ? { focus } : {}) }), toolGroups());
  return { set, names: set.tools.map((t) => t.spec.function.name), core: buildDirectorTools(ctx).map((t) => t.spec.function.name) };
};

describe('dialogue phrases keep the lettering tools in the per-turn budget', () => {
  for (const [fixture, make] of Object.entries(FIXTURES)) {
    for (const phrase of PHRASES) {
      it(`${fixture}: "${phrase}" offers arrange_balloons`, () => {
        const { set, names } = offered(make(), phrase);
        expect(set.groups, phrase).toContain('lettering');
        // The lettering group is offered whole: placement, restyle and the comic-wide style tool together.
        expect(names, phrase).toEqual(expect.arrayContaining(['arrange_balloons', 'restyle_balloons', 'set_lettering_style']));
        expect(names.length).toBeLessThanOrEqual(MAX_TOOLS_PER_TURN);
      });
    }
  }
});

describe('GROUP_HINTS (0a)', () => {
  it('lettering wakes on dialogue, speech and position words', () => {
    const lettering = GROUP_HINTS.lettering!;
    for (const say of [
      "move Mira's line to the top left",
      'make Leo’s lines italic',
      'the dialogue is too long',
      'Leo said it first',
      'Leo says wait for me',
      'make it a speech bubble',
      'put it in the corner',
      'put it at the top of the page',
      'caption at the bottom',
      'no tail',
      'the tails cross',
      'whisper it',
      'too many whispers'
    ]) {
      expect(lettering.test(say), say).toBe(true);
    }
  });

  it('position words do not wake lettering when a page is the object of the sentence', () => {
    const lettering = GROUP_HINTS.lettering!;
    for (const say of [
      'move page 3 to the top',
      'put page 2 at the bottom',
      'swap pages 2 and 3 and put them on top',
      'move the second page to the top',
      'move the last page to the top',
      'can you move my third page to the top of the book?',
      'duplicate the top page',
      'delete the page at the bottom',
      'restore the previous version of the top page',
      'remove page 4 from the bottom of the book'
    ]) {
      expect(lettering.test(say), say).toBe(false);
    }
    // ...but a page named as the frame ("of / on / in / at the page") is still a balloon placement.
    for (const say of ['put it at the top left of the page', 'put the caption at the bottom of page 3', 'move it to the top of page 2', 'put it in the corner on this page']) {
      expect(lettering.test(say), say).toBe(true);
    }
  });

  it('page actions keep the timeline tools on a drawn multi-page book (breakdown and lettering yield)', () => {
    const cases: [string, string][] = [
      ['move page 3 to the top', 'move_page'],
      ['delete page 4', 'delete_page'],
      ['insert a page after page 3', 'insert_page'],
      ['duplicate page 2', 'duplicate_page']
    ];
    for (const [fixture, make] of Object.entries({ plannedDoc: () => plannedDoc(), sixPageDrawnDoc, lockedLakeDoc })) {
      for (const [say, tool] of cases) {
        const { set, names } = offered(make(), say);
        expect(set.groups, `${fixture}: ${say}`).toContain('timeline');
        expect(names, `${fixture}: ${say}`).toContain(tool);
      }
    }
    // The page word alone still wakes breakdown when no page action is named.
    expect(GROUP_HINTS.breakdown!.test('the second panel needs a shout')).toBe(true);
    expect(GROUP_HINTS.breakdown!.test('delete page 4')).toBe(false);
    expect(GROUP_HINTS.breakdown!.test('delete page 4 and tell me the cost')).toBe(true);
  });

  it("breakdown's `left` means what is left, never the left side", () => {
    const breakdown = GROUP_HINTS.breakdown!;
    for (const say of ['put it on the left', 'move it to the top left', 'left corner']) expect(breakdown.test(say), say).toBe(false);
    for (const say of ["what's left?", 'what’s left to draw', 'how many pages left', 'anything left to do']) expect(breakdown.test(say), say).toBe(true);
  });

  it('the timeline hint never starves lettering: both hot keeps lettering (lower priority number first)', () => {
    for (const [fixture, make] of Object.entries(FIXTURES)) {
      for (const say of ['swap the order of these two lines', "move Mira's line to the top left", 'move this line to panel 3']) {
        const { set } = offered(make(), say);
        expect(GROUP_HINTS.timeline!.test(say), say).toBe(true);
        expect(set.groups, `${fixture}: ${say}`).toContain('lettering');
      }
    }
  });

  it('selected balloons make the lettering group relevant even without a lettering word ("swap these two")', () => {
    for (const [fixture, make] of Object.entries(FIXTURES)) {
      const doc = make();
      const page = doc.pages.find((p) => p.panels.some((pn) => pn.lines.length))!;
      const lineIds = doc.pages.flatMap((p) => p.panels.flatMap((pn) => pn.lines.map((l) => l.id))).slice(0, 2);
      expect(lineIds.length, fixture).toBeGreaterThan(0);
      for (const say of ['swap these two', 'move it up a bit', 'send it back']) {
        expect(GROUP_HINTS.lettering!.test(say), say).toBe(false);
        const { names } = offered(make(), say, { pageId: page.id, lineIds });
        expect(names, `${fixture}: ${say}`).toContain('arrange_balloons');
      }
    }
  });
});

describe('page actions on a drawn book (lettering yields)', () => {
  it('the page tools are the group; versions and the trash join on their own words, or when loaded', () => {
    const ctx = testContext(newSession(lockedLakeDoc()));
    const timeline = toolGroups().find((g) => g.id === 'timeline')!;
    const names = (turn: ReturnType<typeof createDirectorTurn>) => timeline.tools(ctx, turn).map((t) => t.spec.function.name);
    expect(names(createDirectorTurn({ userText: 'x' }))).toEqual(TIMELINE_PAGE_TOOLS);
    expect(names(createDirectorTurn({ userText: 'use the earlier version of page 2' }))).toEqual([...TIMELINE_PAGE_TOOLS, 'list_versions', 'use_version']);
    // The parts of the book are a group of their own (tools/bookWords.ts), offered from the first turn.
    expect(names(createDirectorTurn({ userText: 'add a back cover' }))).toEqual(TIMELINE_PAGE_TOOLS);
    expect(names({ ...createDirectorTurn({ userText: 'x' }), loadedGroups: ['timeline'] })).toEqual([...TIMELINE_PAGE_TOOLS, 'list_versions', 'use_version']);
  });

  // "top / bottom" here are about the book, not a balloon (PAGE_OBJECT).
  for (const say of [
    'move the second page to the top',
    'move the last page to the top',
    'duplicate the top page',
    'delete the page at the bottom',
    'restore the previous version of the top page',
    'remove page 4 from the bottom of the book'
  ]) {
    it(`"${say}" offers move_page / delete_page / duplicate_page`, () => {
      const { set, names } = offered(lockedLakeDoc(), say);
      expect(set.groups, say).toContain('timeline');
      expect(names, say).toEqual(expect.arrayContaining(TIMELINE_PAGE_TOOLS));
      if (/version/.test(say)) expect(names, say).toContain('use_version');
    });
  }

  it('a selected balloon does not turn a page action into a lettering turn', () => {
    const doc = lockedLakeDoc();
    const page = doc.pages.find((p) => p.panels.some((pn) => pn.lines.length))!;
    const focus: StudioFocus = { pageId: page.id, lineIds: [page.panels.flatMap((pn) => pn.lines)[0].id] };
    for (const [say, tool] of [
      ['delete page 4', 'delete_page'],
      ['move page 3 to the end', 'move_page'],
      ['duplicate page 2', 'duplicate_page'],
      ['insert a page after page 3', 'insert_page']
    ] as const) {
      const { set, names } = offered(lockedLakeDoc(), say, focus);
      expect(set.groups, say).toContain('timeline');
      expect(names, say).toContain(tool);
    }
    // ...while a sentence about the selection itself still offers the balloon tools.
    for (const say of ['swap these two', 'move it up a bit', 'move it to the top of page 2']) {
      const { set, names } = offered(lockedLakeDoc(), say, focus);
      expect(set.groups, say).toContain('lettering');
      expect(names, say).toContain('arrange_balloons');
    }
  });
});

describe('lettering AND a page action in one sentence, on a drawn unlocked book (B-TOOL review)', () => {
  // plannedDoc grown to 4 drawn pages, model not locked: its timeline group is 5 tools. Core (22, dialogue_edit in it)
  // + lettering 3 + timeline 5 = 30 exactly; a 23rd core tool (offer_next, before the fix) trimmed the whole timeline.
  const drawnFourPages = () => {
    const doc = plannedDoc();
    const extra = JSON.parse(JSON.stringify(doc.pages[2]).replace(/_3(?=["_])/g, '_4'));
    extra.n = 4;
    doc.pages.push(extra);
    for (const p of doc.pages) p.render = { ...p.render, status: 'ready', asset: { path: `${p.id}.png` } } as typeof p.render;
    return doc;
  };
  for (const say of ['delete page 4 and fix the speech bubble', 'swap pages 2 and 3 and move the balloon up', 'move page 2 after page 3 and make the caption bigger']) {
    it(`"${say}" offers both the timeline and lettering`, () => {
      const ctx = testContext(newSession(drawnFourPages()), { caps: { ...DEFAULT_CAPS, admin: true } });
      const set = buildTurnToolset(ctx, createDirectorTurn({ userText: say }), toolGroups());
      const names = set.tools.map((t) => t.spec.function.name);
      expect(set.groups, say).toEqual(expect.arrayContaining(['timeline', 'lettering']));
      expect(names, say).toEqual(expect.arrayContaining(['delete_page', 'move_page', 'arrange_balloons', 'restyle_balloons', 'dialogue_edit']));
      expect(names.length).toBeLessThanOrEqual(MAX_TOOLS_PER_TURN);
    });
  }
});

describe('a language ask on a drawn book keeps the language tools (GROUP_HINTS.i18n from the language-ask words)', () => {
  // Before: the i18n hint listed 21 language names by hand. "make an Indonesian version" and "in my mother tongue please"
  // matched none, so on a book with pages the language group sorted behind the hot timeline and the cap trimmed it whole.
  const ASKS = ['make an Indonesian version', 'in my mother tongue please', 'can we get it in Bahasa Indonesia', 'una edición en español', 'add Hindi subtitles'];
  const DRAWN: Record<string, () => ComicDoc> = { sixPageDrawnDoc, lockedLakeDoc };

  it('the hint is the one list in tools/languageAsk.ts, and every language ask wakes it', () => {
    expect(GROUP_HINTS.i18n).toBe(LANGUAGE_HINT_RE);
    for (const ask of [...ASKS, 'add telugu and hindi versions', 'translate the book into Hindi', 'हिंदी version भी बनाओ', '日本語でお願い']) {
      expect(GROUP_HINTS.i18n!.test(ask), ask).toBe(true);
    }
    // A bare "version" is a take, not a language: it does not seat the language group first.
    for (const say of ['use version 2 of page 3', 'restore the previous version of page 2', 'make the hero taller', 'polish the dialogue']) {
      expect(GROUP_HINTS.i18n!.test(say), say).toBe(false);
    }
  });

  for (const [fixture, make] of Object.entries(DRAWN)) {
    for (const ask of ASKS) {
      it(`${fixture}: "${ask}" offers translate_comic`, () => {
        const { set, names } = offered(make(), ask);
        expect(set.groups, ask).toContain('i18n');
        expect(names, ask).toEqual(expect.arrayContaining(['translate_comic', 'read_translation']));
        expect(names.length).toBeLessThanOrEqual(MAX_TOOLS_PER_TURN);
      });
    }
  }

  // Page-shaped asks that name a language are still the timeline's: the hint does not take their seats.
  for (const [say, tool] of [
    ['put page 3 before page 2 in the Hindi version', 'move_page'],
    ['restore the previous version of page 2 in Hindi', 'use_version'],
    ['delete page 3 of the Indonesian edition', 'delete_page'],
    ['make the Hindi edition a square book', 'set_book']
  ] as const) {
    it(`lockedLakeDoc: "${say}" keeps ${tool}`, () => {
      expect(isLanguageAsk(say), say).toBe(false);
      const { set, names } = offered(lockedLakeDoc(), say);
      expect(set.groups, say).toContain('timeline');
      expect(names, say).toContain(tool);
    });
  }
});

describe('English named as the comic\'s own words, and a glossary page, do not seat the language group first', () => {
  // Most comics are written in English. When bare "English" and "glossary" seated the language group first, ordinary page
  // and lettering turns lost the tools they needed to the per-turn cap.
  const DRAWN: Record<string, () => ComicDoc> = { sixPageDrawnDoc, lockedLakeDoc };
  const LETTERING = ['arrange_balloons', 'restyle_balloons'];
  for (const [fixture, make] of Object.entries(DRAWN)) {
    for (const [say, need] of [
      ['redraw page 4 panel 2, the English sign is misspelled', ['fix_panel']],
      ['make the English dialogue on page 2 shorter', LETTERING],
      ['add a glossary page at the end', ['insert_page']]
    ] as const) {
      it(`${fixture}: "${say}" keeps ${need.join(' and ')}`, () => {
        expect(GROUP_HINTS.i18n!.test(say), say).toBe(false);
        const { set, names } = offered(make(), say);
        expect(names, say).toEqual(expect.arrayContaining([...need]));
        expect(set.groups, say).not.toContain('i18n');
      });
    }
  }
  it('English asked for as a language still seats the language group, and counts as a language ask', () => {
    for (const ask of ['translate it into English', 'make an English version', 'switch the comic to English', 'add English subtitles']) {
      expect(GROUP_HINTS.i18n!.test(ask), ask).toBe(true);
      expect(isLanguageAsk(ask), ask).toBe(true);
    }
  });
});

describe('reserved core slot for dialogue_edit (plan §3 B3)', () => {
  it('dialogue_edit took its reserved seat: a core tool now, so nothing is reserved any more (wave 2 B-TOOL)', () => {
    const ctx = testContext(newSession(plannedDoc()));
    expect(buildDirectorTools(ctx).map((t) => t.spec.function.name)).toContain('dialogue_edit');
    expect(RESERVED_CORE_TOOLS).toEqual([]);
  });

  it('keeps one seat free for every reserved core tool the core list does not carry yet', () => {
    for (const make of Object.values(FIXTURES)) {
      for (const say of [...PHRASES, '', 'make the shouts red and move page 2 to the end', 'just switch it to GPT']) {
        const { names, core } = offered(make(), say);
        const missing = RESERVED_CORE_TOOLS.filter((n) => !core.includes(n)).length;
        expect(names.length, say).toBeLessThanOrEqual(MAX_TOOLS_PER_TURN - missing);
      }
    }
  });

  it('an explicit maxTools stays the whole budget (tests and callers that size the turn themselves)', () => {
    const ctx = testContext(newSession(plannedDoc()));
    const core = buildDirectorTools(ctx).filter((t) => !RETIRED_CORE_TOOLS.has(t.spec.function.name)).length;
    const set = buildTurnToolset(ctx, createDirectorTurn({ userText: 'make it a whisper' }), toolGroups(), { maxTools: core + 4 });
    expect(set.groups).toEqual(['structure', 'lettering']);
    expect(set.tools).toHaveLength(core + 4);
  });
});

describe('the style group (STY-4) is offered only on a turn about the person\'s pictures elsewhere', () => {
  const STYLE_ON: StudioCaps = { ...DEFAULT_CAPS, styleSamples: true };
  const ALL: Record<string, () => ComicDoc> = { plannedDoc: () => plannedDoc(), lakeDrawnDoc, sixPageDrawnDoc };
  const offeredWith = (doc: ComicDoc, userText: string, caps = STYLE_ON) => {
    const ctx = testContext(newSession(doc), { caps });
    const set = buildTurnToolset(ctx, createDirectorTurn({ userText }), toolGroups());
    return { set, names: set.tools.map((t) => t.spec.function.name) };
  };

  for (const [fixture, make] of Object.entries(ALL)) {
    for (const say of [
      'draw it like my Sky Lanterns comic',
      'use the dragon from Sky Lanterns',
      'use my dragon picture',
      'use the dragon from my last comic',
      'can I use a picture from my image workspace?',
      "copy @someone's comic style"
    ]) {
      it(`${fixture}: "${say}" offers find_images and use_image`, () => {
        const { set, names } = offeredWith(make(), say);
        expect(set.groups).toContain('style');
        expect(names).toEqual(expect.arrayContaining(['find_images', 'use_image']));
        expect(names.length).toBeLessThanOrEqual(MAX_TOOLS_PER_TURN);
      });
    }
    for (const say of ['turn on guided reading', 'make the shouts red', 'use the Noir preset', 'draw page 2']) {
      it(`${fixture}: "${say}" leaves the toolset exactly as it is with the flag off`, () => {
        const on = offeredWith(make(), say);
        const off = offeredWith(make(), say, DEFAULT_CAPS);
        expect(on.set.groups).not.toContain('style');
        expect(on.names).toEqual(off.names);
      });
    }
  }

  it('a name after "from" that is this comic\'s own (a character, a place or the title) is not another comic', () => {
    const doc = plannedDoc();
    const hero = doc.cast[0]!.name;
    expect(namesAnotherComic(`take the line from ${hero}`, doc)).toBe(false);
    expect(namesAnotherComic('use the dragon from Sky Lanterns', doc)).toBe(true);
    expect(namesAnotherComic('use the dragon from sky lanterns', doc)).toBe(false);
    expect(namesAnotherComic('copy the balloon from Page 3', doc)).toBe(false);
    expect(offeredWith(doc, `take the line from ${hero}`).set.groups).not.toContain('style');
  });

  it('a typed answer to an open picture question keeps the style group (the second one)', () => {
    const doc = plannedDoc();
    doc.conversation = [
      ...(doc.conversation || []),
      {
        id: 'm-ask',
        role: 'assistant',
        text: 'Which one?',
        at: 1,
        cards: [
          {
            type: 'options',
            id: 'c-ask',
            question: 'Which dragon?',
            choices: [
              { id: 'a', label: 'Dragon', visual: { kind: 'image', path: 'u/x/p/y/pages/1.webp', from: 'comic', projectId: 'p-other' } },
              { id: 'b', label: 'Kite', visual: { kind: 'image', path: 'u/x/p/y/pages/2.webp', from: 'comic', projectId: 'p-other' } }
            ]
          }
        ]
      }
    ] as ComicDoc['conversation'];
    expect(styleTurnRelevant({ userText: 'the second one' }, doc)).toBe(true);
    expect(offeredWith(doc, 'the second one').names).toContain('use_image');
  });
});

describe('ordinary asks reach a tool that can do them (docs/features/comic-studio-v4.md § Change the structure)', () => {
  // Each phrase names a tool that acts on it. Production's cores: the choices card, the style read and the plan of work are on.
  const LIVE: StudioCaps = { ...DEFAULT_CAPS, styleSamples: true, simple: true };
  const ASKS: [string, string[]][] = [
    ['swap these panels', ['edit_structure']],
    ['swap panels 1 and 2 on page 2', ['edit_structure']],
    ['add a panel', ['edit_structure']],
    ['delete panel 3', ['edit_structure']],
    ['merge the first two panels', ['edit_structure']],
    ['split page 2', ['edit_structure']],
    ['combine pages 2 and 3', ['edit_structure']],
    ['add a splash', ['edit_structure', 'set_page_layout']],
    ['make page 1 one big picture', ['set_page_layout', 'edit_structure']],
    ['I hate the pages, they all look the same', ['set_page_layout', 'try_variations']],
    ['more action', ['set_page_layout', 'direct_panel']],
    ['change the ending', ['revise_pages', 'edit_structure']],
    ['make page 3 more dramatic', ['set_page_layout', 'direct_panel']],
    ['show me three versions of page 1', ['try_variations']],
    ['make it a webtoon', ['reshape_book', 'edit_structure', 'set_page_layout']],
    ['turn this into a manga', ['reshape_book', 'edit_structure']],
    ['make it longer', ['reshape_book', 'edit_structure']],
    ['cut it to 4 pages', ['reshape_book', 'edit_structure']],
    ['add 3 more pages', ['reshape_book', 'edit_structure']],
    // Both at once: the book's length and one page's panels.
    ['make it shorter and swap panels 1 and 2 on page 2', ['reshape_book', 'edit_structure']],
    ["I don't like this page", ['try_variations']],
    ['the middle drags', ['edit_structure', 'revise_pages']],
    ['closer on her face in panel 2', ['direct_panel']],
    ['take out the frog', ['remove_from_book']],
    ['make the shouts red', ['restyle_balloons', 'dialogue_edit']],
    ['delete page 3', ['delete_page']],
    ['move page 3 to the start', ['move_page']],
    ['translate it into Hindi', ['translate_comic']]
  ];
  for (const [fixture, make] of Object.entries({ planned: () => plannedDoc(), drawn: sixPageDrawnDoc, locked: lockedLakeDoc })) {
    for (const caps of [DEFAULT_CAPS, LIVE]) {
      it(`${fixture} book${caps === LIVE ? ', production caps' : ''}`, () => {
        for (const [say, need] of ASKS) {
          const ctx = testContext(newSession(make()), { caps });
          const set = buildTurnToolset(ctx, createDirectorTurn({ userText: say }), toolGroups());
          const names = set.tools.map((t) => t.spec.function.name);
          expect(names, `${fixture}: ${say}`).toEqual(expect.arrayContaining(need));
          expect(names.length, say).toBeLessThanOrEqual(MAX_TOOLS_PER_TURN);
          // Whatever is missing, the model has a way to it.
          expect(names, say).toContain('more_tools');
          // The rating rules ride along on every turn, seated or not.
          expect(set.promptRules.join('\n'), say).toContain('CONTENT RATING');
        }
      });
    }
  }

  it('"splash" is a page; it is an effect beside water, or as a sound, word or sticker', () => {
    const effects = GROUP_HINTS.effects!;
    const layout = GROUP_HINTS.layout!;
    for (const say of ['add a splash', 'insert a splash after page 2', 'make it a splash page', 'I want a big splash here']) {
      expect(effects.test(say), say).toBe(false);
      expect(layout.test(say), say).toBe(true);
    }
    for (const say of ['add a splash of water', 'a splash sound in panel 2', 'put a splash sticker there', 'the puddle needs a splash']) expect(effects.test(say), say).toBe(true);
    expect(layout.test('the fish splash out of the pond')).toBe(false);
  });
});

describe('more_tools: the model can ask for a group it was not given', () => {
  const start = (userText: string) => {
    const ctx = testContext(newSession(lockedLakeDoc()));
    const turn = createDirectorTurn({ userText });
    const build = () => buildTurnToolset(ctx, turn, toolGroups());
    const names = () => build().tools.map((t) => t.spec.function.name);
    const load = (group: string) => build().tools.find((t) => t.spec.function.name === 'more_tools')!.execute({ group, why: 'they asked' });
    return { ctx, turn, build, names, load };
  };

  it('brings the group whole for the next round, first in line, with its rules', async () => {
    const { names, load, build } = start('hello');
    expect(names()).not.toContain('add_effect');
    const said = await load('effects');
    expect(said).toMatch(/^Loaded add_effect, remove_effects, add_sound_word\. Call them now\./);
    expect(names()).toEqual(expect.arrayContaining(['add_effect', 'remove_effects', 'add_sound_word', 'edit_structure']));
    expect(names().length).toBeLessThanOrEqual(MAX_TOOLS_PER_TURN);
    expect(build().groups[0]).toBe('effects');
    expect(build().activity.add_effect).toEqual(expect.any(String));
  });

  it(`stops after ${MAX_TOOL_LOADS} loads, and names the groups for a wrong one`, async () => {
    const { names, load } = start('hello');
    expect(await load('nonsense')).toMatch(/^Error: Pass a group: .*effects/);
    await load('effects');
    await load('lettering');
    expect(names()).toEqual(expect.arrayContaining(['add_effect', 'arrange_balloons']));
    expect(names()).not.toContain('more_tools');
  });

  it('is not offered on an empty comic with nothing to bring but the basics, and never opens what only the person may ask for', () => {
    const { build } = start('hello');
    const spec = build().tools.find((t) => t.spec.function.name === 'more_tools')!.spec.function;
    const groups = (spec.parameters as { properties: { group: { enum: string[] } } }).properties.group.enum;
    for (const id of ['research', 'look', 'style', 'refs']) expect(groups).not.toContain(id);
  });
});

describe('tools folded into another one keep working by their old name', () => {
  it('are not shown to the model, and are handed to the director as aliases', async () => {
    const ctx = testContext(newSession(plannedDoc()));
    const set = buildTurnToolset(ctx, createDirectorTurn({ userText: 'no gore, and take out Arjun and the Spice Market' }), toolGroups());
    const names = set.tools.map((t) => t.spec.function.name);
    for (const old of RETIRED_CORE_TOOLS) expect(names).not.toContain(old);
    expect(set.aliases.map((t) => t.spec.function.name).sort()).toEqual([...RETIRED_CORE_TOOLS].sort());
    const call = (name: string, args: Record<string, unknown>) => set.tools.find((t) => t.spec.function.name === name)!.execute(args);
    expect(await call('update_brief', { notes: ['no gore'] })).toBe('Noted (1 notes total).');
    expect(await call('update_brief', { tone: 'warm', notes: ['ends happily'] })).toMatch(/^Brief updated: tone\. This replaced what was saved: tone "[^"]+" → "warm"\..* Noted \(2 notes total\)\.$/);
    expect(await call('remove_from_book', { name: 'Arjun' })).toMatch(/^Removed ARJUN\./);
    expect(await call('remove_from_book', { kind: 'place', name: 'Spice Market' })).toMatch(/^Removed SPICE MARKET\./);
    expect(await call('remove_from_book', { name: 'Ghost' })).toMatch(/^Error: No such character/);
  });
});
