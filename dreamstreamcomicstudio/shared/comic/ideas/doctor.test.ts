// The page doctor (ideas/doctor.ts): one book per check, the edits really work, and Not now is remembered until the
// pages change. Synthetic docs only.

import { describe, expect, it } from 'vitest';
import { createEmptyDoc, emptyRender, type ComicDoc, type LayoutBeat, type Page, type Panel, type PanelSize, type ShotType } from '../doc';
import { applyOps } from '../ops';
import { normalizeIdeasCard, ideaNoteHash, ideaNoteKey } from '../structure/card';
import { planPlaced, type StructureOptions } from '../structure/edit';
import { rowShape } from '../structure/layouts';
import { plainView } from '../structure/views';
import { climaxPage, IDEA_TITLE_RE, IDEAS_ASK_RE, ideasCard, ideasFor, PLAN_CARD_SAYS, pageDoctor, type IdeaKind } from './doctor';

interface PageSpec {
  panels: number;
  shot?: (k: number) => ShotType;
  size?: PanelSize;
  text?: string | string[];
  cast?: string[];
  beat?: LayoutBeat;
  hook?: string;
  layout?: string;
}
const SHOTS: ShotType[] = ['wide', 'medium', 'close_up', 'full', 'over_shoulder'];
/** Rows that differ from page to page, so only the check under test speaks. */
const ROWS: Record<number, string[]> = {
  1: ['Row 1: one full page panel.'],
  2: ['Row 1: one wide panel. Row 2: one wide panel.', 'Row 1: two equal panels.'],
  3: ['Row 1: one wide panel. Row 2: two equal panels.', 'Row 1: two equal panels. Row 2: one wide panel.', 'Row 1: one wide panel. Row 2: one wide panel. Row 3: one wide panel.'],
  4: ['Row 1: two equal panels. Row 2: two equal panels.', 'Row 1: one wide panel. Row 2: three equal panels.', 'Row 1: three equal panels. Row 2: one wide panel.'],
  5: ['Row 1: two equal panels. Row 2: three equal panels.', 'Row 1: three equal panels. Row 2: two equal panels.']
};
const book = (specs: PageSpec[]): ComicDoc => {
  const doc = createEmptyDoc('doc_ideas', 'Harbor Lights', 1);
  doc.format = { ...doc.format, pageCount: specs.length, pageAspect: '2:3' };
  doc.cast = ['mia', 'arjun'].map((id) => ({ id: `c_${id}`, name: id[0].toUpperCase() + id.slice(1), kind: 'person', tier: 'main', look: { summary: '' }, refs: [], sheet: emptyRender() }) as unknown as ComicDoc['cast'][number]);
  doc.pages = specs.map(
    (s, i) =>
      ({
        id: `pg_${i + 1}`,
        n: i + 1,
        summary: `Page ${i + 1}.`,
        layout: s.layout ?? ROWS[s.panels]?.[i % (ROWS[s.panels]?.length ?? 1)] ?? '',
        ...(s.hook ? { turnHook: s.hook } : {}),
        ...(s.beat ? { composition: { id: 'classic-trio', v: 1, by: 'director', beat: s.beat } } : {}),
        panels: Array.from({ length: s.panels }, (_, k): Panel => ({
          id: `pn_${i + 1}_${k + 1}`,
          n: k + 1,
          size: s.size ?? 'medium',
          shot: s.shot ? s.shot(k) : SHOTS[(i + k) % SHOTS.length],
          action: `Beat ${i + 1}.${k + 1}`,
          castIds: s.cast ?? ['c_mia', 'c_arjun'],
          lines: (Array.isArray(s.text) ? s.text : [s.text ?? 'Hold on.']).map((text, j) => ({ id: `l_${i + 1}_${k + 1}_${j + 1}`, kind: 'speech' as const, speakerId: (s.cast ?? ['c_mia'])[0], text }))
        })),
        render: emptyRender(),
        balloons: []
      }) as unknown as Page
  );
  return doc;
};
let ids = 0;
const opts = (over: Partial<StructureOptions> = {}): StructureOptions => ({ now: 1_700_000_000_000, newId: (p) => `${p}_x${(ids += 1)}`, ...over });
const find = (doc: ComicDoc, kind: IdeaKind, over: Partial<StructureOptions> = {}) => pageDoctor(doc, opts(over)).find((i) => i.kind === kind);
/** The edits of an idea can be made, and lose nothing. */
const made = (doc: ComicDoc, idea: { edits?: Parameters<typeof planPlaced>[1] }): ComicDoc => {
  const plan = planPlaced(doc, idea.edits!, opts());
  if (plan.ok === false) throw new Error(plan.reason);
  return applyOps(doc, plan.ops);
};
const words = (doc: ComicDoc) => doc.pages.flatMap((p) => p.panels.flatMap((x) => x.lines.map((l) => l.text))).sort();

