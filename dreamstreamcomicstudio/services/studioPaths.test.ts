// ios2-media: Studio paths (docs/ios/README.md § 3.5): every path, the malformed ones, and the hold across sign-in.
import { afterEach, describe, expect, it } from 'vitest';
import { STUDIO_PATH_KEY, holdStudioPath, parseStudioPath, takeHeldStudioPath, withoutSeeds } from './studioPaths';
import { newComicIdea, presetBrief, starterWords } from './studioPathSeed';
import { premiereTaskOf } from '../components/comicstudio/home/workspaceTaskTarget';
import { PREMIERE_SINCE } from '../shared/comic/finish';

const at = (search: string, hash = '', pathname = '/') => parseStudioPath({ pathname, search, hash });
const ID = '0f8e1a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b';

afterEach(() => sessionStorage.clear());

describe('parseStudioPath', () => {
  it('New comic with an idea (fragment only), a starter and a preset', () => {
    expect(at('?view=dashboard', '#idea=A%20lighthouse%20keeper%27s%20letter')).toEqual({ newComic: { idea: "A lighthouse keeper's letter" }, task: null });
    expect(at('?view=dashboard&starter=paper-boat')).toEqual({ newComic: { starter: 'paper-boat' }, task: null });
    expect(at('?view=dashboard&starter=last-tram&preset=noir-ink')).toEqual({ newComic: { starter: 'last-tram', preset: 'noir-ink' }, task: null });
  });

  it('a comic’s step, every task including the premiere', () => {
    for (const task of ['conversation', 'share', 'bench', 'story', 'pages', 'cast', 'style', 'languages', 'read', 'premiere']) {
      expect(at(`?view=studio&id=${ID}&task=${task}`).task).toEqual({ id: ID, task });
    }
    expect(at(`?view=comicstudio&id=${ID}&task=pages`).task).toEqual({ id: ID, task: 'pages' });
  });

  it('malformed or unknown parts are dropped: the plain studio or the plain New comic', () => {
    expect(at('?view=dashboard&idea=in%20the%20query')).toEqual({ newComic: null, task: null });
    expect(at('?view=dashboard&starter=nope&preset=Not%20An%20Id')).toEqual({ newComic: null, task: null });
    expect(at('?view=dashboard', `#idea=${'x'.repeat(4001)}`).newComic).toBeNull();
    expect(at('?view=dashboard', '#idea=%20%20').newComic).toBeNull();
    expect(at('?view=dashboard', '#idea=hi%E2%80%AEthere%00').newComic).toEqual({ idea: 'hithere' });
    expect(at(`?view=studio&id=${ID}&task=publish`).task).toBeNull();
    expect(at('?view=studio&task=pages').task).toBeNull();
    expect(at('?view=gallery&starter=paper-boat')).toEqual({ newComic: null, task: null });
    expect(at('?view=dashboard&starter=paper-boat', '', '/c/DSOriginalFox0001')).toEqual({ newComic: null, task: null });
  });
});

describe('withoutSeeds', () => {
  it('takes the idea, starter and preset out of the address and keeps the rest', () => {
    expect(withoutSeeds('https://comics.example/?view=dashboard&starter=paper-boat&preset=noir-ink&look=X#idea=hi')).toBe('/?view=dashboard&look=X');
    expect(withoutSeeds('https://comics.example/?view=dashboard#idea=hi&p=2')).toBe('/?view=dashboard#p=2');
    expect(withoutSeeds('https://comics.example/?view=dashboard')).toBeNull();
    expect(withoutSeeds('https://comics.example/c/slug?preset=noir-ink')).toBeNull();
  });
});

describe('the hold across sign-in', () => {
  it('signed out, the path waits in this tab, re-checked and taken once', () => {
    holdStudioPath({ newComic: { idea: 'A fox', starter: 'paper-boat' }, task: { id: ID, task: 'premiere' } }, 1_000);
    expect(takeHeldStudioPath(2_000)).toEqual({ newComic: { idea: 'A fox', starter: 'paper-boat' }, task: { id: ID, task: 'premiere' } });
    expect(takeHeldStudioPath(2_000)).toEqual({ newComic: null, task: null });
  });

  it('a stale or tampered hold is dropped', () => {
    holdStudioPath({ newComic: { idea: 'A fox' }, task: null }, 0);
    expect(takeHeldStudioPath(31 * 60_000)).toEqual({ newComic: null, task: null });
    sessionStorage.setItem(STUDIO_PATH_KEY, JSON.stringify({ at: 5, newComic: { starter: 'nope', preset: '<b>' }, task: { id: ID, task: 'publish' } }));
    expect(takeHeldStudioPath(10)).toEqual({ newComic: null, task: null });
    sessionStorage.setItem(STUDIO_PATH_KEY, '{not json');
    expect(takeHeldStudioPath(10)).toEqual({ newComic: null, task: null });
  });

  it('nothing to hold writes nothing', () => {
    holdStudioPath({ newComic: null, task: null });
    expect(sessionStorage.getItem(STUDIO_PATH_KEY)).toBeNull();
  });
});

describe('New comic’s words for a path', () => {
  it('the idea, then the starter, then the preset’s art direction line', () => {
    expect(starterWords('paper-boat')).toMatch(/paper boat/);
    expect(starterWords('last-tram')).toMatch(/night tram/);
    expect(presetBrief('noir-ink')).toMatch(/^Art direction: /);
    expect(presetBrief('handmade')).toBeUndefined();
    const idea = newComicIdea({ idea: 'A fox who paints', starter: 'paper-boat', preset: 'noir-ink' });
    expect(idea?.startsWith('A fox who paints\n\n')).toBe(true);
    expect(idea).toContain(starterWords('paper-boat'));
    expect(idea?.split('\n').filter((line) => line.startsWith('Art direction:'))).toHaveLength(1);
  });

  it('a preset the studio does not know adds nothing; nothing known is no words', () => {
    expect(newComicIdea({ preset: 'no-such-look' })).toBeNull();
    expect(newComicIdea({ idea: 'Robots', preset: 'no-such-look' })).toBe('Robots');
  });
});

describe('the premiere task', () => {
  const drawn = { status: 'ready', asset: { at: PREMIERE_SINCE + 1000 } };
  it('due when finished and never premiered; again when premiered; null when not finished or handmade', () => {
    expect(premiereTaskOf({ pages: [{ id: 'p1', render: drawn }], book: {} } as never)).toBe('due');
    expect(premiereTaskOf({ pages: [{ id: 'p1', render: drawn }], book: { premieredAt: 1 } } as never)).toBe('again');
    expect(premiereTaskOf({ pages: [{ id: 'p1', render: { status: 'queued' } }], book: { premieredAt: 1 } } as never)).toBeNull();
    expect(premiereTaskOf({ pages: [], book: {} } as never)).toBeNull();
    expect(premiereTaskOf({ pages: [{ id: 'p1', render: drawn }], book: { premieredAt: 1 }, handmade: {} } as never)).toBeNull();
  });
});
