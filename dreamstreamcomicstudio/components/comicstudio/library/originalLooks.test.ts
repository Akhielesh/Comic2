import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LOOK_ACTIONS, createStyleSource, libraryPicksFrom, lookActionHrefs, lookBriefOf, lookStyleSource, originalDesign, originalLook, pendingOriginalLook, pendingOriginalPick, pendingUseLook, publishedOriginalKey, rememberOriginalLook, withLibraryPick, withLookBrief } from './originalLooks';
import { draftDesignOf, draftLayoutOf } from '../../../shared/comic/composition/draftLines';
import { ORIGINAL_DESIGNS } from '../../../shared/comic/composition/originalDesigns';

beforeEach(() => sessionStorage.clear());

describe('the library look selected before sign-in', () => {
  it('restores a public format in the same tab and consumes it only once', () => {
    rememberOriginalLook('DSOriginalMarg001');
    expect(pendingOriginalLook()).toBe('DSOriginalMarg001');
    expect(originalLook(pendingOriginalLook()!)?.brief).toContain('30-page manga, portrait, right to left');
    rememberOriginalLook();
    expect(pendingOriginalLook()).toBeUndefined();
  });

  it('opens the allowlisted fresh-device confirmation with empty session storage', () => {
    window.history.replaceState({}, '', '/?view=dashboard&look=DSOriginalWest001');
    try {
      expect(pendingOriginalLook()).toBe('DSOriginalWest001');
      window.history.replaceState({}, '', '/?view=dashboard&look=unrecognized');
      expect(pendingOriginalLook()).toBeUndefined();
    } finally {
      window.history.replaceState({}, '', '/');
    }
  });

  it('drops a previously stored or directly requested look when an edition is held', () => {
    const held = 'DSOriginalBubl001';
    sessionStorage.setItem('comicstudio.library-look.v1', JSON.stringify({ slug: held, at: Date.now() }));
    window.history.replaceState({}, '', '/?view=dashboard&look=' + held);
    try {
      expect(pendingOriginalLook()).toBeUndefined();
      expect(sessionStorage.getItem('comicstudio.library-look.v1')).toBeNull();
      expect(originalLook(held)).toBeUndefined();
      expect(originalLook('DSOriginalHats001')?.brief).toContain('15-page comic, portrait, left to right');
    } finally {
      window.history.replaceState({}, '', '/');
    }
  });

  it('expires old selections and refuses arbitrary or unavailable editions', () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(100_000);
    try {
      rememberOriginalLook('DSOriginalBird001');
      clock.mockReturnValue(100_000 + 31 * 60_000);
      expect(pendingOriginalLook()).toBeUndefined();
      for (const invalid of ['DSOriginalTide001', 'https://example.org', 'somebody’s private story']) {
        rememberOriginalLook(invalid);
        expect(pendingOriginalLook()).toBeUndefined();
      }
    } finally {
      clock.mockRestore();
    }
  });
});

describe('withLookBrief: "Start a comic like this" writes its lines into the idea', () => {
  const harbor = originalLook('DSOriginalWest001')!.brief;
  const manga = originalLook('DSOriginalMarg001')!.brief;

  it('adds the look after the person\'s own idea, after a blank line', () => {
    expect(withLookBrief('My mother drove a train.', harbor)).toBe(`My mother drove a train.\n\n${harbor}`);
    expect(withLookBrief('', harbor)).toBe(harbor);
    expect(withLookBrief('A lighthouse keeper.\n\n\n', harbor)).toBe(`A lighthouse keeper.\n\n${harbor}`);
  });

  it('a second look replaces the first look\'s Format and Art direction lines instead of stacking another pair', () => {
    const first = withLookBrief('A lighthouse keeper finds a map.', harbor);
    const second = withLookBrief(first, manga);
    expect(second).toBe(`A lighthouse keeper finds a map.\n\n${manga}`);
    expect(second.match(/^Format:/gm)).toHaveLength(1);
    expect(second.match(/^Art direction:/gm)).toHaveLength(1);
  });

  it('applying the same look again changes nothing', () => {
    const once = withLookBrief('A lighthouse keeper finds a map.', manga);
    expect(withLookBrief(once, manga)).toBe(once);
  });

  it('works by line label, so a later look\'s Look, Layout, Design or Page shape lines replace theirs the same way', () => {
    const idea = 'Two foxes run a bakery.\nlayout: four panels a page\n\nPage shape: square\nThey argue about bread.';
    const brief = 'Layout: one splash page, then three tiers\nPage shape: landscape\nLook: warm gouache';
    expect(withLookBrief(idea, brief)).toBe(`Two foxes run a bakery.\n\nThey argue about bread.\n\n${brief}`);
  });

  it('keeps every line of the person\'s own story, including ones with a colon that the brief does not name', () => {
    const idea = 'Chapter 1: the storm\nMira says: "Hold the rope!"\nFormat: 12-page comic, portrait, left to right.';
    expect(withLookBrief(idea, harbor)).toBe(`Chapter 1: the storm\nMira says: "Hold the rope!"\n\n${harbor}`);
  });

  it('a brief with no labelled lines is added once', () => {
    const plain = 'Use a landscape woodcut format.';
    const once = withLookBrief('My train story.', plain);
    expect(once).toBe(`My train story.\n\n${plain}`);
    expect(withLookBrief(once, plain)).toBe(once);
    expect(withLookBrief('My train story.', '  ')).toBe('My train story.');
  });
});

