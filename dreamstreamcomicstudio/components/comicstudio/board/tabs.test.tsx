// Story, Cast, Style and Read tabs: edits become the right DocOps, spend actions the
// right StudioActions — and every price is printed for THIS user (governed users never see
// dollars; their own key / admins do).

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities';
import { sheetSpecHash } from '../../../shared/comic/doc';
import { chosenLookId } from '../../../shared/comic/keptLook';
import type { DocOp } from '../../../shared/comic/ops';
import { getStylePreset } from '../../../shared/comic/stylePresets';
import { formatUsd } from '../../../shared/comic/models';
import type { ReaderRequest, StudioController } from '../types';
import { CastTab } from './CastTab';
import { castDetailPatch, changeNote } from './SubjectPage';
import { openSubject } from './openSubject';
import { ReaderTab, liveShareUrl } from './ReaderTab';
import { StoryTab, languageChipText } from './StoryTab';
import { STYLE_DIRECTIONS, StyleTab } from './StyleTab';
import { pageLooksOf } from '../../../shared/comic/pageLooks';
import { byokFromDoc, estimateOne, presetOps, quoteStyleOptions } from './boardModel';
import { SAMPLE_NOW, asset, makeSampleDoc, makeStudio } from './__fixtures__/sampleDoc';


beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(SAMPLE_NOW);
  // The platform library is unavailable in tests: every surface falls back to procedural art.
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new TypeError('offline');
    })
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** An own-key studio: prices are real dollars. */
const dollarStudio = (doc = makeSampleDoc(), overrides: Parameters<typeof makeStudio>[1] = {}) => makeStudio(doc, { caps: { ...DEFAULT_CAPS, byok: true }, ...overrides });

const edition = (lang: string) => ({ lang, lines: {}, balloons: {}, register: 'everyday' as const });

const edit = (field: HTMLElement, value: string) => {
  fireEvent.focus(field);
  fireEvent.change(field, { target: { value } });
  fireEvent.blur(field);
};

describe('StoryTab', () => {
  it('edits brief fields in place, only when they change', () => {
    const studio = makeStudio();
    render(<StoryTab studio={studio} doc={studio.doc!} />);
    edit(screen.getByLabelText('Genre'), 'Heist');
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'brief', patch: { genre: 'Heist' } }]);
    (studio.patch as ReturnType<typeof vi.fn>).mockClear();
    edit(screen.getByLabelText('Tone'), 'Warm, tense');
    expect(studio.patch).not.toHaveBeenCalled();
  });

  it('the title wraps (a one-row textarea) and Enter commits it', () => {
    const studio = makeStudio();
    render(<StoryTab studio={studio} doc={studio.doc!} />);
    const title = screen.getByLabelText('Title');
    expect(title.tagName).toBe('TEXTAREA');
    title.focus();
    fireEvent.change(title, { target: { value: 'The Saffron Thief Returns' } });
    fireEvent.keyDown(title, { key: 'Enter' });
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'brief', patch: { title: 'The Saffron Thief Returns' } }]);
  });

  it('reverts on Escape without saving', () => {
    const studio = makeStudio();
    render(<StoryTab studio={studio} doc={studio.doc!} />);
    const title = screen.getByLabelText('Title');
    fireEvent.focus(title);
    fireEvent.change(title, { target: { value: 'Oops' } });
    fireEvent.keyDown(title, { key: 'Escape' });
    fireEvent.blur(title);
    expect(title).toHaveValue('The Saffron Thief');
    expect(studio.patch).not.toHaveBeenCalled();
  });

  it('never saves an empty title (reverts instead)', () => {
    const studio = makeStudio();
    render(<StoryTab studio={studio} doc={studio.doc!} />);
    const title = screen.getByLabelText('Title');
    edit(title, '   ');
    expect(studio.patch).not.toHaveBeenCalled();
    expect(title).toHaveValue('The Saffron Thief');
  });

  it('commits single-line fields on Enter and clears optional ones', () => {
    const studio = makeStudio();
    render(<StoryTab studio={studio} doc={studio.doc!} />);
    const audience = screen.getByLabelText('Audience');
    fireEvent.focus(audience);
    fireEvent.change(audience, { target: { value: '' } });
    fireEvent.keyDown(audience, { key: 'Enter' });
    fireEvent.blur(audience);
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'brief', patch: { audience: '' } }]);
  });

  it('edits themes as chips', () => {
    const studio = makeStudio();
    render(<StoryTab studio={studio} doc={studio.doc!} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove family' }));
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'brief', patch: { themes: ['loyalty'] } }]);
    const add = screen.getByLabelText('Add themes');
    fireEvent.change(add, { target: { value: 'Redemption' } });
    fireEvent.keyDown(add, { key: 'Enter' });
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'brief', patch: { themes: ['family', 'loyalty', 'Redemption'] } }]);
  });

  it('adds and removes notes (the remove control is never hover-only)', () => {
    const studio = makeStudio();
    render(<StoryTab studio={studio} doc={studio.doc!} />);
    fireEvent.change(screen.getByLabelText('Add a note'), { target: { value: 'Keep Maya sympathetic' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add note' }));
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'note_add', text: 'Keep Maya sympathetic' }]);
    const remove = screen.getByRole('button', { name: 'Remove note: No gore' });
    expect(remove.className).toContain('hover-reveal');
    expect(remove.className).toContain('tap-target');
    fireEvent.click(remove);
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'brief', patch: { notes: ['Ends on a cliffhanger'] } }]);
  });

  it('mounts the content-rating picker by the audience and writes settings.rating', () => {
    const studio = makeStudio();
    render(<StoryTab studio={studio} doc={studio.doc!} />);
    const picker = screen.getByRole('radiogroup', { name: 'Content rating' });
    expect(screen.getByTestId('rating-picker')).toContainElement(picker);
    fireEvent.click(within(picker).getByRole('radio', { name: /^PG:/ }));
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'settings', patch: { rating: 'PG' } }], { label: 'Rating PG' });
  });

  it('a kids audience disables PG-13 and says why', () => {
    const doc = makeSampleDoc((d) => (d.brief.audience = 'kids 4-8'));
    const studio = makeStudio(doc);
    render(<StoryTab studio={studio} doc={doc} />);
    expect(screen.getByRole('radio', { name: /^PG-13:/ })).toBeDisabled();
  });

  it('summarizes the format, the language plus its editions, each named in English (the app stays English)', () => {
    const studio = makeStudio();
    render(<StoryTab studio={studio} doc={studio.doc!} />);
    const format = screen.getByRole('group', { name: 'Format summary' });
    ['Comic', '6 pages', '2:3', 'left to right', 'editable lettering', 'standard quality', 'English'].forEach((t) => expect(format).toHaveTextContent(t));
    const withEditions = makeSampleDoc((d) => {
      d.i18n = { editions: { te: edition('te'), hi: edition('hi') }, glossary: [] };
    });
    expect(languageChipText(withEditions)).toEqual({ label: 'English · Telugu, Hindi', title: 'Written in English; editions: Telugu, Hindi' });
  });

  it('the language chip opens the Languages tab when there is dialogue to translate', () => {
    const studio = makeStudio();
    render(<StoryTab studio={studio} doc={studio.doc!} />);
    fireEvent.click(screen.getByTestId('language-chip'));
    expect(studio.setTab).toHaveBeenCalledWith('languages');
  });

  it('shows the source script clamped, expandable', () => {
    const studio = makeStudio();
    render(<StoryTab studio={studio} doc={studio.doc!} />);
    const script = screen.getByLabelText('Source script', { selector: 'pre' });
    expect(script).not.toHaveTextContent('LINE 30:');
    fireEvent.click(screen.getByRole('button', { name: 'Show all 30 lines' }));
    expect(script).toHaveTextContent('LINE 30:');
  });

  it('the pages sit beside the story under their acts, each with what happens on it, and open on a click', () => {
    const doc = makeSampleDoc((d) => {
      d.pages[0].summary = 'Maya finds the empty stall.';
      d.pages[1].chapterTitle = 'The market turns';
    });
    const studio = makeStudio(doc);
    render(<StoryTab studio={studio} doc={doc} />);
    const outline = screen.getByRole('complementary', { name: 'Pages' });
    expect(within(outline).getByRole('button', { name: 'Open page 1' })).toHaveTextContent('Maya finds the empty stall.');
    const act2 = within(outline).getByRole('region', { name: 'The market turns' });
    expect(within(act2).queryByRole('button', { name: 'Open page 1' })).toBeNull();
    fireEvent.click(within(act2).getByRole('button', { name: 'Open page 2' }));
    expect(studio.openPage).toHaveBeenCalledWith(doc.pages[1].id);
    edit(within(act2).getByLabelText('Title of the act that starts on page 2'), 'The chase');
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'page', id: doc.pages[1].id, patch: { chapterTitle: 'The chase' } }]);
  });

  it('what the comic cost is not here: the header has it', () => {
    const studio = dollarStudio();
    const { container } = render(<StoryTab studio={studio} doc={studio.doc!} />);
    expect(screen.queryByRole('region', { name: 'Spend' })).toBeNull();
    expect(container.textContent).not.toContain('$');
  });
});

