// "Your drawings" model (style-from-drawings.md): what the tile, the nudge and the Pages line read, on synthetic comics.
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, type ComicDoc, type Page, type RefAsset } from '../../../shared/comic/doc';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities';
import { capFor } from '../../../shared/comic/refs';
import { getStylePreset } from '../../../shared/comic/stylePresets';
import { DRAWINGS_COPY, STYLE_OWNER, drawingsView, leadOps, libraryLookOf, nudgeDrawings, pageDrawingsCount, refNoun, removeLookOps, takeDrawingsOps } from './drawingsModel';

const ON = { ...DEFAULT_CAPS, styleSamples: true };
const OFF = { ...DEFAULT_CAPS, styleSamples: false };
const drawing = (path: string, extra: Partial<RefAsset> = {}): RefAsset => ({ path, source: 'upload', at: 1, w: 800, h: 800, photo: false, ...extra });
const comic = (edit: (d: ComicDoc) => void = () => undefined): ComicDoc => {
  const d = createEmptyDoc('c_drawings', 'The harbour cat', 1);
  edit(d);
  return d;
};
const readyPage = (refPaths: string[]): Pick<Page, 'render'> => ({ render: { status: 'ready', asset: { path: 'p/1.png', source: 'generated', at: 1 }, refPaths } as Page['render'] });

describe('drawingsView', () => {
  it('shows every picture in Style (hidden and veiled ones too) and counts only what would be sent', () => {
    const d = comic((x) => {
      x.style.refs = [drawing('a'), drawing('b', { hidden: true }), drawing('c', { safety: { quarantined: true, at: 1 } })];
      x.style.lead = 'samples';
    });
    const v = drawingsView(d, ON);
    expect(v.refs.map((r) => r.path)).toEqual(['a', 'b', 'c']);
    expect(v.sent).toBe(1);
    expect(v).toMatchObject({ on: true, leads: true, led: true, strength: 'exact', cap: capFor(STYLE_OWNER) });
  });

  it('flag off: nothing shows and the drawings never lead, whatever the comic says', () => {
    const d = comic((x) => {
      x.style.refs = [drawing('a')];
      x.style.lead = 'samples';
    });
    expect(drawingsView(d, OFF)).toMatchObject({ on: false, leads: true, led: false });
    expect(drawingsView(d, null).on).toBe(false);
  });

  it('every drawing hidden: the comic still says they lead, but nothing is drawn from them', () => {
    const d = comic((x) => {
      x.style.refs = [drawing('a', { hidden: true })];
      x.style.lead = 'samples';
      x.style.strength = 'inspired';
    });
    expect(drawingsView(d, ON)).toMatchObject({ leads: true, led: false, sent: 0, strength: 'inspired' });
  });
});