describe('the look actions an End card links to (STY-5)', () => {
  it('Start a comic like this opens New comic led by the look; Use this look opens the Library sheet', () => {
    expect(lookActionHrefs('DSOriginalWest001')).toEqual({ start: '/?view=dashboard&look=DSOriginalWest001', use: '/?view=gallery&uselook=DSOriginalWest001', design: '/?view=dashboard&design=DSOriginalWest001' });
    expect(lookActionHrefs('a b&c')).toEqual({ start: '/?view=dashboard&look=a%20b%26c', use: '/?view=gallery&uselook=a%20b%26c', design: '/?view=dashboard&design=a%20b%26c' });
    expect(LOOK_ACTIONS.useLabel('West of the Glass Hills')).toBe('Use the look of West of the Glass Hills');
    expect(LOOK_ACTIONS.startLabel('West of the Glass Hills')).toBe('Start a comic like West of the Glass Hills');
  });

  it('reads ?uselook once, removes it from the address, and refuses a held or unknown book', () => {
    try {
      window.history.replaceState({ keep: 1 }, '', '/?view=gallery&uselook=DSOriginalWest001');
      expect(pendingUseLook()).toBe('DSOriginalWest001');
      expect(window.location.search).toBe('?view=gallery');
      expect(window.history.state).toEqual({ keep: 1 });
      expect(pendingUseLook()).toBeUndefined();
      for (const slug of ['DSOriginalTide001', 'DSOriginalBubl001', 'nope']) {
        window.history.replaceState({}, '', `/?view=gallery&uselook=${slug}`);
        expect(pendingUseLook(), slug).toBeUndefined();
        expect(window.location.search).toBe('?view=gallery');
      }
    } finally {
      window.history.replaceState({}, '', '/');
    }
  });
});

describe('lookStyleSource: Start a comic like this carries the real look while the idea still asks for it (STY-5)', () => {
  const west = originalLook('DSOriginalWest001')!.brief;

  it('names the published Original by its key', () => {
    expect(publishedOriginalKey('DSOriginalWest001')).toBe('glass-hills');
    expect(publishedOriginalKey('DSOriginalTide001')).toBeUndefined();
    expect(publishedOriginalKey('nope')).toBeUndefined();
    expect(lookStyleSource('DSOriginalWest001', withLookBrief('Two riders cross the hills.', west))).toEqual({ kind: 'original', key: 'glass-hills' });
  });

  it('is left out when the person removed the look\'s Art direction line, or wrote another', () => {
    const idea = withLookBrief('Two riders cross the hills.', west);
    const without = idea.split('\n').filter((line) => !line.startsWith('Art direction:')).join('\n');
    expect(lookStyleSource('DSOriginalWest001', without)).toBeUndefined();
    expect(lookStyleSource('DSOriginalWest001', `${without}\nArt direction: watercolour.`)).toBeUndefined();
    expect(lookStyleSource('DSOriginalWest001', '')).toBeUndefined();
    expect(lookStyleSource(undefined, idea)).toBeUndefined();
    // A held edition never travels, whatever the idea says.
    expect(lookStyleSource('DSOriginalTide001', idea)).toBeUndefined();
  });

  it('createStyleSource: the Full form and Make my comic both carry it; a handmade book or their own drawings do not', () => {
    const idea = withLookBrief('Two riders cross the hills.', west);
    const look = { kind: 'original', key: 'glass-hills' };
    expect(createStyleSource('DSOriginalWest001', idea)).toEqual(look);
    expect(createStyleSource('DSOriginalWest001', idea, undefined, 3)).toEqual(look);
    expect(createStyleSource('DSOriginalWest001', idea, 'simple')).toEqual(look);
    expect(createStyleSource('DSOriginalWest001', idea, 'simple', 0)).toEqual(look);
    // Make my comic with drawings of their own: those lead its look ("Like your drawing").
    expect(createStyleSource('DSOriginalWest001', idea, 'simple', 2)).toBeUndefined();
    expect(createStyleSource('DSOriginalWest001', idea, 'handmade')).toBeUndefined();
    expect(createStyleSource(undefined, idea, 'simple')).toBeUndefined();
  });
});