/** Their own page, opened from the wall. */
const openCharacter = (name: string): HTMLElement => {
  fireEvent.click(screen.getByRole('button', { name: `Open ${name}` }));
  return screen.getByTestId('character-page');
};

describe('CastTab', () => {
  it('renders a card per character, leads first, sheets from the ≤ 480w variant', () => {
    const doc = makeSampleDoc((d) => {
      d.cast[0].sheet.asset = asset('u/proj/sheets/maya-v2.png', { w: 1536, h: 1024, variants: [{ path: 'u/proj/sheets/maya-v2.480.webp', w: 480, h: 320 }] });
    });
    const studio = makeStudio(doc);
    render(<CastTab studio={studio} doc={doc} />);
    expect(screen.getAllByTestId('character-card').map((c) => c.getAttribute('aria-label'))).toEqual(['Maya', 'Arjun', 'Vendor']);
    const img = within(screen.getByRole('article', { name: 'Maya' })).getByRole('img', { name: 'Maya model sheet' });
    expect(img).not.toHaveAttribute('data-heavy-img');
    expect(studio.urlFor).toHaveBeenCalledWith(expect.objectContaining({ path: 'u/proj/sheets/maya-v2.png' }), { width: expect.any(Number) });
  });

  it('an original with no variant is marked heavy for the image budget', () => {
    const studio = makeStudio();
    render(<CastTab studio={studio} doc={studio.doc!} />);
    expect(within(screen.getByRole('article', { name: 'Maya' })).getByRole('img', { name: 'Maya model sheet' })).toHaveAttribute('data-heavy-img', '');
  });

  it('a card is a picture, a name, who they are and their pages; the whole of it opens the character', () => {
    const studio = makeStudio();
    render(<CastTab studio={studio} doc={studio.doc!} />);
    const maya = screen.getByRole('article', { name: 'Maya' });
    expect(maya).toHaveTextContent('Lead');
    expect(maya).toHaveTextContent(/Pages? 1/);
    // Nothing is edited on the wall: no fields, no tiers.
    expect(within(maya).queryByRole('textbox')).toBeNull();
    expect(within(maya).queryByRole('radio')).toBeNull();
    fireEvent.click(within(maya).getByRole('button', { name: 'Open Maya' }));
    expect(screen.queryAllByTestId('character-card')).toHaveLength(0);
    const page = screen.getByTestId('character-page');
    expect(page).toHaveAttribute('aria-label', 'Maya');
    expect(within(page).getByRole('img', { name: 'Picture of Maya' })).toBeInTheDocument();
    fireEvent.click(within(page).getByRole('button', { name: 'Next character' }));
    expect(screen.getByTestId('character-page')).toHaveAttribute('aria-label', 'Arjun');
    fireEvent.click(screen.getByRole('button', { name: 'Cast' }));
    expect(screen.getAllByTestId('character-card')).toHaveLength(3);
    // Back on the wall, on the card they left.
    expect(within(screen.getByRole('article', { name: 'Arjun' })).getByRole('button', { name: 'Open Arjun' })).toHaveFocus();
    expect(studio.patch).not.toHaveBeenCalled();
    expect(studio.act).not.toHaveBeenCalled();
  });

  it('changes tier and look fields with character ops; an empty detail is added by name', () => {
    const studio = makeStudio();
    render(<CastTab studio={studio} doc={studio.doc!} />);
    const arjun = openCharacter('Arjun');
    fireEvent.click(within(arjun).getByRole('radio', { name: 'Lead' }));
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'character', id: 'ch_arjun', patch: { tier: 'lead' } }]);
    expect(within(arjun).queryByLabelText('Hair')).toBeNull();
    fireEvent.click(within(within(arjun).getByRole('group', { name: 'Add a detail' })).getByRole('button', { name: 'Hair' }));
    edit(within(arjun).getByLabelText('Hair'), 'short, salt-and-pepper');
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'character', id: 'ch_arjun', patch: { look: { hair: 'short, salt-and-pepper' } } }]);
  });

  it('non-human cast: what they are and how many on the card; species and markings on their page', () => {
    const doc = makeSampleDoc((d) => {
      d.cast.push({ id: 'ch_duck', name: 'Ducklings', tier: 'support', kind: 'animal', count: 3, look: { summary: 'Fluffy yellow ducklings', species: 'mallard duckling' }, refs: [], sheet: { status: 'none', history: [] } });
    });
    const studio = makeStudio(doc);
    render(<CastTab studio={studio} doc={doc} />);
    expect(within(screen.getByRole('article', { name: 'Ducklings' })).getByTestId('cast-kind')).toHaveTextContent('Animal companion · mallard duckling · group of 3');
    // A person says nothing about being one.
    expect(within(screen.getByRole('article', { name: 'Arjun' })).queryByTestId('cast-kind')).toBeNull();
    const duck = openCharacter('Ducklings');
    expect(within(duck).getByLabelText('Species')).toHaveValue('mallard duckling');
    expect(within(duck).getByRole('button', { name: 'Markings' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cast' }));
    const arjun = openCharacter('Arjun');
    expect(within(arjun).queryByRole('button', { name: 'Species' })).toBeNull();
  });

  it('cast details are editable: what they are, how many, and how pages use their photo (undoable ops)', () => {
    const doc = makeSampleDoc((d) => {
      d.cast.push({ id: 'ch_duck', name: 'Ducklings', tier: 'support', kind: 'animal', count: 3, look: { summary: 'Fluffy yellow ducklings' }, refs: [], sheet: { status: 'none', history: [] } });
    });
    const studio = makeStudio(doc);
    render(<CastTab studio={studio} doc={doc} />);

    // A person becomes a robot.
    const arjun = openCharacter('Arjun');
    const arjunKind = within(arjun).getByLabelText('What they are');
    expect(arjunKind).toHaveValue('person');
    fireEvent.change(arjunKind, { target: { value: 'robot' } });
    expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'character', id: 'ch_arjun', patch: { kind: 'robot' } }]);
    // No photos yet: likeness has nothing to choose between.
    expect(within(arjun).queryByLabelText('Their photo on pages')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cast' }));

    // A group of three ducklings: back to one clears the key (null), a new size is stored.
    const duck = openCharacter('Ducklings');
    const count = within(duck).getByLabelText('How many');
    expect(count).toHaveValue('3');
    expect(within(duck).getByText('Drawn as one group: three Ducklings.')).toBeInTheDocument();
    fireEvent.change(count, { target: { value: '5' } });
    expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'character', id: 'ch_duck', patch: { count: 5 } }]);
    fireEvent.change(count, { target: { value: '1' } });
    expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'character', id: 'ch_duck', patch: { count: null } }]);
    fireEvent.change(within(duck).getByLabelText('What they are'), { target: { value: 'person' } });
    expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'character', id: 'ch_duck', patch: { kind: null } }]);
    fireEvent.click(screen.getByRole('button', { name: 'Cast' }));

    // Maya has a photo: likeness is offered; 'automatic' is the default and clears the key.
    const maya = openCharacter('Maya');
    const likeness = within(maya).getByLabelText('Their photo on pages');
    expect(likeness).toHaveValue('auto');
    fireEvent.change(likeness, { target: { value: 'sheet_only' } });
    expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'character', id: 'ch_maya', patch: { likeness: 'sheet_only' } }]);
  });

  it('says what a change to their looks does, and promises a new picture only where the next redraw draws one', () => {
    const doc = makeSampleDoc();
    const current = { ...doc, cast: doc.cast.map((c) => ({ ...c, sheet: { ...c.sheet, specHash: sheetSpecHash(doc, c) } })) };
    const maya = current.cast.find((c) => c.id === 'ch_maya')!;
    const both = /the next redraw draws their picture first, then their pages/;
    const pagesOnly = 'Change how they look, and their pages need drawing again. Nothing is drawn until you ask.';
    expect(changeNote(current, maya)).toMatch(both);
    const uploaded = { ...maya, sheet: { ...maya.sheet, asset: asset('u/p/refs/maya.jpg', { source: 'upload' }) } };
    const goneBack = { ...maya, sheet: { ...maya.sheet, specHash: 'another' } };
    const oldBook = { ...maya, sheet: { ...maya.sheet, specHash: undefined } };
    for (const c of [uploaded, goneBack, oldBook, { ...maya, artSource: 'artwork' as const }, { ...maya, tier: 'extra' as const }]) {
      expect(changeNote({ ...current, cast: current.cast.map((x) => (x.id === c.id ? c : x)) }, c)).toBe(pagesOnly);
    }
    // On the page itself: no price in the sentence, whoever is looking.
    render(<CastTab studio={makeStudio(current)} doc={current} />);
    expect(within(openCharacter('Maya')).getByText(both)).not.toHaveTextContent(/[$¢]/);
  });

  it('castDetailPatch: same value sends nothing, defaults clear, out-of-range values are refused', () => {
    const c = { id: 'c', name: 'Bots', tier: 'support' as const, kind: 'robot' as const, count: 2, likeness: 'sheet_only' as const, look: { summary: '' }, refs: [], sheet: { status: 'none' as const, history: [] } };
    expect(castDetailPatch(c, 'kind', 'robot')).toBeNull();
    expect(castDetailPatch(c, 'kind', 'dragon')).toBeNull();
    expect(castDetailPatch(c, 'kind', 'person')).toEqual({ kind: null });
    expect(castDetailPatch(c, 'count', '2')).toBeNull();
    expect(castDetailPatch(c, 'count', '13')).toBeNull();
    expect(castDetailPatch(c, 'count', '1')).toEqual({ count: null });
    expect(castDetailPatch(c, 'likeness', 'auto')).toEqual({ likeness: null });
    expect(castDetailPatch(c, 'likeness', 'sheet_and_photo')).toEqual({ likeness: 'sheet_and_photo' });
    expect(castDetailPatch({ ...c, likeness: undefined }, 'likeness', 'auto')).toBeNull();
  });

  it('draws a missing sheet from the card and another from the page (the price is printed for this user)', () => {
    const studio = dollarStudio();
    const doc = studio.doc!;
    render(<CastTab studio={studio} doc={doc} />);
    const sheetUsd = estimateOne(doc, 'sheet', byokFromDoc(doc)).usd;
    const arjun = screen.getByRole('article', { name: 'Arjun' });
    expect(arjun).toHaveTextContent(`≈ ${formatUsd(sheetUsd)}`);
    // Each tap binds the price its button shows: a fresh price past it opens Approve instead of spending.
    fireEvent.click(within(arjun).getByRole('button', { name: 'Draw sheet for Arjun' }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'render_sheets', characterIds: ['ch_arjun'], force: true, quotedUsd: sheetUsd });
    // A drawn character's card has nothing to buy on it.
    expect(within(screen.getByRole('article', { name: 'Maya' })).queryByRole('button', { name: /Draw/ })).toBeNull();
    fireEvent.click(within(openCharacter('Maya')).getByRole('button', { name: 'Draw again' }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'render_sheets', characterIds: ['ch_maya'], force: true, quotedUsd: sheetUsd });
  });

  it('governed users read sheet prices as a share of their usage', () => {
    const studio = makeStudio(makeSampleDoc(), { caps: { ...DEFAULT_CAPS, usage: { governed: true, pctLeft: 90, exhausted: false, pctPerStandardPage: 2 } } });
    render(<CastTab studio={studio} doc={studio.doc!} />);
    const arjun = screen.getByRole('article', { name: 'Arjun' });
    expect(arjun).toHaveTextContent(/% of your usage/);
    expect(arjun).not.toHaveTextContent('$');
  });

  it('draws all missing lead and support sheets at once', () => {
    const doc = makeSampleDoc((d) => (d.cast[2].tier = 'support'));
    const studio = makeStudio(doc);
    render(<CastTab studio={studio} doc={doc} />);
    fireEvent.click(screen.getByRole('button', { name: 'Draw 2 sheets' }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'render_sheets', characterIds: ['ch_arjun', 'ch_vendor'], quotedUsd: estimateOne(doc, 'sheet', byokFromDoc(doc), 2).usd });
  });

  it('opens a character’s earlier pictures (v1 = oldest) in the shared version stack', () => {
    const studio = makeStudio();
    render(<CastTab studio={studio} doc={studio.doc!} />);
    fireEvent.click(within(openCharacter('Maya')).getByRole('button', { name: /Picture of Maya: 2 versions/ }));
    const dialog = screen.getByRole('dialog', { name: 'Picture of Maya · versions' });
    expect(within(dialog).getByRole('radio', { name: /^v2, current/ })).toBeInTheDocument();
    expect(within(dialog).getByRole('radio', { name: /^v1/ })).toBeInTheDocument();
  });

  it('confirms before removing a character, names the photos that go with them, and goes back to the wall', () => {
    const studio = makeStudio();
    render(<CastTab studio={studio} doc={studio.doc!} />);
    openCharacter('Maya');
    fireEvent.click(screen.getByRole('button', { name: 'Remove Maya' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('their reference photo goes with them');
    fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cast' }));
    openCharacter('Vendor');
    fireEvent.click(screen.getByRole('button', { name: 'Remove Vendor' }));
    expect(studio.patch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'character_remove', id: 'ch_vendor' }], { label: 'Remove Vendor' });
    expect(screen.queryByTestId('character-page')).toBeNull();
  });

  it('photos live in the shared strip: always an Add tile, the drawer on tap (no hover-only remove)', () => {
    const studio = makeStudio();
    render(<CastTab studio={studio} doc={studio.doc!} />);
    const maya = openCharacter('Maya');
    const strip = within(maya).getByRole('group', { name: 'MAYA reference photos' });
    expect(within(strip).getByRole('button', { name: /Photo 1 \(main\)/ })).toBeInTheDocument();
    expect(within(strip).getByRole('button', { name: /Add photos to/ })).toBeInTheDocument();
    expect(within(maya).queryByRole('button', { name: 'Remove reference' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cast' }));
    // Arjun has no photos yet, but can add some right there.
    expect(within(openCharacter('Arjun')).getByRole('button', { name: /Add photos to/ })).toBeInTheDocument();
  });

  it('a sheet drawn from older photos says so softly, with a priced redraw on their page', () => {
    const doc = makeSampleDoc((d) => {
      d.cast[0].sheet.refPaths = ['u/proj/refs/old.jpg'];
    });
    const studio = dollarStudio(doc);
    render(<CastTab studio={studio} doc={doc} />);
    expect(within(screen.getByRole('article', { name: 'Maya' })).getByText('From older photos')).toBeInTheDocument();
    const maya = openCharacter('Maya');
    expect(within(maya).getByTestId('older-photos-hint')).toBeInTheDocument();
    fireEvent.click(within(maya).getByRole('button', { name: 'Draw again' }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'render_sheets', characterIds: ['ch_maya'], force: true, quotedUsd: estimateOne(doc, 'sheet', byokFromDoc(doc)).usd });
  });

  it('a failed sheet is calm: when and why, Details on demand, Retry', () => {
    const doc = makeSampleDoc((d) => {
      d.cast[1].sheet = { status: 'failed', history: [], error: 'OpenRouter 429: rate limited upstream', updatedAt: SAMPLE_NOW - 60_000 };
    });
    const studio = makeStudio(doc);
    render(<CastTab studio={studio} doc={doc} />);
    const arjun = screen.getByRole('article', { name: 'Arjun' });
    const failed = within(arjun).getByRole('group', { name: /Arjun sheet: failed .* · rate limited/ });
    expect(failed).not.toHaveTextContent('OpenRouter 429');
    fireEvent.click(within(failed).getByRole('button', { name: 'Details' }));
    expect(failed).toHaveTextContent('OpenRouter 429: rate limited upstream');
    expect(within(arjun).queryByRole('alert')).toBeNull();
  });

  it('edits places and draws a location sheet', () => {
    const studio = makeStudio();
    render(<CastTab studio={studio} doc={studio.doc!} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open Spice market' }));
    const place = screen.getByTestId('place-page');
    edit(within(place).getByLabelText('Look'), 'Narrow lanes, hanging lamps');
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'place', id: 'pl_market', patch: { look: 'Narrow lanes, hanging lamps' } }]);
    fireEvent.click(within(place).getByRole('button', { name: 'Draw this place' }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'render_sheets', characterIds: ['pl_market'], force: true, quotedUsd: estimateOne(studio.doc!, 'place', byokFromDoc(studio.doc!)).usd });
  });

  it('adds a character, and opens its page once it is in the comic', () => {
    const studio = makeStudio();
    const { rerender } = render(<CastTab studio={studio} doc={studio.doc!} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add a character' }));
    const op = (studio.patch as ReturnType<typeof vi.fn>).mock.calls[0][0][0];
    expect(op).toMatchObject({ op: 'character', patch: { name: 'New character 4', tier: 'support' } });
    expect(op.id).toMatch(/^ch_/);
    const doc = makeSampleDoc((d) => d.cast.push({ id: op.id, name: 'New character 4', tier: 'support', look: { summary: '' }, refs: [], sheet: { status: 'none', history: [] } }));
    rerender(<CastTab studio={makeStudio(doc)} doc={doc} />);
    expect(screen.getByTestId('character-page')).toHaveAttribute('aria-label', 'New character 4');
  });

  it('a character opened from elsewhere (the side panel, the chat) shows their page; one who leaves the comic returns to the wall', () => {
    const studio = makeStudio();
    const { rerender } = render(<CastTab studio={studio} doc={studio.doc!} />);
    act(() => openSubject({ kind: 'character', id: 'ch_arjun' }));
    expect(screen.getByTestId('character-page')).toHaveAttribute('aria-label', 'Arjun');
    const without = makeSampleDoc((d) => (d.cast = d.cast.filter((c) => c.id !== 'ch_arjun')));
    rerender(<CastTab studio={makeStudio(without)} doc={without} />);
    expect(screen.queryByTestId('character-page')).toBeNull();
    expect(screen.getAllByTestId('character-card')).toHaveLength(2);
  });

  it('a blocked sheet is never an <img> and its URL is never requested', () => {
    const doc = makeSampleDoc((d) => {
      d.cast[0].sheet.asset = asset('u/proj/sheets/maya-v2.png', { w: 1536, h: 1024, safety: { assessed: 'X', by: 'check', at: SAMPLE_NOW } });
    });
    const studio = makeStudio(doc);
    render(<CastTab studio={studio} doc={doc} />);
    const maya = screen.getByRole('article', { name: 'Maya' });
    expect(within(maya).queryByRole('img', { name: 'Maya model sheet' })).toBeNull();
    expect(within(maya).getByRole('img', { name: 'Image withheld' })).toBeInTheDocument();
    expect(studio.urlFor).not.toHaveBeenCalledWith(expect.objectContaining({ path: 'u/proj/sheets/maya-v2.png' }), expect.anything());
  });

  it('shows the empty state with art when there is no cast yet', () => {
    const doc = makeSampleDoc((d) => (d.cast = []));
    render(<CastTab studio={makeStudio(doc)} doc={doc} />);
    expect(screen.getByText('No characters yet')).toBeInTheDocument();
    expect(document.querySelector('[data-empty-illustration="cast"] [data-empty-art="cast"]')).not.toBeNull();
  });
});

describe('StyleTab', () => {
  it('navigates your look, choosing a look and lettering with the keyboard without changing the comic', () => {
    const studio = makeStudio();
    render(<StyleTab studio={studio} doc={studio.doc!} />);
    const current = screen.getByRole('tab', { name: 'Your look' });
    current.focus();
    expect(screen.queryByRole('heading', { name: 'More looks' })).toBeNull();
    fireEvent.keyDown(current, { key: 'ArrowRight' });
    const looks = screen.getByRole('tab', { name: 'Choose a look' });
    expect(looks).toHaveFocus();
    expect(screen.getByRole('heading', { name: 'More looks' })).toBeInTheDocument();
    fireEvent.keyDown(looks, { key: 'End' });
    expect(screen.getByRole('tab', { name: 'Lettering' })).toHaveFocus();
    expect(screen.getByRole('radiogroup', { name: 'Lettering style' })).toBeInTheDocument();
    expect(studio.patch).not.toHaveBeenCalled();
    expect(studio.act).not.toHaveBeenCalled();
  });

  it('shows the picture of the chosen look and edits its words', () => {
    const studio = makeStudio();
    render(<StyleTab studio={studio} doc={studio.doc!} />);
    expect(screen.getByRole('img', { name: 'The look you chose' })).toHaveAttribute('src', 'https://cdn.test/u/proj/style/board.png');
    edit(screen.getByLabelText('How it is drawn'), 'Heavy brush inks, warm palette.');
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'style', patch: { spec: 'Heavy brush inks, warm palette.' } }]);
  });

  it('changes, removes and adds palette colours and takes a never off, each free with Undo', () => {
    const studio = makeStudio();
    render(<StyleTab studio={studio} doc={studio.doc!} />);
    fireEvent.click(screen.getByRole('button', { name: 'Change Red, #e63946' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'style', patch: { palette: ['#1d3557', '#f1faee'] } }], { label: 'Change the look' });
    expect(screen.getByText('Red removed from the palette')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Change Navy, #1d3557' }));
    fireEvent.change(screen.getByLabelText('Colour code'), { target: { value: '#2A9D8F' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set' }));
    expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'style', patch: { palette: ['#2a9d8f', '#e63946', '#f1faee'] } }], { label: 'Change the look' });
    fireEvent.click(screen.getByRole('button', { name: 'Add a colour' }));
    fireEvent.change(screen.getByLabelText('Colour code'), { target: { value: '#ffd166' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'style', patch: { palette: ['#1d3557', '#e63946', '#f1faee', '#ffd166'] } }], { label: 'Change the look' });
    fireEvent.click(screen.getByRole('button', { name: 'Allow photorealism' }));
    expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'style', patch: { avoid: [] } }], { label: 'Change the look' });
  });

  it('Your look shows the comic’s own drawn pages, whole, and opens one larger with a way to edit it', () => {
    const studio = makeStudio();
    render(<StyleTab studio={studio} doc={studio.doc!} />);
    const wall = screen.getByRole('list', { name: 'Your comic in this look' });
    const pictures = within(wall).getAllByRole('button');
    expect(pictures.map((b) => b.getAttribute('aria-label'))).toEqual(['See page 1 larger', 'See page 5 larger']);
    for (const img of within(wall).getAllByRole('img')) expect(img.className).toContain('object-contain');
    // No stock scene and no stage word beside it: the page says what is drawn.
    expect(document.querySelector('img[src^="/assets/"]')).toBeNull();
    expect(screen.queryByText('Drafted')).toBeNull();
    fireEvent.click(pictures[0]);
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Page 1' })).getByRole('button', { name: 'Edit this page' }));
    expect(studio.openPage).toHaveBeenCalledWith('pg_1');
  });

  it('shows each drawn look’s state: a finished one opens large and is used there, a failed one is calm with a priced Try again', async () => {
    const doc = makeSampleDoc((d) => {
      d.style.board = { path: 'u/other.png', source: 'generated', at: 0 };
      d.style.status = 'drafted';
      d.pages = [];
    });
    const studio = dollarStudio(doc);
    render(<StyleTab studio={studio} doc={doc} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Choose a look' }));
    const options = screen.getAllByTestId('style-option');
    expect(options.map((o) => o.getAttribute('data-status'))).toEqual(['ready', 'rendering', 'failed']);
    // One way to choose it: no button under the card, and a tap on the picture only shows it.
    expect(within(options[0]).queryByRole('button', { name: /^Use/ })).toBeNull();
    fireEvent.click(within(options[0]).getByRole('button', { name: 'See Heroic large' }));
    const viewer = await screen.findByRole('dialog', { name: 'Looks drawn for your story' });
    expect(studio.act).not.toHaveBeenCalled();
    fireEvent.click(within(viewer).getByRole('button', { name: 'Use this look' }));
    // Nothing is drawn, so there is nothing to ask: it is used at once.
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(studio.act).toHaveBeenCalledWith({ type: 'pick_style', optionId: 'so_a' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // One still drawing and one that failed have nothing to open and nothing to choose.
    for (const o of options.slice(1)) expect(within(o).queryByRole('button', { name: /^(See|Use)/ })).toBeNull();
    expect(within(options[2]).getByRole('group', { name: /Riso: failed · the model declined/ })).toBeInTheDocument();
    fireEvent.click(within(options[2]).getByRole('button', { name: /Try again · ≈ \$/ }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'render_style_options', directions: [{ name: 'Riso', spec: 'Two-color' }], quotedUsd: quoteStyleOptions(doc, 1, byokFromDoc(doc), true) });
  });

  it('marks the drawn look the book uses', () => {
    const studio = makeStudio();
    render(<StyleTab studio={studio} doc={studio.doc!} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Choose a look' }));
    const heroic = screen.getAllByTestId('style-option')[0];
    expect(within(heroic).getByText('Your look')).toBeInTheDocument();
    expect(within(heroic).getByRole('button', { name: 'Heroic, the look your book uses. See it large' })).toBeInTheDocument();
    expect(screen.getAllByTestId('style-option').filter((o) => within(o).queryByText('Your look'))).toHaveLength(1);
  });

  it('says "Your look" of the same picture the chat and the Book card mark, also when only its name and words say so', () => {
    const doc = makeSampleDoc((d) => {
      const [heroic] = d.style.options;
      d.style = { ...d.style, status: 'locked', board: undefined, name: heroic.name, spec: heroic.spec };
    });
    expect(chosenLookId(doc)).toBe('so_a');
    const { unmount } = render(<StyleTab studio={makeStudio(doc)} doc={doc} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Choose a look' }));
    expect(within(screen.getAllByTestId('style-option')[0]).getByText('Your look')).toBeInTheDocument();
    unmount();
    // A look the comic only drafted is nobody's choice yet, whatever its picture is.
    const drafted = makeSampleDoc((d) => ((d.style.status = 'drafted'), (d.style.board = d.style.options[0].render.asset)));
    render(<StyleTab studio={makeStudio(drafted)} doc={drafted} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Choose a look' }));
    expect(within(screen.getAllByTestId('style-option')[0]).queryByText('Your look')).toBeNull();
  });

  it('while the person’s drawings lead, a drawn look used before is not "Your look": it opens large and can be used again', async () => {
    const doc = makeSampleDoc((d) => {
      const [heroic] = d.style.options;
      d.style = { ...d.style, status: 'locked', name: heroic.name, spec: heroic.spec, board: heroic.render.asset, lead: 'samples', strength: 'exact', refs: [asset('u/style/d1.png')] };
    });
    const studio = makeStudio(doc, { caps: { ...DEFAULT_CAPS, styleSamples: true } });
    render(<StyleTab studio={studio} doc={doc} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Choose a look' }));
    expect(within(screen.getAllByTestId('style-option')[0]).queryByText('Your look')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'See Heroic large' }));
    expect(within(await screen.findByRole('dialog', { name: 'Looks drawn for your story' })).getByRole('button', { name: 'Use this look' })).toBeEnabled();
  });

  it('with pages drawn, using a look from its large picture asks once; Keep gives the picture the focus back, Switch uses it with Undo', async () => {
    const doc = makeSampleDoc((d) => {
      d.style.status = 'drafted';
      d.style.board = undefined;
      d.style.name = 'Ligne claire';
    });
    const entry = { forward: [{ op: 'style', patch: { status: 'locked', name: 'Heroic' } } as DocOp], inverse: [], label: 'look: Heroic' };
    const send = vi.fn(async () => ({ ok: true, gated: false }));
    const studio = makeStudio(doc, { act: send as unknown as StudioController['act'], undoEntries: () => [entry] });
    render(<StyleTab studio={studio} doc={doc} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Choose a look' }));
    const use = async () => {
      fireEvent.click(screen.getByRole('button', { name: 'See Heroic large' }));
      fireEvent.click(within(await screen.findByRole('dialog', { name: 'Looks drawn for your story' })).getByRole('button', { name: 'Use this look' }));
      return screen.findByRole('alertdialog', { name: 'Switch to Heroic?' });
    };
    const ask = await use();
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(within(ask).getByRole('button', { name: 'Keep Ligne claire' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'See Heroic large' })).toHaveFocus());
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(within(await use()).getByRole('button', { name: 'Switch look' }));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({ type: 'pick_style', optionId: 'so_a' });
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(studio.undo).toHaveBeenCalledTimes(1);
  });

  it('a comic with no look yet is offered the drawn looks, and one tap starts from one', () => {
    const doc = makeSampleDoc((d) => {
      d.pages = [];
      d.style = { status: 'empty', refs: [], options: [] };
    });
    const studio = makeStudio(doc);
    render(<StyleTab studio={studio} doc={doc} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Your look' }));
    const starters = screen.getByRole('region', { name: 'No look yet' });
    const tiles = within(within(starters).getAllByRole('list')[0]).getAllByRole('listitem');
    expect(tiles).toHaveLength(6);
    for (const tile of tiles) expect(tile.querySelector('img')).not.toBeNull();
    fireEvent.click(within(starters).getByRole('button', { name: /^Noir ink/ }));
    expect(studio.patch).toHaveBeenCalledWith(presetOps(doc, getStylePreset('noir-ink')!), { label: 'look: Noir ink' });
    expect(within(starters).getByRole('button', { name: /^See all \d+ looks$/ })).toBeInTheDocument();
  });

  it('page 1 in four looks once it is written: the looks by name, a page’s price each, and a tap opens the approval', () => {
    const doc = makeSampleDoc((d) => {
      d.pages.forEach((p) => (p.render = { status: 'none', history: [] }));
      d.style = { status: 'empty', refs: [], options: [] };
    });
    const studio = dollarStudio(doc);
    render(<StyleTab studio={studio} doc={doc} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Choose a look' }));
    const block = screen.getByRole('region', { name: 'Page 1 in 4 looks' });
    const looks = pageLooksOf(doc)!;
    for (const id of looks.presetIds) expect(block).toHaveTextContent(getStylePreset(id)!.name);
    const see = within(block).getByRole('button', { name: 'See the looks' });
    expect(see).toHaveAccessibleDescription(`≈ ${formatUsd(quoteStyleOptions(doc, 4, byokFromDoc(doc), true, undefined, 'page'))}`);
    fireEvent.click(see);
    expect(studio.act).toHaveBeenCalledWith({ ...looks, quotedUsd: 0 });
  });

  it('nothing offers to draw looks once pages are drawn', () => {
    const doc = makeSampleDoc((d) => (d.style.options = []));
    render(<StyleTab studio={dollarStudio(doc)} doc={doc} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Choose a look' }));
    expect(screen.queryByRole('button', { name: /^(Draw \d looks|See the looks)$/ })).toBeNull();
  });

  it('a page’s look that did not come out is tried again as that page, at a page’s price and shape', () => {
    const doc = makeSampleDoc((d) => {
      d.pages.forEach((p) => (p.render = { status: 'none', history: [] }));
      d.style.options = [{ id: 'lk', name: 'Riso', spec: 'Two-color', pageId: d.pages[0].id, pageSig: 'x', render: { status: 'failed', history: [], error: 'busy', updatedAt: 1 } }];
    });
    const studio = dollarStudio(doc);
    render(<StyleTab studio={studio} doc={doc} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Choose a look' }));
    fireEvent.click(within(screen.getByTestId('style-option')).getByRole('button', { name: /Try again/ }));
    expect(studio.act).toHaveBeenCalledWith({
      type: 'render_style_options',
      directions: [{ name: 'Riso', spec: 'Two-color' }],
      pageId: doc.pages[0].id,
      quotedUsd: quoteStyleOptions(doc, 1, byokFromDoc(doc), true, undefined, 'page')
    });
  });

  it('before the pages are written: quick samples with an honest price', () => {
    const doc = makeSampleDoc((d) => {
      d.style.options = [];
      d.pages = [];
      d.planStatus = 'none';
    });
    const studio = dollarStudio(doc);
    render(<StyleTab studio={studio} doc={doc} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Choose a look' }));
    // The boards and the writer call that proposes their directions, as the server estimates this action; the tap binds it.
    const exploreUsd = quoteStyleOptions(doc, STYLE_DIRECTIONS, byokFromDoc(doc), false);
    expect(exploreUsd).toBeGreaterThan(estimateOne(doc, 'style_option', byokFromDoc(doc), STYLE_DIRECTIONS).usd);
    const draw = screen.getByRole('button', { name: 'Draw 3 looks' });
    expect(draw).toHaveAccessibleDescription(`≈ ${formatUsd(exploreUsd)}`);
    fireEvent.click(draw);
    expect(studio.act).toHaveBeenCalledWith({ type: 'render_style_options', quotedUsd: exploreUsd });
  });

  it('asks once, calmly, before a look changes under drawn pages: what stays, and that nothing is redrawn', () => {
    const studio = makeStudio();
    const doc = studio.doc!;
    render(<StyleTab studio={studio} doc={doc} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Choose a look' }));
    const noir = screen.getByRole('button', { name: /^Noir ink/ });
    noir.focus();
    fireEvent.click(noir);
    expect(studio.patch).not.toHaveBeenCalled();
    const ask = screen.getByRole('alertdialog', { name: 'Switch to Noir ink?' });
    expect(ask).toHaveTextContent('2 pages stay exactly as drawn and are marked out of date. Nothing is redrawn until you ask. It replaces the look you chose.');
    expect(within(ask).getByRole('button', { name: 'Switch look' })).toHaveFocus();
    // Escape keeps the look and gives the focus back.
    fireEvent.keyDown(ask, { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(noir).toHaveFocus();
    fireEvent.click(noir);
    fireEvent.click(screen.getByRole('button', { name: 'Switch look' }));
    expect(studio.patch).toHaveBeenCalledWith(presetOps(doc, getStylePreset('noir-ink')!), { label: 'look: Noir ink' });
    expect(screen.getByRole('tab', { name: 'Your look' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });

  it('applies a look straight away when nothing is drawn; a look with no drawing is a swatch, not a picture', () => {
    const doc = makeSampleDoc((d) => ((d.style.status = 'empty'), (d.style.board = undefined), (d.style.presetId = undefined), (d.pages = [])));
    const studio = makeStudio(doc);
    render(<StyleTab studio={studio} doc={doc} />);
    const webtoon = screen.getByRole('button', { name: /^Webtoon/ });
    expect(webtoon.querySelector('img, svg')).toBeNull();
    expect(webtoon.querySelector('[data-colour-fields]')).not.toBeNull();
    fireEvent.click(webtoon);
    expect(studio.patch).toHaveBeenCalledWith(presetOps(doc, getStylePreset('webtoon-cel')!), { label: 'look: Webtoon' });
    expect(screen.getByRole('tab', { name: 'Your look' })).toHaveAttribute('aria-selected', 'true');
  });

  it('narrows the looks by colour and medium, and offers every look again when none is left', () => {
    const studio = makeStudio();
    render(<StyleTab studio={studio} doc={studio.doc!} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Choose a look' }));
    const names = () => [...document.querySelectorAll('[data-look-tile]')].map((el) => el.getAttribute('data-look-tile'));
    const all = names().length;
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Colour' })).getByRole('radio', { name: 'B&W' }));
    expect(names().length).toBeLessThan(all);
    for (const id of names()) expect(getStylePreset(id!)!.tags.colour).toBe('bw');
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Medium' })).getByRole('radio', { name: 'Print' }));
    if (!names().length) fireEvent.click(screen.getByRole('button', { name: 'Show every look' }));
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Colour' })).getByRole('radio', { name: 'Any colour' }));
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Medium' })).getByRole('radio', { name: 'Any medium' }));
    expect(names()).toHaveLength(all);
  });

  it('the style references are visible (the old bug) with their count and an Add tile', () => {
    const doc = makeSampleDoc((d) => {
      d.style.refs = [asset('u/proj/refs/style-1.jpg', { source: 'upload' }), asset('u/proj/refs/style-2.jpg', { source: 'upload' })];
    });
    const studio = makeStudio(doc);
    render(<StyleTab studio={studio} doc={doc} />);
    expect(screen.getByRole('heading', { name: 'Your style references (2/8)' })).toBeInTheDocument();
    const strip = screen.getByRole('group', { name: /reference photos/ });
    expect(within(strip).getAllByRole('button', { name: /^Photo \d/ })).toHaveLength(2);
    expect(within(strip).getByRole('button', { name: /Add photos to/ })).toBeInTheDocument();
  });

  it('a finished look above the comic rating stays behind the veil: never opened large, used only from its own small button', () => {
    const doc = makeSampleDoc((d) => {
      d.brief.audience = 'kids 6-9';
      d.style.board = { path: 'u/other.png', source: 'generated', at: 0 };
      d.style.options[0].render.asset = { ...d.style.options[0].render.asset!, safety: { assessed: 'PG-13', by: 'check', at: SAMPLE_NOW } };
    });
    const studio = makeStudio(doc);
    render(<StyleTab studio={studio} doc={doc} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Choose a look' }));
    const option = screen.getAllByTestId('style-option')[0];
    const show = within(option).getByRole('button', { name: 'Show' });
    expect(show.parentElement?.closest('button')).toBeNull();
    fireEvent.click(show);
    expect(within(option).queryByRole('button', { name: /^See .* large/ })).toBeNull();
    expect(studio.act).not.toHaveBeenCalled();
    // Still pickable from its own button, asked about like any other.
    fireEvent.click(within(option).getByRole('button', { name: 'Use the Heroic look' }));
    fireEvent.click(screen.getByRole('button', { name: 'Switch look' }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'pick_style', optionId: 'so_a' });
  });

  it('picks the lettering preset for the whole comic (free, undoable)', () => {
    const studio = makeStudio();
    render(<StyleTab studio={studio} doc={studio.doc!} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Lettering' }));
    const gallery = screen.getByRole('radiogroup', { name: 'Lettering style' });
    fireEvent.click(within(gallery).getByRole('radio', { name: /Manga/ }));
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'letter_style', patch: { presetId: 'manga', keepOverrides: false, auto: null } }], { label: 'Change lettering style', coalesce: 'lettering-style' });
  });
});

describe('ReaderTab', () => {
  it('reads the comic with full screen, Share & export and reader-look actions', () => {
    const studio = makeStudio();
    render(<ReaderTab studio={studio} doc={studio.doc!} />);
    expect(screen.getByTestId('comic-reader')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Read full screen' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Share & export' }));
    const sheet = screen.getByTestId('share-export-sheet');
    for (const name of [/^Print/, /^PDF/, /^PNG pages/, /^Share…/, /^Preview as reader/]) expect(within(sheet).getByRole('button', { name })).toBeEnabled();
    expect(within(sheet).getByRole('group', { name: 'Motion comic format' })).toBeInTheDocument();
  });

  it('the root fills the board instead of forcing a 520 px height', () => {
    const studio = makeStudio();
    const { container } = render(<ReaderTab studio={studio} doc={studio.doc!} />);
    const root = container.querySelector('[data-reader-tab]') as HTMLElement;
    expect(root.className).toContain('h-full');
    expect(root.className).toContain('min-h-0');
    expect(root.className).not.toContain('min-h-[520px]');
  });

  it('offers nothing to export until something is drawn', () => {
    const doc = makeSampleDoc((d) => d.pages.forEach((p) => (p.render = { status: 'none', history: [] })));
    render(<ReaderTab studio={makeStudio(doc)} doc={doc} />);
    expect(screen.getByText('Nothing to read yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Share & export' })).toBeNull();
  });

  it('reports a blocked print window', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const studio = makeStudio();
    render(<ReaderTab studio={studio} doc={studio.doc!} />);
    fireEvent.click(screen.getByRole('button', { name: 'Share & export' }));
    fireEvent.click(within(screen.getByTestId('share-export-sheet')).getByRole('button', { name: /^Print/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Allow pop-ups/);
    expect(open).toHaveBeenCalled();
  });

  it('"Read full screen" opens the immersive reader from the click; it closes back to the tab', () => {
    const studio = makeStudio();
    render(<ReaderTab studio={studio} doc={studio.doc!} />);
    fireEvent.click(screen.getByRole('button', { name: 'Read full screen' }));
    const reader = document.body.querySelector('.gesture-root');
    expect(reader).not.toBeNull();
  });

  it('a reader request (chip, card, director) opens the immersive reader once', () => {
    const request: ReaderRequest = { seq: 1, immersive: true, guided: false };
    const studio = makeStudio(makeSampleDoc(), { readerRequest: request });
    const { unmount } = render(<ReaderTab studio={studio} doc={studio.doc!} />);
    expect(document.body.querySelector('.gesture-root')).not.toBeNull();
    unmount();
    // Remounting the tab with the same (answered) request does not reopen it.
    render(<ReaderTab studio={studio} doc={studio.doc!} />);
    expect(document.body.querySelector('.gesture-root')).toBeNull();
  });

  it('a share request (an open_share nobody else answered) opens the Share sheet once, not the reader', () => {
    const request: ReaderRequest = { seq: 1, immersive: false, guided: false, share: true };
    const studio = makeStudio(makeSampleDoc(), { readerRequest: request });
    const { unmount } = render(<ReaderTab studio={studio} doc={studio.doc!} />);
    expect(screen.getByRole('dialog', { name: /^Share/ })).toBeInTheDocument();
    expect(document.body.querySelector('.gesture-root')).toBeNull();
    unmount();
    render(<ReaderTab studio={studio} doc={studio.doc!} />);
    expect(screen.queryByRole('dialog', { name: /^Share/ })).toBeNull();
  });

  it('"Preview as reader" opens the live link in this tab once published', () => {
    const assign = vi.fn();
    const location = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { ...location, assign } });
    const doc = makeSampleDoc((d) => {
      d.publication = { visibility: 'unlisted', status: 'live', slug: 'Ab3dEf6hIj9kLm2nOp5q', publishedRev: 3, publishedAt: SAMPLE_NOW, languages: ['en'] };
    });
    const studio = makeStudio(doc);
    render(<ReaderTab studio={studio} doc={doc} />);
    fireEvent.click(screen.getByRole('button', { name: 'Share & export' }));
    const sheet = screen.getByTestId('share-export-sheet');
    expect(within(sheet).getByRole('button', { name: /^Copy link/ })).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole('button', { name: /^Preview as reader/ }));
    Object.defineProperty(window, 'location', { configurable: true, value: location });
    expect(assign).toHaveBeenCalledWith(expect.stringMatching(/\/c\/Ab3dEf6hIj9kLm2nOp5q$/));
  });

  it('share and export status still shows under StrictMode (the dev re-mount must not mute it)', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(async () => undefined) } });
    const doc = makeSampleDoc((d) => {
      d.publication = { visibility: 'unlisted', status: 'live', slug: 'Ab3dEf6hIj9kLm2nOp5q', publishedRev: 3, publishedAt: SAMPLE_NOW, languages: ['en'] };
    });
    const studio = makeStudio(doc);
    render(
      <React.StrictMode>
        <ReaderTab studio={studio} doc={doc} />
      </React.StrictMode>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Share & export' }));
    fireEvent.click(within(screen.getByTestId('share-export-sheet')).getByRole('button', { name: /^Copy link/ }));
    expect(await screen.findByText(/Link copied — anyone with it can read/)).toBeInTheDocument();
    delete (navigator as { clipboard?: unknown }).clipboard;
  });

  it('only an http(s) share link is ever opened or copied', () => {
    const doc = makeSampleDoc((d) => {
      d.publication = { visibility: 'unlisted', status: 'live', slug: 'Ab3dEf6hIj9kLm2nOp5q', publishedRev: 3, publishedAt: SAMPLE_NOW, languages: ['en'] };
    });
    expect(liveShareUrl({ doc, publication: { url: 'https://comics.example/c/Ab3dEf6hIj9kLm2nOp5q' } as never })).toBe('https://comics.example/c/Ab3dEf6hIj9kLm2nOp5q');
    const fallback = liveShareUrl({ doc, publication: { url: 'javascript:alert(1)' } as never });
    expect(fallback).toMatch(/^https?:\/\/.*\/c\/Ab3dEf6hIj9kLm2nOp5q$/);
    expect(liveShareUrl({ doc: makeSampleDoc(), publication: null as never })).toBeUndefined();
  });

  it('the reader look panel scrolls inside a capped height (never clipped on a short board)', () => {
    const studio = makeStudio();
    render(<ReaderTab studio={studio} doc={studio.doc!} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reader look' }));
    const panel = screen.getByRole('region', { name: 'Reader look' });
    expect(panel.className).toContain('max-h-[55%]');
    expect(panel.className).toContain('overflow-y-auto');
  });

  it('the reader look writes the reader op (free) and clears text with null', () => {
    const studio = makeStudio();
    render(<ReaderTab studio={studio} doc={studio.doc!} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reader look' }));
    const panel = screen.getByRole('region', { name: 'Reader look' });
    // The creator's page turn: Flip first; a comic that never chose (its stored 'paper' is the old default) shows Flip.
    expect(within(within(panel).getByRole('radiogroup', { name: 'Page turn' })).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Flip', 'Paper', 'Slide', 'Fade']);
    expect(within(panel).getByRole('radio', { name: 'Flip' })).toBeChecked();
    fireEvent.click(within(panel).getByRole('radio', { name: 'Fade' }));
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'reader', patch: { turn: 'fade', turnChosen: true } }], { label: 'Change page turn' });
    fireEvent.click(within(panel).getByRole('switch', { name: 'Paper texture' }));
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'reader', patch: { paperTexture: false } }], { label: 'Change reader look' });
    edit(within(panel).getByLabelText('End card line'), 'By the Rao family');
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'reader', patch: { credits: 'By the Rao family' } }], { label: 'Change reader look' });
  });

  it('tapping the page turn readers already get stores nothing; picking the paper turn on an old comic stores it', () => {
    // An old comic: the stored 'paper' without turnChosen is no choice, and reads as the flip.
    const legacy = makeSampleDoc((d) => {
      d.reader = { ...d.reader!, turn: 'paper' };
      delete d.reader.turnChosen;
    });
    const studio = makeStudio(legacy);
    const { unmount } = render(<ReaderTab studio={studio} doc={legacy} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reader look' }));
    let panel = screen.getByRole('region', { name: 'Reader look' });
    fireEvent.click(within(panel).getByRole('radio', { name: 'Flip' }));
    expect(studio.patch, 'no undo step and no change to republish').not.toHaveBeenCalled();
    fireEvent.click(within(panel).getByRole('radio', { name: 'Paper' }));
    expect(studio.patch).toHaveBeenCalledTimes(1);
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'reader', patch: { turn: 'paper', turnChosen: true } }], { label: 'Change page turn' });
    unmount();
    // An old comic that stored slide (always a choice) keeps it unmarked: tapping Slide adds no mark either.
    const slide = makeSampleDoc((d) => {
      d.reader = { ...d.reader!, turn: 'slide' };
      delete d.reader.turnChosen;
    });
    const studio2 = makeStudio(slide);
    render(<ReaderTab studio={studio2} doc={slide} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reader look' }));
    panel = screen.getByRole('region', { name: 'Reader look' });
    expect(within(panel).getByRole('radio', { name: 'Slide' })).toBeChecked();
    fireEvent.click(within(panel).getByRole('radio', { name: 'Slide' }));
    expect(studio2.patch).not.toHaveBeenCalled();
  });

  it('switches the reading language when the comic has editions, and exports that edition', () => {
    const doc = makeSampleDoc((d) => {
      d.i18n = { editions: { te: edition('te') }, glossary: [] };
    });
    const studio = makeStudio(doc);
    render(<ReaderTab studio={studio} doc={doc} />);
    const group = screen.getByRole('radiogroup', { name: 'Reading language' });
    fireEvent.click(within(group).getByRole('radio', { name: /Telugu/ }));
    // Untranslated lines are shown honestly in the original language.
    expect(screen.getByText(/still shown in English — not translated yet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Share & export' }));
    expect(screen.getByTestId('share-export-sheet')).toHaveTextContent('Download · Telugu edition');
  });
});
