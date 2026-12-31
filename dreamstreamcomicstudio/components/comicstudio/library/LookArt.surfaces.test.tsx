// Every place a look is chosen paints it through LookArt (stylepick SC-1): the Style tab, the director's "Styles that
// fit" card, the composer Style panel and a question's preset option. A Paper Boat look shows its bundled art in the
// first render, a look without art shows its colours (never a drawn stand-in), and no surface asks the backend for the
// library index while it shows looks.
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STYLE_PRESETS } from '../../../shared/comic/stylePresets';
import { StyleTab } from '../board/StyleTab';
import { makeSampleDoc as makeBoardDoc, makeStudio } from '../board/__fixtures__/sampleDoc';
import { OptionVisualArt } from '../conversation/cards/OptionsCard';
import { StylePanel } from '../conversation/panels/StylePanel';
import { makeFakeStudio, makeSampleDoc } from '../conversation/testing/fixtures';
import { StylePresetsCard } from './StylePresetsCard';
import { __resetComicLibraryForTests } from './useComicLibrary';
import { SAMPLE_LOOKS } from './sampleArt';

let fetchSpy: ReturnType<typeof vi.fn>;
const libraryCalls = () => fetchSpy.mock.calls.filter(([url]) => String(url).includes('/api/comic/public/library'));
const bundled = (root: ParentNode, look: string) => root.querySelector(`img[src="/assets/comic-sample/${look}-thumb.webp"]`);
/** The whole sample page, as the galleries show it. */
const card = (root: ParentNode, look: string) => root.querySelector(`img[src="/assets/looks/${look}-480.webp"]`);
const NO_ART = STYLE_PRESETS.filter((p) => !SAMPLE_LOOKS.includes(p.id as never));

beforeEach(() => {
  __resetComicLibraryForTests();
  fetchSpy = vi.fn(async () => new Response('x', { status: 503 }));
  vi.stubGlobal('fetch', fetchSpy);
});
afterEach(() => {
  vi.unstubAllGlobals();
  __resetComicLibraryForTests();
});

describe('style surfaces paint looks through LookArt', () => {
  it('"Looks that fit": bundled art in the first render, its colours for a look without art, no index fetch', () => {
    const doc = makeSampleDoc();
    doc.style = { status: 'empty', refs: [], options: [] };
    const { container } = render(
      <StylePresetsCard
        card={{ type: 'style_presets', id: 'c1', presetIds: ['noir-ink', 'cartoon-strip'] }}
        message={{ id: 'm', role: 'assistant', text: '', at: 0 }}
        studio={makeFakeStudio({ doc })}
      />
    );
    expect(bundled(container, 'noir-ink')).not.toBeNull();
    expect(container.querySelector('[data-look-art="colours"][data-look="cartoon-strip"]')).not.toBeNull();
    expect(container.querySelector('[data-look-art="colours"][data-look="noir-ink"]')).toBeNull();
    expect(libraryCalls()).toEqual([]);
  });

  it('composer Style panel: each Paper Boat look shows its own art at once; the others are swatches, never a picture', () => {
    const { container } = render(<StylePanel doc={makeSampleDoc()} patch={vi.fn()} act={vi.fn()} onDescribeOwn={vi.fn()} onDone={vi.fn()} />);
    for (const look of SAMPLE_LOOKS) expect(card(container, look), look).not.toBeNull();
    expect(container.querySelectorAll('[data-look-tile]')).toHaveLength(SAMPLE_LOOKS.length);
    fireEvent.click(screen.getByRole('button', { name: 'All looks' }));
    const tiles = [...container.querySelectorAll('[data-look-tile]')];
    expect(tiles).toHaveLength(STYLE_PRESETS.length);
    for (const p of NO_ART) {
      const tile = container.querySelector(`[data-look-tile="${p.id}"]`)!;
      expect(tile.querySelector('img'), p.id).toBeNull();
      expect(tile.querySelectorAll('[data-colour-fields] > span'), p.id).toHaveLength(p.palette.length);
    }
    expect(libraryCalls()).toEqual([]);
  });

  it('Style tab, Choose a look: the gallery paints bundled art at once, and it comes before the swatches', () => {
    const studio = makeStudio(makeBoardDoc((d) => (d.style = { status: 'empty', refs: [], options: [] })));
    const { container } = render(<StyleTab studio={studio} doc={studio.doc!} />);
    for (const look of SAMPLE_LOOKS) expect(card(container, look), look).not.toBeNull();
    const order = [...container.querySelectorAll('[data-look-tile]')].map((el) => el.hasAttribute('data-has-art'));
    expect(order).toEqual([...order].sort((x, y) => Number(y) - Number(x)));
    expect(libraryCalls()).toEqual([]);
  });

  it('Style tab, Your look: with nothing drawn, a look shows its real sample pages and says they are a sample', () => {
    const studio = makeStudio(
      makeBoardDoc((d) => {
        d.style = { ...d.style, status: 'drafted', presetId: 'watercolor-storybook', board: undefined };
        d.pages = d.pages.map((p) => ({ ...p, render: { status: 'none', history: [] } }));
      })
    );
    const { container, getByText } = render(<StyleTab studio={studio} doc={studio.doc!} />);
    expect(container.querySelector('img[src="/assets/comic-sample/watercolor-storybook-1.webp"]')).not.toBeNull();
    expect(getByText(/A sample of Storybook watercolor from another story/)).toBeInTheDocument();
  });

  it('a question option with a preset picture paints the same art', () => {
    const doc = makeSampleDoc();
    const art = render(<OptionVisualArt visual={{ kind: 'preset', presetId: 'retro-pop' }} doc={doc} urlFor={() => undefined} />);
    expect(bundled(art.container, 'retro-pop')).not.toBeNull();
    art.unmount();
    const plain = render(<OptionVisualArt visual={{ kind: 'preset', presetId: 'cozy-anime' }} doc={doc} urlFor={() => undefined} />);
    expect(plain.container.querySelector('[data-look-art="colours"][data-look="cozy-anime"]')).not.toBeNull();
    expect(libraryCalls()).toEqual([]);
  });
});
