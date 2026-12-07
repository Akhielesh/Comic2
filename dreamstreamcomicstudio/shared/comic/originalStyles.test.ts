// The Studio Originals as looks (STY-5; style-from-drawings.md § Studio Originals as looks): the nine kits are the
// publishable books only, each with 2-3 crops in bounds and large enough, words that describe the medium and never a
// maker, and the generated numbers beside them; the title exemption and the look a comic carries. The pages themselves
// are checked against the data file by server/src/comic/originals/kits.server.test.ts.
import { describe, expect, it } from 'vitest';
import type { StyleOriginalLook, TraitAxis } from './doc';
import { ORIGINAL_SLUGS, PUBLISHABLE_ORIGINAL_KEYS } from './originals';
import { HELD_TITLES, KIT_CROP_MIN_PX, KIT_KEYS, ORIGINAL_STYLE_KITS, isKitKey, kitForSlug, kitOf, kitTitleIn, kitTraitId, originalLookOf, withoutKitTitles } from './originalStyles';
import { ORIGINAL_STYLE_DATA } from './originalStyles.data';
import { STYLE_MEASURES } from './style/fingerprint';
import { AGE_PERSON_RE, TRAIT_AXES, bannedWords, hasProperNoun } from './style/traits';

const kits = KIT_KEYS.map((k) => ORIGINAL_STYLE_KITS[k]);