describe('a Library look in Style (a Studio Original’s crops, a preset’s preview)', () => {
  const crop = (path: string, extra: Partial<RefAsset> = {}) =>
    drawing(path, { role: 'inspiration', caption: 'Setting: a quiet harbour', provenance: { kind: 'original', key: 'harbor', title: 'Harbor Lights', item: 'original:harbor' }, ...extra });
  const preview = drawing('p/1.webp', { role: 'inspiration', provenance: { kind: 'preset', presetId: 'noir-ink', item: 'preset:noir-ink' } });

  it('names its look and the item that adopts it again; the person’s own pictures have none', () => {
    expect(libraryLookOf(crop('k/1.webp'))).toEqual({ itemId: 'original:harbor', title: 'Harbor Lights' });
    expect(libraryLookOf(preview)).toEqual({ itemId: 'preset:noir-ink', title: getStylePreset('noir-ink')!.name });
    expect(libraryLookOf(crop('k/1.webp', { provenance: { kind: 'original', key: 'harbor', title: 'Harbor Lights' } }))?.itemId).toBe('original:harbor');
    expect(libraryLookOf(drawing('a'))).toBeNull();
    expect(libraryLookOf(drawing('a', { provenance: { kind: 'upload' } }))).toBeNull();
    expect(refNoun(crop('k/1.webp'))).toBe('picture');
  });

  it('only the person’s own pictures are counted as theirs; the look is known', () => {
    const d = comic((x) => {
      x.style.refs = [crop('k/1.webp'), crop('k/2.webp'), drawing('mine.png')];
      x.style.lead = 'samples';
    });
    expect(drawingsView(d, ON)).toMatchObject({ sent: 3, ownSent: 1, own: 1, look: { itemId: 'original:harbor', title: 'Harbor Lights' } });
    const alone = comic((x) => {
      x.style.refs = [crop('k/1.webp'), crop('k/2.webp', { hidden: true })];
      x.style.lead = 'samples';
    });
    expect(drawingsView(alone, ON)).toMatchObject({ sent: 1, ownSent: 0, own: 0 });
    expect(drawingsView(comic(), ON).look).toBeNull();
  });

  it('removing it takes every picture of that look (hidden ones too), never the person’s own or another look’s', () => {
    const d = comic((x) => {
      x.style.refs = [crop('k/1.webp'), drawing('mine.png'), crop('k/2.webp', { hidden: true }), preview];
    });
    expect(removeLookOps(d, 'original:harbor')).toEqual([
      { op: 'ref_remove', owner: STYLE_OWNER, path: 'k/1.webp' },
      { op: 'ref_remove', owner: STYLE_OWNER, path: 'k/2.webp' }
    ]);
    expect(removeLookOps(d, 'preset:noir-ink')).toEqual([{ op: 'ref_remove', owner: STYLE_OWNER, path: 'p/1.webp' }]);
    expect(removeLookOps(d, 'original:fox')).toEqual([]);
  });

  it('the words: the look by name, its removal never says “uploads”', () => {
    expect(DRAWINGS_COPY.lookLed('Harbor Lights')).toBe('Led by the look of Harbor Lights');
    expect(DRAWINGS_COPY.lookInStyle('Harbor Lights')).toBe('The look of Harbor Lights is in Style');
    expect(DRAWINGS_COPY.removeLook('Harbor Lights')).toBe('Remove the look of Harbor Lights');
    expect(DRAWINGS_COPY.lookOff('Harbor Lights', true)).toBe('The look of Harbor Lights is off. Your drawings lead.');
    expect(DRAWINGS_COPY.lookOff('Harbor Lights', false)).toBe('The look of Harbor Lights is off.');
    expect(DRAWINGS_COPY.star(2, 'picture')).toBe('Send picture 2 first');
  });
});

describe('the ops', () => {
  it('leadOps keeps the comic’s strength, or Exactly like mine; a strength passed wins', () => {
    expect(leadOps(comic())).toEqual([{ op: 'style_lead', lead: 'samples', strength: 'exact' }]);
    expect(leadOps(comic((x) => (x.style.strength = 'inspired')))).toEqual([{ op: 'style_lead', lead: 'samples', strength: 'inspired' }]);
    expect(leadOps(comic(), 'inspired')).toEqual([{ op: 'style_lead', lead: 'samples', strength: 'inspired' }]);
  });

  it('published art (the read said so) leads Inspired, and the view says the strength is locked there', () => {
    const published = comic((x) => {
      x.style.strength = 'exact';
      x.style.profile = { v: 1, key: 'k', status: 'read', readKey: 'k', at: 1, samples: [], centre: {}, bands: {}, palette: [], traits: [], published: true } as unknown as NonNullable<ComicDoc['style']['profile']>;
    });
    expect(leadOps(published)).toEqual([{ op: 'style_lead', lead: 'samples', strength: 'inspired' }]);
    expect(drawingsView(published, ON)).toMatchObject({ strength: 'inspired', published: true });
    expect(drawingsView(comic(), ON).published).toBe(false);
  });

  it('"Use my drawings" moves the sent drawings from the inbox to Style and makes them lead, in one batch', () => {
    expect(takeDrawingsOps(comic(), ['in/1.png', 'in/2.png'])).toEqual([
      { op: 'ref_transfer', from: { kind: 'inbox' }, to: { kind: 'style' }, path: 'in/1.png' },
      { op: 'ref_transfer', from: { kind: 'inbox' }, to: { kind: 'style' }, path: 'in/2.png' },
      { op: 'style_lead', lead: 'samples', strength: 'exact' }
    ]);
  });
});