describe('Use this page design (LAY-5)', () => {
  it('writes the format line and the Design, Layout and Page shape lines: ids and page shapes only', () => {
    const west = originalDesign('DSOriginalWest001')!;
    // The lines name the book's own design: its title, family and page shape in the one catalog (originalDesigns.ts).
    expect(ORIGINAL_DESIGNS['glass-hills'].title).toBe('West of the Glass Hills');
    expect(ORIGINAL_DESIGNS['glass-hills']).toMatchObject({ family: 'cinematic', aspect: '16:9' });
    expect(west.brief.split('\n')).toEqual([originalLook('DSOriginalWest001')!.brief.split('\n')[0], 'Design: glass-hills', 'Layout: cinematic', 'Page shape: 16:9']);
    expect(draftDesignOf(west.brief)).toBe('glass-hills');
    expect(draftLayoutOf(west.brief)).toEqual({ layoutFamily: 'cinematic', pageAspect: '16:9' });
    expect(originalDesign('DSOriginalFox0001')?.brief).toContain('Design: fox\nLayout: quiet\nPage shape: 2:3');
    for (const held of ['DSOriginalTide001', 'DSOriginalBubl001', 'nope']) expect(originalDesign(held)).toBeUndefined();
  });

  it('replaces the look brief\'s Format, Layout and Page shape lines (one of each) and keeps its Art direction', () => {
    const look = originalLook('DSOriginalWest001')!.brief;
    const design = originalDesign('DSOriginalWest001')!.brief;
    const idea = withLookBrief(withLookBrief('A ranger and her map.', look), design);
    for (const label of ['Format:', 'Layout:', 'Page shape:', 'Design:']) expect(idea.split('\n').filter((l) => l.startsWith(label))).toHaveLength(1);
    expect(idea).toContain('Art direction:');
    expect(idea).toContain('Page shape: 16:9');
    expect(withLookBrief(idea, design)).toBe(idea);
  });

  it('crosses to New comic by `design=` or this tab, as the design pick; the look stays the look', () => {
    window.history.replaceState(null, '', '/?view=dashboard&design=DSOriginalWest001');
    expect(pendingOriginalPick()).toEqual({ slug: 'DSOriginalWest001', kind: 'design' });
    expect(pendingOriginalLook()).toBeUndefined();
    window.history.replaceState(null, '', '/');
    rememberOriginalLook('DSOriginalWest001', 'design');
    expect(pendingOriginalPick()).toEqual({ slug: 'DSOriginalWest001', kind: 'design' });
    rememberOriginalLook('DSOriginalWest001');
    expect(pendingOriginalPick()).toEqual({ slug: 'DSOriginalWest001', kind: 'look' });
    rememberOriginalLook();
    expect(pendingOriginalPick()).toBeUndefined();
  });

  it("a page design picked after a look keeps the look: the comic still starts in it, even from another book", () => {
    // "Start a comic like this" on West of the Glass Hills, then "Use this page design" on The Fox (as App holds it).
    let picks = libraryPicksFrom({ slug: 'DSOriginalWest001', kind: 'look' });
    let idea = withLookBrief('Two riders cross the hills.', lookBriefOf(picks.pick!.slug, picks.pick!.kind)!);
    picks = withLibraryPick(picks, { slug: 'DSOriginalFox0001', kind: 'design' });
    expect(picks).toEqual({ pick: { slug: 'DSOriginalFox0001', kind: 'design' }, lookSlug: 'DSOriginalWest001' });
    idea = withLookBrief(idea, lookBriefOf(picks.pick!.slug, picks.pick!.kind)!);
    expect(idea).toContain('Design: fox');
    expect(createStyleSource(picks.lookSlug, idea)).toEqual({ kind: 'original', key: 'glass-hills' });
    // A new look replaces it; a design alone (or from an End card link) starts with no look of a book.
    expect(withLibraryPick(picks, { slug: 'DSOriginalFox0001', kind: 'look' })).toEqual({ pick: { slug: 'DSOriginalFox0001', kind: 'look' }, lookSlug: 'DSOriginalFox0001' });
    expect(libraryPicksFrom({ slug: 'DSOriginalFox0001', kind: 'design' })).toEqual({ pick: { slug: 'DSOriginalFox0001', kind: 'design' }, lookSlug: undefined });
    expect(libraryPicksFrom(undefined)).toEqual({});
  });

  it('names the button by the book', () => {
    expect(LOOK_ACTIONS.design).toBe('Use this page design');
    expect(LOOK_ACTIONS.designLabel('Four Letters and a Hat Shop')).toBe("Use Four Letters and a Hat Shop's page design");
    expect(LOOK_ACTIONS.designLabel('The Harbor That Listened')).toBe("Use Harbor That Listened's page design");
  });
});