/** A short book with nothing wrong: a splash, a quiet page, shots that change, everyone to the end. */
const GOOD: PageSpec[] = [{ panels: 3 }, { panels: 4 }, { panels: 2 }, { panels: 1, size: 'splash' }, { panels: 3 }];

describe('pageDoctor', () => {
  it('has nothing to say about a book that works, a book with no pages, or a child’s own drawings', () => {
    expect(pageDoctor(book(GOOD), opts())).toEqual([]);
    expect(pageDoctor(createEmptyDoc('doc_none', 'New', 1), opts())).toEqual([]);
    expect(pageDoctor({ ...book([{ panels: 3 }, { panels: 3 }, { panels: 3, text: 'Wait...' }]), handmade: {} as never }, opts())).toEqual([]);
  });

  it('the same layout three pages running: the middle one gets its own shape', () => {
    const same = ROWS[3][0];
    const doc = book([{ panels: 3, layout: same }, { panels: 3, layout: same }, { panels: 3, layout: same }, { panels: 2 }]);
    const idea = find(doc, 'same_layout')!;
    expect(idea).toMatchObject({ id: 'same_layout:pg_2', title: 'Give page 2 its own shape', cost: 'free' });
    expect(idea.why).toContain('Pages 1, 2 and 3 are laid out the same');
    const after = made(doc, idea);
    expect(rowShape(plainView(after, after.pages[1]))).not.toBe(rowShape(plainView(doc, doc.pages[1])));
    expect(find(after, 'same_layout')).toBeUndefined();
    // Two in a row is a rhythm, not a rut.
    expect(find(book([{ panels: 3, layout: same }, { panels: 3, layout: same }, { panels: 2 }]), 'same_layout')).toBeUndefined();
    // A page the person laid out themselves is never the one to change.
    const theirs = { ...doc, pages: doc.pages.map((p) => (p.n === 2 ? { ...p, composition: { id: 'classic-trio', v: 1, by: 'person' } } : p)) } as unknown as ComicDoc;
    expect(find(theirs, 'same_layout')).toBeUndefined();
  });

  it('no full-page picture in six pages: the turning point gets one, with every word kept', () => {
    const doc = book([{ panels: 3 }, { panels: 2 }, { panels: 3 }, { panels: 3 }, { panels: 3, beat: 'climax' }, { panels: 2 }]);
    const idea = find(doc, 'no_splash')!;
    expect(idea).toMatchObject({ id: 'no_splash:pg_5', title: 'One big picture on page 5' });
    const after = made(doc, idea);
    expect(after.pages.some((p) => p.panels.length === 1)).toBe(true);
    expect(words(after)).toEqual(words(doc));
    expect(idea.before!.map((v) => v.id)).toEqual(['pg_5']);
    expect(idea.after![0].pictures.length).toBe(1);
    // Five pages, a splash already there, or a picture book: nothing to say.
    expect(find(book([{ panels: 3 }, { panels: 2 }, { panels: 3 }, { panels: 3 }, { panels: 3 }]), 'no_splash')).toBeUndefined();
    expect(find({ ...doc, format: { ...doc.format, kind: 'storybook' } }, 'no_splash')).toBeUndefined();
  });

  it('a climax as busy as its neighbours: fewer, bigger pictures', () => {
    const doc = book([{ panels: 3 }, { panels: 4 }, { panels: 5, beat: 'climax' }, { panels: 4 }, { panels: 1, size: 'splash' }]);
    const idea = find(doc, 'busy_climax')!;
    expect(idea.title).toBe('Slow down for the big moment on page 3');
    const after = made(doc, idea);
    expect(after.pages[2].panels).toHaveLength(4);
    expect(words(after)).toEqual(words(doc));
    expect(find(book([{ panels: 3 }, { panels: 5 }, { panels: 4, beat: 'climax' }, { panels: 5 }]), 'busy_climax')).toBeUndefined();
  });

  it('more words than room comes first: a long page becomes two, a short one is trimmed by the Director', () => {
    const long = 'We have to get across the harbor before the light goes out, and nobody here has ever sailed in weather like this before tonight.';
    const doc = book([{ panels: 3 }, { panels: 4, text: [long, long] }, { panels: 2 }]);
    const [first] = pageDoctor(doc, opts());
    expect(first).toMatchObject({ kind: 'crowded_words', title: 'Give the words on page 2 more room', cost: 'free' });
    expect(first.edits![0]).toMatchObject({ do: 'split_page', pageId: 'pg_2' });
    expect(made(doc, first).pages).toHaveLength(4);
    const short = find(book([{ panels: 3 }, { panels: 3, text: [long, long, long] }, { panels: 2 }]), 'crowded_words')!;
    expect(short.edits).toBeUndefined();
    expect(short).toMatchObject({ cost: 'chat', say: expect.stringContaining('Trim the words on page 2') });
    // At the page limit there is no room for a second page, so the Director trims instead.
    expect(find(doc, 'crowded_words', { maxPages: 3 })).toMatchObject({ cost: 'chat', say: expect.stringContaining('page 2') });
  });

  it('mostly middle-distance shots: it names the page and what the camera does', () => {
    const doc = book([{ panels: 3, shot: () => 'medium' }, { panels: 4, shot: () => 'medium' }, { panels: 2, shot: () => 'wide' }]);
    const idea = find(doc, 'same_shots')!;
    expect(idea.title).toBe('Move the camera on page 2');
    expect(idea.why).toContain('7 of the 9 panels');
    expect(idea.say).toContain('open with a wide shot');
  });

  it('someone who leaves half way and is never seen again', () => {
    const both = ['c_mia', 'c_arjun'];
    const doc = book([{ panels: 3, cast: both }, { panels: 2, cast: both }, { panels: 3, cast: ['c_mia'] }, { panels: 2, cast: ['c_mia'] }]);
    const idea = find(doc, 'missing_character')!;
    expect(idea.title).toBe('Bring Arjun back before the end');
    expect(idea.why).toContain('last seen on page 2');
    // Back for the last page: nothing to say.
    expect(find(book([{ panels: 3, cast: both }, { panels: 2, cast: both }, { panels: 3, cast: ['c_mia'] }, { panels: 2, cast: both }]), 'missing_character')).toBeUndefined();
  });

  it('a last page that stops mid-scene, unless the book says it goes on', () => {
    expect(find(book([{ panels: 3 }, { panels: 2 }, { panels: 3, text: 'Wait, what is...' }]), 'open_ending')).toMatchObject({ title: 'Give the story one last beat', cost: 'chat' });
    expect(find(book([{ panels: 3 }, { panels: 2 }, { panels: 3, hook: 'A shadow at the door.' }]), 'open_ending')!.why).toContain('something about to happen');
    expect(find(book([{ panels: 3 }, { panels: 2 }, { panels: 3, text: ['Wait, what is...', 'To be continued'] }]), 'open_ending')).toBeUndefined();
    expect(find(book([{ panels: 3 }, { panels: 2 }, { panels: 3 }]), 'open_ending')).toBeUndefined();
  });

  it('a long book with no quiet page: the lightest middle page gets two pictures', () => {
    const doc = book(Array.from({ length: 9 }, (_, i): PageSpec => ({ panels: 3 + (i % 2), text: i === 5 ? 'Go.' : 'Hold on to the rope.' })));
    const idea = find(doc, 'no_quiet_page')!;
    expect(idea.title).toBe('Let page 6 breathe');
    expect(made(doc, idea).pages[5].panels).toHaveLength(2);
  });

  it('is the same every time, best first, and one idea for a page and for a young creator', () => {
    const same = ROWS[3][0];
    const doc = book([...Array.from({ length: 6 }, (): PageSpec => ({ panels: 3, layout: same, shot: () => 'medium' })), { panels: 3, layout: same, text: 'But then...' }]);
    const all = pageDoctor(doc, opts());
    expect(all.length).toBeGreaterThan(3);
    expect(all.map((i) => i.score)).toEqual([...all.map((i) => i.score)].sort((a, b) => b - a));
    expect(pageDoctor(doc, opts()).map((i) => i.id)).toEqual(all.map((i) => i.id));
    const shown = ideasFor(doc, opts());
    expect(shown).toHaveLength(3);
    expect(new Set(shown.map((i) => i.id.split(':')[1])).size).toBe(3);
    for (const i of all) expect(IDEA_TITLE_RE.test(i.title), i.title).toBe(true);
    expect(ideasFor(doc, opts(), 'young')).toHaveLength(1);
  });

  it('beside a plan card it leaves out what that card says itself: the pages too full for their words', () => {
    const long = 'We have to get across the harbor before the light goes out, and nobody here has ever sailed in weather like this before tonight.';
    const doc = book([{ panels: 3 }, { panels: 4, text: [long, long] }, { panels: 2, text: 'But then...' }]);
    expect(ideasFor(doc, opts()).map((i) => i.kind)).toContain('crowded_words');
    const beside = ideasFor(doc, opts(), undefined, PLAN_CARD_SAYS).map((i) => i.kind);
    expect(beside).not.toContain('crowded_words');
    expect(beside).toContain('open_ending');
  });

  it('an idea on a drawn page says it costs a drawing, and a page still to draw is preferred', () => {
    const same = ROWS[3][0];
    const doc = book([{ panels: 3, layout: same }, { panels: 3, layout: same }, { panels: 3, layout: same }, { panels: 3, layout: same }, { panels: 2 }]);
    const drawnTwo = { ...doc, pages: doc.pages.map((p) => (p.n === 2 ? { ...p, render: { ...emptyRender(), status: 'ready', asset: { path: 'a.webp' } } } : p)) } as unknown as ComicDoc;
    expect(find(drawnTwo, 'same_layout')).toMatchObject({ id: 'same_layout:pg_3', cost: 'free' });
    const both = { ...drawnTwo, pages: drawnTwo.pages.map((p) => (p.n === 3 ? { ...p, render: { ...emptyRender(), status: 'ready', asset: { path: 'b.webp' } } } : p)) } as unknown as ComicDoc;
    expect(find(both, 'same_layout')).toMatchObject({ cost: 'drawing' });
  });

  it('Not now keeps an idea away until its pages change', () => {
    const doc = book([{ panels: 3 }, { panels: 2 }, { panels: 3, text: 'Wait, what is...' }]);
    const idea = find(doc, 'open_ending')!;
    const quiet = { ...doc, settings: { ...doc.settings, notes: { snoozed: { [ideaNoteKey(idea)]: ideaNoteHash(idea) } } } } as ComicDoc;
    expect(find(quiet, 'open_ending')).toBeUndefined();
    const changed = applyOps(quiet, [{ op: 'panel', pageId: 'pg_3', id: 'pn_3_1', patch: { action: 'The door opens.' } }]);
    expect(find(changed, 'open_ending')).toBeDefined();
  });

  it('its card survives being stored', () => {
    const doc = book([{ panels: 3 }, { panels: 2 }, { panels: 3 }, { panels: 3 }, { panels: 3, beat: 'climax' }, { panels: 2, text: 'And then...' }]);
    const card = ideasCard('card_1', ideasFor(doc, opts()))!;
    expect(normalizeIdeasCard(JSON.parse(JSON.stringify(card)))).toEqual(card);
    expect(ideasCard('card_1', [])).toBeNull();
  });
});

describe('climaxPage', () => {
  it('is the page planned as one, else four fifths of the way in', () => {
    expect(climaxPage(book([{ panels: 3 }, { panels: 3, beat: 'climax' }, { panels: 3 }, { panels: 3 }]))!.n).toBe(2);
    expect(climaxPage(book(Array.from({ length: 10 }, () => ({ panels: 3 }))))!.n).toBe(8);
    expect(climaxPage(book([{ panels: 3 }, { panels: 3 }]))).toBeUndefined();
  });
});

describe('asking for ideas', () => {
  it('reads the ways people ask, and not an ordinary request', () => {
    for (const say of ['what would you change?', 'What should I improve?', 'any ideas?', 'what do you think?', 'what do you think of page 2?'.replace('page 2', 'the plan'), 'give me some feedback', "what's missing?", 'how can we make it better?', 'your thoughts?']) expect(IDEAS_ASK_RE.test(say), say).toBe(true);
    for (const say of ['change the ending', 'make page 2 funnier', 'I think she should be older', 'I have an idea for a comic', 'draw page 1']) expect(IDEAS_ASK_RE.test(say), say).toBe(false);
  });
});
