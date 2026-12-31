// The slide deck card: what the glance says, the changes a person makes and takes back, the files it makes, and the
// decks that used to be a problem (saved before the layouts, parts on top of each other, pictures that never came).
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const files = vi.hoisted(() => ({ exportDeckPptx: vi.fn(), exportDeckPdf: vi.fn(), downloadPlatformFile: vi.fn() }));
vi.mock('../../../services/platformExport', async (original) => ({ ...(await original<typeof import('../../../services/platformExport')>()), ...files }));

import type { DeckDraftArtifact } from '../../../apiTypes';
import { layoutStory, sceneOverlaps, type DeckScenes, type DeckStory } from '../../../packages/platform-core/src/models/deck';
import { ExportError } from '../../comicstudio/export/errors';
import { deckAdditionDemo, deckDraftDemo, deckHardDemo, deckOlderDemo } from '../gallery/deckSample';
import { DeckDraftCard } from './DeckDraftCard';
import { forgetDecks } from './deck/deckStore';
import { DensityProvider } from './kit';

const file = { blob: new Blob(['x']), fileName: 'deck.pptx', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', size: 1 };
const small: DeckStory = {
  v: 1, title: 'Bikes', argues: 'Bikes are the quickest way across town.', size: '16:9', look: 'studio',
  slides: [
    { id: 'a', title: 'Bikes' },
    { id: 'b', title: 'Most trips are short', figures: [{ value: '4 km', label: 'the usual trip' }], notes: 'Ask who came by bike.' },
    { id: 'c', title: 'What to do', points: [{ text: 'Build lanes' }] },
  ],
};
let n = 0;
/** A deck of its own for each test: changes are kept by the card's id. */
const deck = (over: Partial<DeckDraftArtifact> = {}): DeckDraftArtifact => ({ draftId: `t-${++n}`, story: small, governed: true, ...over });
const glance = (data: DeckDraftArtifact) => render(<DensityProvider value="compact"><DeckDraftCard data={data} /></DensityProvider>);
const slideNames = (): (string | null)[] => within(screen.getByRole('list', { name: 'Slides' })).getAllByRole('button').map((b) => b.getAttribute('aria-label'));
const openMenu = (name: RegExp | string): void => {
  fireEvent.keyDown(screen.getByRole('button', { name }), { key: 'Enter' });
};
const choose = (menu: RegExp | string, item: RegExp | string): void => {
  openMenu(menu);
  fireEvent.click(screen.getByRole('menuitem', { name: item }));
};
const download = async (item: RegExp): Promise<void> => {
  openMenu('Download');
  const row = screen.getByRole('menuitem', { name: item });
  await act(async () => {
    fireEvent.click(row);
  });
};

beforeEach(() => {
  forgetDecks();
  localStorage.clear();
  files.exportDeckPptx.mockReset().mockResolvedValue(file);
  files.exportDeckPdf.mockReset().mockResolvedValue({ ...file, fileName: 'deck.pdf', mime: 'application/pdf' });
  files.downloadPlatformFile.mockReset();
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the glance', () => {
  it('says what the deck argues and what is in it, over its opening slide', () => {
    const { container } = glance(deckDraftDemo);
    expect(screen.getByRole('heading', { name: 'The map we never finished' })).toBeTruthy();
    expect(container.textContent).toContain('8 slides with a chart, a table, a timeline, a comparison and a quote');
    expect(screen.getByRole('group', { name: 'Slide 1 of 8: The map we never finished' })).toBeTruthy();
    expect(container.textContent).not.toMatch(/show more/i);
  });

  it('looks through every slide with the arrow keys, without opening anything', () => {
    const { container } = glance(deck());
    const slider = screen.getByRole('slider', { name: 'Look through the slides' });
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(slider.getAttribute('aria-valuetext')).toBe('Slide 2 of 3: Most trips are short');
    expect(container.textContent).toContain('Slide 2 of 3');
    fireEvent.keyDown(slider, { key: 'End' });
    expect(slider.getAttribute('aria-valuenow')).toBe('3');
    fireEvent.blur(slider);
    expect(slider.getAttribute('aria-valuenow')).toBe('1');
    expect(container.textContent).toContain('Bikes are the quickest way across town.');
  });

  it('copes with one slide, with a hidden one and with none', () => {
    const one = glance(deck({ story: { ...small, slides: small.slides.slice(0, 1) } }));
    expect(one.container.textContent).toContain('1 slide');
    expect(screen.queryByRole('slider')).toBeNull();
    one.unmount();
    const hidden = glance(deck({ story: { ...small, slides: [small.slides[0], { ...small.slides[1], hidden: true }, small.slides[2]] } }));
    expect(hidden.container.textContent).toContain('3 slides, 1 left out of the show');
    hidden.unmount();
    const none = glance(deck({ story: { ...small, slides: [] } }));
    expect(none.container.textContent).toContain('This deck has no slides yet');
  });
});

describe('the whole deck', () => {
  it('moves through the slides with the buttons, the keys and the small slides', () => {
    render(<DeckDraftCard data={deck()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Next slide' }));
    expect(screen.getByRole('group', { name: 'Slide 2 of 3: Most trips are short' })).toBeTruthy();
    expect((screen.getByRole('textbox', { name: 'Notes for this slide' }) as HTMLTextAreaElement).value).toBe('Ask who came by bike.');
    fireEvent.keyDown(screen.getByRole('group', { name: /Arrow keys move through the slides/ }), { key: 'End' });
    expect(screen.getByRole('group', { name: 'Slide 3 of 3: What to do' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Next slide' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Slide 1: Bikes' }));
    expect(screen.getByRole('group', { name: 'Slide 1 of 3: Bikes' })).toBeTruthy();
  });

  it('copies, moves, hides and deletes a slide, and takes each step back', () => {
    render(<DeckDraftCard data={deck()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Slide 2: Most trips are short' }));
    choose(/^More for slide/, 'Duplicate');
    expect(slideNames()).toHaveLength(4);
    expect(screen.getByRole('group', { name: 'Slide 3 of 4: Most trips are short' })).toBeTruthy();
    choose(/^More for slide/, 'Delete slide');
    choose(/^More for slide/, 'Move earlier');
    expect(slideNames()[1]).toBe('Slide 2: What to do');
    choose(/^More for slide/, 'Leave out of the show');
    expect(slideNames()[1]).toBe('Slide 2: What to do, left out of the show');
    const undo = screen.getByRole('button', { name: 'Undo' });
    for (let i = 0; i < 4; i++) fireEvent.click(undo);
    expect(slideNames()).toEqual(['Slide 1: Bikes', 'Slide 2: Most trips are short', 'Slide 3: What to do']);
    expect((undo as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    expect(slideNames()).toHaveLength(4);
  });

  it('changes words where they stand, keeps them for next time, and never keeps an empty title', () => {
    const data = deck();
    const first = render(<DeckDraftCard data={data} />);
    fireEvent.click(screen.getByRole('button', { name: 'Slide 2: Most trips are short' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const change = (from: string, to: string): void => {
      const words = screen.getByRole('textbox', { name: `Edit: ${from}` });
      words.textContent = to;
      fireEvent.blur(words);
    };
    change('Most trips are short', 'Nearly every trip is short');
    change('4 km', '3 km');
    change('Nearly every trip is short', '');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByRole('group', { name: 'Slide 2 of 3: Nearly every trip is short' }).textContent).toContain('3 km');
    first.unmount();
    // Another visit: the page has forgotten the deck, the browser has not.
    forgetDecks();
    render(<DeckDraftCard data={data} />);
    expect(slideNames()[1]).toBe('Slide 2: Nearly every trip is short');
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(slideNames()[1]).toBe('Slide 2: Most trips are short');
  });

  it('wears another look at once, and only the look changes', async () => {
    render(<DeckDraftCard data={deck()} />);
    const paper = (): string => (screen.getByRole('group', { name: /^Slide 1 of 3/ }) as HTMLElement).style.background;
    const before = paper();
    fireEvent.click(screen.getByRole('button', { name: 'Look: Studio' }));
    const looks = await screen.findByRole('radiogroup', { name: 'Look' });
    expect(within(looks).getAllByRole('radio')).toHaveLength(9);
    fireEvent.click(within(looks).getByRole('radio', { name: /^Poster/ }));
    expect(paper()).not.toBe(before);
    expect(slideNames()).toEqual(['Slide 1: Bikes', 'Slide 2: Most trips are short', 'Slide 3: What to do']);
  });

  it('asks in the chat for a slide to be made again or added, and says which one', () => {
    const asked: string[] = [];
    const hear = (e: Event): void => {
      asked.push((e as CustomEvent<{ text: string }>).detail.text);
      e.stopImmediatePropagation();
    };
    window.addEventListener('dreamstream:send', hear);
    render(<DeckDraftCard data={deck()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Slide 2: Most trips are short' }));
    fireEvent.click(screen.getByRole('button', { name: 'Redo this slide' }));
    fireEvent.click(screen.getByRole('button', { name: 'Make it shorter' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add a slide' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'What the slide after slide 2 is about' }), { target: { value: 'what lanes cost' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    window.removeEventListener('dreamstream:send', hear);
    expect(asked).toEqual([
      'Redo slide 2 of the deck "Bikes": Make it shorter.\n\nIt says now:\nMost trips are short\n- 4 km, the usual trip',
      'Add a slide to the deck "Bikes", after slide 2 ("Most trips are short"), about what lanes cost.',
    ]);
  });

  it('names every source with its slides, and the slides that have none', () => {
    const { container, unmount } = render(<DeckDraftCard data={deckDraftDemo} />);
    const link = screen.getByRole('link', { name: 'Nippon Foundation-GEBCO Seabed 2030, April 2026' });
    expect(link.getAttribute('href')).toMatch(/^https:\/\/seabed2030\.org\//);
    expect(container.textContent).toContain('(slides 2, 3)');
    expect(container.textContent).not.toContain('without saying where');
    unmount();
    const hard = render(<DeckDraftCard data={deckHardDemo} />);
    expect(hard.container.textContent).toContain('Slide 2 shows figures or a quote without saying where it comes from.');
    expect(hard.container.textContent).toContain('No picture that may be used freely was found for slide 3.');
  });
});

describe('the show', () => {
  it('shows one slide after the other with what comes next, the notes and a clock, and ends on the slide it stopped at', async () => {
    render(<DeckDraftCard data={deck({ story: { ...small, slides: [...small.slides, { id: 'd', title: 'Only if asked', hidden: true }] } })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Present' }));
    const show = await screen.findByRole('dialog', { name: 'Bikes, the show' });
    expect(within(show).getByRole('button', { name: 'Next, Most trips are short' })).toBeTruthy();
    expect(within(show).getByRole('timer').textContent).toBe('0:00');
    fireEvent.keyDown(show, { key: 'ArrowRight' });
    expect(within(show).getByRole('group', { name: 'Slide 2 of 3: Most trips are short' })).toBeTruthy();
    expect(show.textContent).toContain('Ask who came by bike.');
    fireEvent.keyDown(show, { key: 'n' });
    expect(show.textContent).not.toContain('Ask who came by bike.');
    fireEvent.keyDown(show, { key: '3' });
    fireEvent.keyDown(show, { key: 'Enter' });
    // The hidden slide is not in the show.
    expect(within(show).getByRole('group', { name: 'Slide 3 of 3: What to do' })).toBeTruthy();
    expect((within(show).getByRole('button', { name: 'Next slide' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(show).getByRole('button', { name: 'End the show' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('group', { name: 'Slide 3 of 4: What to do' })).toBeTruthy();
  });
});

describe('the files', () => {
  it('makes a PowerPoint file and a PDF from the slides on the screen, changes included', async () => {
    render(<DeckDraftCard data={deck()} />);
    choose(/^More for slide/, 'Duplicate');
    await download(/^PowerPoint/);
    await waitFor(() => expect(files.downloadPlatformFile).toHaveBeenCalledWith(file));
    const [sent, options] = files.exportDeckPptx.mock.calls[0] as [DeckScenes, { fileName: string }];
    expect(sent.scenes.map((s) => s.title)).toEqual(['Bikes', 'Bikes', 'Most trips are short', 'What to do']);
    expect(options.fileName).toBe('Bikes');
    expect(document.body.textContent).toContain('In your downloads.');
    await download(/^PDF with notes/);
    await waitFor(() => expect(files.exportDeckPdf).toHaveBeenCalledTimes(1));
    expect(files.exportDeckPdf.mock.calls[0][1]).toMatchObject({ notes: true });
  });

  it('says in plain words when a file could not be made', async () => {
    files.exportDeckPptx.mockRejectedValueOnce(new ExportError('This deck would be 41 MB, over the 40 MB limit. Try fewer pages or smaller pictures.', 'too_big'));
    render(<DeckDraftCard data={deck()} />);
    await download(/^PowerPoint/);
    expect((await screen.findByRole('alert')).textContent).toBe('This deck would be 41 MB, over the 40 MB limit. Try fewer pages or smaller pictures.');
    expect(files.downloadPlatformFile).not.toHaveBeenCalled();
  });

  it('leaves out a picture that does not arrive, and says which', async () => {
    render(<DeckDraftCard data={deckDraftDemo} />);
    await download(/^PowerPoint/);
    await waitFor(() => expect(files.downloadPlatformFile).toHaveBeenCalled());
    const [sent] = files.exportDeckPptx.mock.calls[0] as [DeckScenes];
    expect(sent.scenes.some((s) => s.items.some((i) => i.kind === 'picture'))).toBe(false);
    expect(document.body.textContent).toContain('The picture on slide 1 did not load and is not in the file.');
  });
});

describe('decks saved before', () => {
  it('draws one whose parts lay on each other, with nothing on top of anything, and lets it be downloaded', async () => {
    const { container } = render(<DeckDraftCard data={deckOlderDemo} />);
    expect(slideNames()).toEqual(['Slide 1: Season one', 'Slide 2: What we shipped', 'Slide 3: Budget']);
    fireEvent.click(screen.getByRole('button', { name: 'Slide 2: What we shipped' }));
    expect(screen.getByRole('img', { name: 'W1 40, W2 72, W3 96, W4 104' })).toBeTruthy();
    expect(container.textContent).toContain('312 RSVPs for the opening');
    expect(container.textContent).toContain('This deck was made before slides had these layouts');
    await download(/^PowerPoint/);
    await waitFor(() => expect(files.exportDeckPptx).toHaveBeenCalled());
    const [sent] = files.exportDeckPptx.mock.calls[0] as [DeckScenes];
    expect(sent.scenes.flatMap((s) => sceneOverlaps(s, sent.width, sent.height))).toEqual([]);
  });

  it('no sample of the gallery has anything on top of anything', () => {
    for (const { story } of [deckDraftDemo, deckHardDemo, deckAdditionDemo]) {
      const d = layoutStory(story as DeckStory);
      expect(d.scenes.flatMap((s) => sceneOverlaps(s, d.width, d.height))).toEqual([]);
    }
  });
});

describe('a slide made for a deck in the chat', () => {
  it('goes in the place of the old one, and the old one comes back', () => {
    render(<><DeckDraftCard data={deckDraftDemo} /><DeckDraftCard data={deckAdditionDemo} /></>);
    expect(document.body.textContent).toContain('For "The map we never finished", in place of slide 6, "Two ways to fill in the rest".');
    fireEvent.click(screen.getByRole('button', { name: 'Put it in the deck' }));
    expect(slideNames()[5]).toBe('Slide 6: Ships that already sail can fill the gaps');
    expect(slideNames()).toHaveLength(8);
    fireEvent.click(screen.getByRole('button', { name: 'Put the old one back' }));
    expect(slideNames()[5]).toBe('Slide 6: Two ways to fill in the rest');
  });

  it('goes after a slide, and comes out again without undoing anything else', () => {
    const main = deck();
    render(<><DeckDraftCard data={main} /><DeckDraftCard data={deck({ story: { ...small, title: 'x', slides: [{ id: 's1', title: 'What lanes cost' }] }, into: { deck: 'bikes', slide: 2, how: 'after' } })} /></>);
    fireEvent.click(screen.getByRole('button', { name: 'Add it to the deck' }));
    expect(slideNames()[2]).toBe('Slide 3: What lanes cost');
    fireEvent.click(screen.getByRole('button', { name: 'Slide 1: Bikes' }));
    choose(/^More for slide/, 'Duplicate');
    fireEvent.click(screen.getByRole('button', { name: 'Take it out again' }));
    expect(slideNames()).toEqual(['Slide 1: Bikes', 'Slide 2: Bikes', 'Slide 3: Most trips are short', 'Slide 4: What to do']);
  });

  it('says so when its deck is not here', () => {
    render(<DeckDraftCard data={deckAdditionDemo} />);
    expect(document.body.textContent).toContain('This belongs to "The map we never finished", which is not in this chat any more.');
    expect(screen.queryByRole('button', { name: 'Put it in the deck' })).toBeNull();
  });
});

it('names no amount of money and never says "Free": the chat turn already counted it', () => {
  for (const governed of [true, false, undefined]) {
    const view = render(<DeckDraftCard data={deck({ governed: governed as boolean })} />);
    const text = view.container.textContent || '';
    expect(text).toContain("Included in this chat's usage. The files are made on your device.");
    expect(text).not.toContain('$');
    expect(text).not.toMatch(/\bFree\b/);
    view.unmount();
  }
});
