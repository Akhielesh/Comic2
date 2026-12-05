import { describe, expect, it } from 'vitest';
import { createEmptyDoc, type ComicDoc } from '../../../shared/comic/doc.js';
import { STYLE_PRESETS } from '../../../shared/comic/stylePresets.js';
import { pickDefaultPreset } from './jobs.js';
import { rankStylePresets } from './writer.js';

/**
 * The no-style fallback (ensureStyle → pickDefaultPreset, before PAID page renders) and the
 * writer's style fill-ins: the spot looks (Ink + one colour, Mono wash) are b/w art, so they lead
 * only a b/w-plus-accent brief and never a full-colour comic; bestFor tags match whole words.
 */
const docWith = (brief: Partial<ComicDoc['brief']>, colorMode: ComicDoc['format']['colorMode'] = 'color'): ComicDoc => {
  const doc = createEmptyDoc('style-fallback');
  doc.brief = { ...doc.brief, ...brief };
  doc.format = { ...doc.format, colorMode };
  return doc;
};

const SPOT_IDS = STYLE_PRESETS.filter((p) => p.tags.colour === 'spot').map((p) => p.id);

describe('pickDefaultPreset (the no-style render fallback)', () => {
  it('never picks a spot look for a colour comic', () => {
    expect(SPOT_IDS).toEqual(expect.arrayContaining(['ink-one-colour', 'mono-wash']));
    for (const genre of ['thriller', 'spy thriller', 'heist thriller', 'crime thriller', 'mystery', 'detective mystery', 'drama', 'literary drama']) {
      expect(SPOT_IDS, genre).not.toContain(pickDefaultPreset(docWith({ genre })).id);
    }
  });

  it('colour detective mystery is not Ink + one colour', () => {
    expect(pickDefaultPreset(docWith({ genre: 'detective mystery' })).id).not.toBe('ink-one-colour');
  });

  it('colour crime thriller → Noir ink', () => {
    expect(pickDefaultPreset(docWith({ genre: 'crime thriller' })).id).toBe('noir-ink');
  });

  // The fallback and the director's style card now share one ranker (rankPresets, KID-3). A plain "thriller" scored a
  // tie at the top here before (Modern heroic won it on catalogue order); the ranker's own fit gives Noir ink.
  it('colour thriller → Noir ink, as the director’s style card ranks it', () => {
    expect(pickDefaultPreset(docWith({ genre: 'thriller' })).id).toBe('noir-ink');
  });

  // Twenty synthetic grown-up briefs whose fallback look must not move with the one ranker (only tied picks could).
  it('keeps the look of twenty pinned grown-up briefs', () => {
    const pinned: Array<[Partial<ComicDoc['brief']>, ComicDoc['format']['colorMode'], Partial<ComicDoc['format']>, string]> = [
      [{ genre: 'crime thriller' }, 'color', {}, 'noir-ink'],
      [{ genre: 'mystery' }, 'color', {}, 'chalk-pastel'],
      [{ genre: 'drama' }, 'color', {}, 'graphic-novel-painterly'],
      [{ genre: 'literary drama' }, 'color', {}, 'graphic-novel-painterly'],
      [{ genre: 'historical drama' }, 'color', {}, 'graphic-novel-painterly'],
      [{ genre: 'war story', tone: 'historical' }, 'color', {}, 'graphic-novel-painterly'],
      [{ genre: 'horror' }, 'color', {}, 'graphic-novel-painterly'],
      [{ genre: 'superhero action' }, 'color', {}, 'modern-heroic'],
      [{ genre: 'sci-fi action' }, 'color', {}, 'modern-heroic'],
      [{ genre: 'romance' }, 'color', {}, 'webtoon-cel'],
      [{ genre: 'romance' }, 'color', { kind: 'webtoon' }, 'webtoon-cel'],
      [{ genre: 'slice of life' }, 'color', {}, 'webtoon-cel'],
      [{ genre: 'drama' }, 'color', { kind: 'manga' }, 'manga-screentone'],
      [{ genre: 'office humor' }, 'color', { kind: 'strip' }, 'cartoon-strip'],
      [{ genre: 'mythology' }, 'color', {}, 'dark-fantasy'],
      [{ genre: 'dystopia' }, 'color', {}, 'dieselpunk'],
      [{ genre: 'surreal' }, 'color', {}, 'surreal-dream'],
      [{ genre: 'parody' }, 'color', {}, 'retro-pop'],
      [{ genre: 'personal stories' }, 'color', {}, 'indie-risograph'],
      [{ genre: 'drama' }, 'bw', {}, 'manga-screentone']
    ];
    expect(pinned).toHaveLength(20);
    for (const [brief, colorMode, format, id] of pinned) {
      const doc = docWith(brief, colorMode);
      doc.format = { ...doc.format, ...format };
      expect(pickDefaultPreset(doc).id, JSON.stringify([brief, colorMode, format])).toBe(id);
    }
  });

  it('a young creator’s book passes its audience: kid looks, the audience deciding a tie', () => {
    const doc = docWith({ premise: 'A pirate parrot looking for gold' });
    expect(pickDefaultPreset(doc, 'kids').id).toBe('ligne-claire');
    expect(pickDefaultPreset(doc, 'littleKids').id).toBe('watercolor-storybook');
  });

  it('b/w crime noir with a splash of red → Ink + one colour', () => {
    expect(pickDefaultPreset(docWith({ genre: 'crime noir', notes: ['a splash of red'] }, 'bw')).id).toBe('ink-one-colour');
  });

  it("an 'Indiana …' premise never scores the 'indian' tag", () => {
    const indiana = docWith({ genre: 'drama', premise: 'An Indiana farm girl finds a door in the barn.' });
    const ohio = docWith({ genre: 'drama', premise: 'An Ohio farm girl finds a door in the barn.' });
    expect(pickDefaultPreset(indiana).id).toBe(pickDefaultPreset(ohio).id);
    expect(rankStylePresets(indiana).map((p) => p.id)).toEqual(rankStylePresets(ohio).map((p) => p.id));
  });

  // On these genres a substring match ('indiana' contains 'indian') lifts Indian miniature to the
  // top pick, so the paid page renders would be drawn in the wrong look (ST-4 #7(b)).
  it("an 'Indiana …' premise on a myth / sci-fi / fable brief picks what an 'Ohio …' one does", () => {
    for (const genre of ['mythology', 'sci-fi', 'fable']) {
      const a = pickDefaultPreset(docWith({ genre, premise: 'Indiana, 1931: a river town remembers its old gods.' })).id;
      const b = pickDefaultPreset(docWith({ genre, premise: 'Ohio, 1931: a river town remembers its old gods.' })).id;
      expect(a, genre).toBe(b);
      expect(a, genre).not.toBe('indian-miniature');
    }
  });
});

describe('rankStylePresets (the writer fill-ins)', () => {
  it('colour drama: no spot look in the top 3', () => {
    const top3 = rankStylePresets(docWith({ genre: 'drama' })).slice(0, 3).map((p) => p.id);
    for (const id of SPOT_IDS) expect(top3).not.toContain(id);
    // One ranker (rankPresets): the third pick was a tie at 0 the writer broke on catalogue order; the ranker's own
    // fit puts the drama-tagged Manga third.
    expect(top3).toEqual([
      'graphic-novel-painterly',
      'chalk-pastel',
      'manga-screentone'
    ]);
  });

  it('b/w crime noir with a splash of red leads with Ink + one colour', () => {
    expect(rankStylePresets(docWith({ genre: 'crime noir', notes: ['a splash of red'] }, 'bw'))[0].id).toBe('ink-one-colour');
  });

  it("an 'Indiana …' brief never scores Indian miniature's 'indian' tag", () => {
    const rank = (premise: string) => rankStylePresets(docWith({ genre: 'mythology', premise })).map((p) => p.id).indexOf('indian-miniature');
    expect(rank('Indiana, 1931: a river town remembers its old gods.')).toBe(rank('Ohio, 1931: a river town remembers its old gods.'));
  });
});
