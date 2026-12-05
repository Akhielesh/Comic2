import { beforeEach, describe, expect, it, vi } from 'vitest';
import { originalLook, pendingOriginalLook, rememberOriginalLook, withLookBrief } from './originalLooks';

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