describe('nudgeDrawings', () => {
  const sent = comic((x) => {
    x.refInbox = [drawing('in/1.png'), drawing('in/photo.png', { photo: true }), drawing('in/old.png', { photo: undefined }), drawing('in/2.png')];
  });

  it('offers only the sent pictures the free upload check read as drawings', () => {
    expect(nudgeDrawings(sent, ON, ['in/1.png', 'in/photo.png', 'in/old.png', 'in/2.png'])).toEqual(['in/1.png', 'in/2.png']);
  });

  it('nothing with the flag off, once the drawings lead, or with no comic', () => {
    expect(nudgeDrawings(sent, OFF, ['in/1.png'])).toEqual([]);
    expect(nudgeDrawings({ ...sent, style: { ...sent.style, lead: 'samples' } }, ON, ['in/1.png'])).toEqual([]);
    expect(nudgeDrawings(null, ON, ['in/1.png'])).toEqual([]);
  });

  it('never more than Style has room for', () => {
    const cap = capFor(STYLE_OWNER);
    const almost = { ...sent, style: { ...sent.style, refs: Array.from({ length: cap - 1 }, (_, i) => drawing(`s/${i}.png`)) } };
    expect(nudgeDrawings(almost, ON, ['in/1.png', 'in/2.png'])).toEqual(['in/1.png']);
  });
});

describe('pageDrawingsCount', () => {
  const d = comic((x) => {
    x.style.refs = [drawing('s/1.png'), drawing('s/2.png'), drawing('s/photo.png', { photo: true })];
  });

  it('counts the drawings in Style this version actually carried (refPaths); photos and cast refs are not drawings', () => {
    expect(pageDrawingsCount(d, readyPage(['s/1.png', 's/2.png', 's/photo.png', 'cast/face.png']), ON)).toBe(2);
  });

  it('a Library look’s picture the page carried is not one of their drawings', () => {
    const mixed = comic((x) => {
      x.style.refs = [drawing('s/1.png'), drawing('k/1.webp', { role: 'inspiration', provenance: { kind: 'original', key: 'harbor', title: 'Harbor Lights', item: 'original:harbor' } })];
    });
    expect(pageDrawingsCount(mixed, readyPage(['s/1.png', 'k/1.webp']), ON)).toBe(1);
  });

  it('0 with the flag off, before the page is drawn, or when it carried none', () => {
    expect(pageDrawingsCount(d, readyPage(['s/1.png']), OFF)).toBe(0);
    expect(pageDrawingsCount(d, { render: { status: 'none', history: [] } }, ON)).toBe(0);
    expect(pageDrawingsCount(d, readyPage([]), ON)).toBe(0);
  });
});

describe('the words', () => {
  it('reads as the brief says', () => {
    expect(DRAWINGS_COPY.led(3)).toBe('Led by your drawings (3)');
    expect(DRAWINGS_COPY.inStyle(1)).toBe('1 drawing in Style');
    expect(DRAWINGS_COPY.pagesLine(3)).toBe('Drawn from 3 of your drawings');
    expect(DRAWINGS_COPY.pagesLine(1)).toBe('Drawn from 1 of your drawings');
    expect(DRAWINGS_COPY.nowUsing('Modern heroic')).toBe('Your book now uses “Modern heroic”. Your drawings are kept in Style.');
    expect(DRAWINGS_COPY.nudge).toBe('Draw my comic like these drawings?');
    expect(DRAWINGS_COPY.star(2)).toBe('Send drawing 2 first');
    expect(DRAWINGS_COPY.hide(2, 'photo')).toBe("Keep photo 2 but don't send it");
    expect(DRAWINGS_COPY.drawnPagesNote(4)).toBe('The 4 pages already drawn will show out of date. Nothing is redrawn until you approve it.');
  });

  it('a picture the upload check read as a photo is called one; anything else is a drawing', () => {
    expect(refNoun({ photo: true })).toBe('photo');
    expect(refNoun({ photo: false })).toBe('drawing');
    expect(refNoun({})).toBe('drawing');
  });
});