describe('the kits', () => {
  it('are the nine publishable books, never Tide or Bubble', () => {
    expect([...KIT_KEYS].sort()).toEqual([...PUBLISHABLE_ORIGINAL_KEYS].sort());
    expect(Object.keys(ORIGINAL_STYLE_DATA).sort()).toEqual([...PUBLISHABLE_ORIGINAL_KEYS].sort());
    for (const held of ['tide', 'bubble']) {
      expect(isKitKey(held), held).toBe(false);
      expect(kitOf(held)).toBeUndefined();
      expect(kitForSlug(ORIGINAL_SLUGS[held as 'tide' | 'bubble'])).toBeUndefined();
    }
    expect(kitForSlug(ORIGINAL_SLUGS['glass-hills'])?.title).toBe('West of the Glass Hills');
    expect(kitForSlug('DSOriginalNope001')).toBeUndefined();
    expect(isKitKey('constructor')).toBe(false);
  });

  it.each(kits.map((k) => [k.key, k] as const))('%s: 2-3 crops in bounds, each at least 480 px on its long side, from hashed pages', (_key, kit) => {
    expect(kit.crops.length).toBeGreaterThanOrEqual(2);
    expect(kit.crops.length).toBeLessThanOrEqual(3);
    const data = ORIGINAL_STYLE_DATA[kit.key];
    expect(data.crops).toHaveLength(kit.crops.length);
    for (const crop of kit.crops) {
      const [x, y, w, h] = crop.box;
      expect(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 1000 && y + h <= 1000, `${kit.key} p${crop.page} ${crop.box}`).toBe(true);
      expect(Math.max(crop.w, crop.h), `${kit.key} p${crop.page}`).toBeGreaterThanOrEqual(KIT_CROP_MIN_PX);
      expect(crop.sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(crop.sha256).toBe(data.pages[crop.page]);
      expect(['setting', 'prop', 'texture']).toContain(crop.what);
      // The alt text names the trait it shows ("Texture: cut paper"), never a character.
      expect(crop.alt).toMatch(/^(Setting|Prop|Texture): \S/);
      for (const m of STYLE_MEASURES) expect(Number.isFinite(crop.fp[m]), `${kit.key} ${m}`).toBe(true);
    }
    // Two crops of one page are fine; the same box twice is not.
    expect(new Set(kit.crops.map((c) => `${c.page}:${c.box.join(',')}`)).size).toBe(kit.crops.length);
    expect(kit.thumb).toBe(`/assets/original-looks/${kit.key}.webp`);
    // A black-and-white book measures no colours (greys are not a palette); every other kit has some.
    if (kit.profile.colour !== 'bw') expect(kit.profile.palette.length).toBeGreaterThan(0);
    expect(kit.profile.palette.length).toBeLessThanOrEqual(8);
    for (const hex of kit.profile.palette) expect(hex).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it.each(kits.map((k) => [k.key, k] as const))('%s: words describe the medium, never a maker, an age or a person', (_key, kit) => {
    const p = kit.profile;
    const words = [p.summary, ...p.never, ...p.traits.flatMap((t) => [t.value, ...t.alts]), ...kit.crops.map((c) => c.alt)];
    for (const w of words) {
      expect(bannedWords(w), w).toEqual([]);
      expect(AGE_PERSON_RE.test(w), w).toBe(false);
    }
    // What the read would write: no proper noun in a trait (the title lives only in `title`).
    for (const t of p.traits) for (const w of [t.value, ...t.alts]) expect(hasProperNoun(w), w).toBe(false);
    expect(p.summary.length).toBeLessThanOrEqual(200);
    // One trait per axis at most, each a known axis with 1-3 alternatives.
    const axes = p.traits.map((t) => t.axis);
    expect(new Set(axes).size).toBe(axes.length);
    for (const t of p.traits) {
      expect(TRAIT_AXES).toContain(t.axis);
      expect(t.alts.length).toBeGreaterThanOrEqual(1);
      expect(t.alts.length).toBeLessThanOrEqual(3);
    }
    // The rows a mix takes from the Original by default are described (texture where the book has one to name).
    expect(axes).toEqual(expect.arrayContaining(['colour', 'fill']));
  });
});

describe('the title exemption (one rule; LAY-5 reuses it)', () => {
  it('finds each published title and its short forms; Tide and Bubble are held', () => {
    for (const kit of kits) expect(kitTitleIn(`in the style of ${kit.title}`), kit.title).toEqual({ key: kit.key });
    expect(kitTitleIn('like Harbor please')).toEqual({ key: 'harbor' });
    expect(kitTitleIn('make it look like the night garden atlas')).toEqual({ key: 'night-atlas' });
    expect(kitTitleIn('West of the Glass Hills, but brighter')).toEqual({ key: 'glass-hills' });
    expect(kitTitleIn('the Hat Shop look')).toEqual({ key: 'hat-shop' });
    expect(kitTitleIn('When the Tide Clock Stopped')).toEqual({ key: 'tide', held: true });
    expect(kitTitleIn('like Unsent Bubble')).toEqual({ key: 'bubble', held: true });
    expect(HELD_TITLES.tide.closest).toBe('harbor');
    expect(HELD_TITLES.bubble.closest).toBe('hat-shop');
  });

  it('an ordinary word stays a word: a harbor, a hat shop, a margin', () => {
    for (const plain of ['a boat in the harbor at dawn', 'a little hat shop on the corner', 'notes in the margin', 'a parrot', 'an atlas of stars']) {
      expect(kitTitleIn(plain), plain).toBeUndefined();
    }
  });

  it('a short form names the book only beside words that ask for a look; a name of their own stays theirs', () => {
    for (const own of ['Harbor Dusk', 'Hat Shop Pastels', 'soft pastel glass hills at dusk', 'a diner, table nine by the window', 'a tide clock on the wall', 'the last orchard of the season', 'an unsent bubble of text']) {
      expect(kitTitleIn(own), own).toBeUndefined();
    }
    expect(kitTitleIn('inspired by Table Nine')).toEqual({ key: 'table-nine' });
    expect(kitTitleIn('the look of the Glass Hills, softer')).toEqual({ key: 'glass-hills' });
    expect(kitTitleIn("Harbor's style for the cover")).toEqual({ key: 'harbor' });
    expect(kitTitleIn('à la Seventh Parrot')).toEqual({ key: 'parrots' });
    expect(kitTitleIn('like the tide clock one')).toEqual({ key: 'tide', held: true });
    expect(kitTitleIn('Pip and the Unsent Bubble')).toEqual({ key: 'bubble', held: true });
    // The full title needs no cue, in any case.
    expect(kitTitleIn('a cover for the harbor that listened')).toEqual({ key: 'harbor' });
    expect(withoutKitTitles('Harbor Dusk, soft gouache')).toBe('Harbor Dusk, soft gouache');
  });

  it('takes the titles out (with a "the" before them), leaving the rest for the artist and brand check', () => {
    expect(withoutKitTitles('in the style of The Night Garden Atlas').trim()).toBe('in the style of');
    expect(withoutKitTitles('in the style of West of the Glass Hills with soft edges')).not.toMatch(/Glass|West/);
    expect(withoutKitTitles('like Harbor, drawn like Disney')).toContain('Disney');
    expect(withoutKitTitles('a harbor scene')).toBe('a harbor scene');
  });
});

describe('the look a comic carries', () => {
  const kit = ORIGINAL_STYLE_KITS.harbor;

  it('is the kit as traits tagged Original, with stable ids, the centre and the crop prints', () => {
    const look = originalLookOf(kit);
    expect(look).toMatchObject({ key: 'harbor', title: 'The Harbor That Listened', medium: kit.profile.medium, finish: kit.profile.finish, colour: kit.profile.colour });
    expect(look.traits.map((t) => t.id)).toEqual(kit.profile.traits.map((t) => kitTraitId('harbor', t.axis)));
    expect(look.traits.every((t) => t.from === 'original' && t.conf === 1)).toBe(true);
    expect(look.fps).toHaveLength(kit.crops.length);
    for (const m of STYLE_MEASURES) expect(look.centre[m]).toBe(kit.fp[m]);
    expect(look.mix).toBeUndefined();
    expect(look.mixedAt).toBeUndefined();
  });

  it('keeps what the person did to the same kit (a pick, their words, Not this, the mix), and nothing from another kit', () => {
    const first = originalLookOf(kit);
    const axis: TraitAxis = first.traits[0].axis;
    const edited: StyleOriginalLook = {
      ...first,
      traits: first.traits.map((t, i) => (i === 0 ? { ...t, choice: 0, custom: 'soft grey washes' } : i === 1 ? { ...t, off: true } : t)),
      mix: { [axis]: 'samples' },
      mixedAt: 5
    };
    const again = originalLookOf(kit, edited);
    expect(again.traits[0]).toMatchObject({ choice: 0, custom: 'soft grey washes' });
    expect(again.traits[1].off).toBe(true);
    expect(again.mix).toEqual({ [axis]: 'samples' });
    expect(again.mixedAt).toBe(5);
    const other = originalLookOf(ORIGINAL_STYLE_KITS.fox, edited);
    expect(other.traits.some((t) => t.custom || t.off || t.choice !== undefined)).toBe(false);
    expect(other.mix).toBeUndefined();
    expect(other.mixedAt).toBeUndefined();
  });
});
