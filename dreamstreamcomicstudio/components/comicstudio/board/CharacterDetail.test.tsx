import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { castSwipeStep, CharacterDetail } from './CharacterDetail';
import { __resetFeel } from '../mobile/feedback';
import { CastTab } from './CastTab';
import { closeSubject } from './openSubject';
import { asset, makeSampleDoc, makeStudio } from './__fixtures__/sampleDoc';

afterEach(() => {
  vi.restoreAllMocks();
  delete (navigator as unknown as { vibrate?: unknown }).vibrate;
  __resetFeel();
});

/** A card in the chat opens it (conversation/cards/CastCard.tsx): one button standing for that card. */
const FromAButton: React.FC<{ studio: ReturnType<typeof makeStudio> }> = ({ studio }) => {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        View Maya
      </button>
      {open && <CharacterDetail studio={studio} characterId="ch_maya" onClose={() => setOpen(false)} />}
    </>
  );
};

describe('Character inspection', () => {
  it('opens the full sheet, switches references without editing, and restores opener focus', async () => {
    const studio = makeStudio();
    render(<FromAButton studio={studio} />);
    const opener = screen.getByRole('button', { name: 'View Maya' });
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Maya' });
    expect(within(dialog).getByRole('img', { name: 'Maya — model sheet' })).toHaveAttribute('src', 'https://cdn.test/u/proj/sheets/maya-v2.png');
    expect(within(dialog).getByText('scar on left eyebrow')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reference photo 1' }));
    expect(within(dialog).getByRole('img', { name: 'Maya — reference photo 1' })).toHaveAttribute('src', 'https://cdn.test/u/proj/refs/maya.jpg');
    expect(studio.patch).not.toHaveBeenCalled();
    expect(studio.act).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(opener).toHaveFocus();
  });

  it('browses the whole cast with buttons and the strip, keeps each character’s portrait choice, and restores the opener', async () => {
    const studio = makeStudio();
    render(<FromAButton studio={studio} />);
    const opener = screen.getByRole('button', { name: 'View Maya' });
    opener.focus();
    fireEvent.click(opener);
    fireEvent.click(screen.getByRole('button', { name: 'Reference photo 1' }));
    expect(screen.getByRole('button', { name: 'Previous character' })).toBeDisabled();
    expect(screen.getByTestId('cast-position')).toHaveTextContent('Maya, character 1 of 3');
    fireEvent.click(screen.getByRole('button', { name: 'Next character' }));
    const arjun = screen.getByRole('dialog', { name: 'Arjun' });
    expect(within(arjun).getByText(/No portrait yet/)).toBeInTheDocument();
    expect(within(arjun).queryByRole('img', { name: /Maya/ })).toBeNull();
    expect(screen.getByTestId('cast-position')).toHaveTextContent('Arjun, character 2 of 3');
    // The strip: the current character is marked, arrows, Home and End move along it with focus.
    const strip = within(arjun).getByRole('group', { name: 'Characters' });
    expect(within(strip).getByRole('button', { name: 'Arjun' })).toHaveAttribute('aria-current', 'true');
    fireEvent.keyDown(within(strip).getByRole('button', { name: 'Arjun' }), { key: 'Home' });
    expect(screen.getByRole('dialog', { name: 'Maya' })).toBeInTheDocument();
    // Maya kept the reference photo chosen before browsing away.
    expect(screen.getByRole('img', { name: 'Maya — reference photo 1' })).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Characters' })).getByRole('button', { name: 'Maya' })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('group', { name: 'Characters' }), { key: 'End' });
    expect(screen.getByRole('dialog', { name: 'Vendor' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next character' })).toBeDisabled();
    fireEvent.keyDown(screen.getByRole('group', { name: 'Characters' }), { key: 'ArrowLeft' });
    expect(screen.getByRole('dialog', { name: 'Arjun' })).toBeInTheDocument();
    expect(studio.patch).not.toHaveBeenCalled();
    expect(studio.act).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it('an arrow that reaches the end of the cast hands its focus to the other arrow', () => {
    const studio = makeStudio();
    render(<CharacterDetail studio={studio} characterId={studio.doc!.cast[1].id} onClose={() => {}} />);
    const prev = screen.getByRole('button', { name: 'Previous character' });
    const next = screen.getByRole('button', { name: 'Next character' });
    next.focus();
    fireEvent.click(next);
    expect(next).toBeDisabled();
    expect(prev).toHaveFocus();
    fireEvent.click(prev);
    fireEvent.click(prev);
    expect(prev).toBeDisabled();
    expect(next).toHaveFocus();
  });

  it('each character keeps its own tab; saved sheets are that character’s own VersionStack; Edit opens the one shown', async () => {
    const doc = makeSampleDoc((d) => { d.pages = []; });
    const studio = makeStudio(doc);
    render(<CharacterDetail studio={studio} characterId="ch_maya" onClose={() => {}} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Saved sheets (2)' }));
    expect(screen.getByRole('button', { name: 'Older version' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next character' }));
    // Arjun opens on his own (default) tab, with his own sheets.
    expect(screen.getByRole('tab', { name: 'Portrait & details' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('tab', { name: 'Saved sheets (0)' }));
    expect(screen.queryByRole('button', { name: 'Older version' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Previous character' }));
    // Back on Maya: her tab is the one she was left on.
    expect(screen.getByRole('tab', { name: 'Saved sheets (2)' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Next character' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit character' }));
    expect(studio.setTab).toHaveBeenCalledWith('cast');
  });

  it('a sideways swipe on the portrait browses with the lift tick; past the end it nudges instead', () => {
    const vibrate = vi.fn(() => true);
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true, writable: true });
    const studio = makeStudio();
    render(<CharacterDetail studio={studio} characterId="ch_maya" onClose={() => {}} />);
    const portrait = screen.getByRole('img', { name: 'Maya — model sheet' }).closest('[class*="pan-y"]') as HTMLElement;
    const swipe = (from: number, to: number) => {
      fireEvent.pointerDown(portrait, { isPrimary: true, button: 0, pointerId: 1, clientX: from, clientY: 100 });
      fireEvent.pointerUp(portrait, { pointerId: 1, clientX: to, clientY: 104 });
    };
    swipe(300, 200);
    expect(screen.getByRole('dialog', { name: 'Arjun' })).toBeInTheDocument();
    expect(vibrate).toHaveBeenLastCalledWith(8);
    swipe(200, 300);
    expect(screen.getByRole('dialog', { name: 'Maya' })).toBeInTheDocument();
    // Past the first character: nothing changes, the portrait nudges (refuse).
    swipe(200, 300);
    expect(screen.getByRole('dialog', { name: 'Maya' })).toBeInTheDocument();
    expect(portrait.className).toContain('ds-refuse');
  });

  it('only a long, mostly sideways move is a swipe', () => {
    expect(castSwipeStep(-60, 5)).toBe(1);
    expect(castSwipeStep(60, 5)).toBe(-1);
    expect(castSwipeStep(-30, 0)).toBe(0);
    expect(castSwipeStep(-60, 50)).toBe(0);
  });

  it('the character shown leaves the comic: the nearest one still in the cast takes its place, and it says why', () => {
    const without = (ids: string[]) => makeStudio(makeSampleDoc((d) => { d.cast = d.cast.filter((c) => !ids.includes(c.id)); }));
    const { rerender } = render(<CharacterDetail studio={makeStudio()} characterId="ch_arjun" onClose={() => {}} />);
    expect(screen.getByRole('dialog', { name: 'Arjun' })).toBeInTheDocument();
    // Arjun is removed (a Director edit, his add undone, another tab): the one after him slides in.
    rerender(<CharacterDetail studio={without(['ch_arjun'])} characterId="ch_arjun" onClose={() => {}} />);
    expect(screen.getByRole('dialog', { name: 'Vendor' })).toBeInTheDocument();
    expect(screen.getByTestId('cast-left')).toHaveTextContent('Arjun is no longer in the comic.');
    expect(screen.getByTestId('cast-position')).toHaveTextContent('Arjun is no longer in the comic. Vendor, character 2 of 2');
    expect(within(screen.getByRole('group', { name: 'Characters' })).getByRole('button', { name: 'Vendor' })).toHaveAttribute('aria-current', 'true');
    // Browsing goes on; the note goes once you move.
    fireEvent.click(screen.getByRole('button', { name: 'Previous character' }));
    expect(screen.getByRole('dialog', { name: 'Maya' })).toBeInTheDocument();
    expect(screen.queryByTestId('cast-left')).toBeNull();
    // The last one shown leaves: the new last takes its place.
    fireEvent.click(screen.getByRole('button', { name: 'Next character' }));
    rerender(<CharacterDetail studio={without(['ch_arjun', 'ch_vendor'])} characterId="ch_arjun" onClose={() => {}} />);
    expect(screen.getByRole('dialog', { name: 'Maya' })).toBeInTheDocument();
    expect(screen.getByTestId('cast-left')).toHaveTextContent('Vendor is no longer in the comic.');
    // Only an empty cast has nothing to show.
    rerender(<CharacterDetail studio={without(['ch_arjun', 'ch_vendor', 'ch_maya'])} characterId="ch_arjun" onClose={() => {}} />);
    expect(screen.getByText('This character is no longer in the comic.')).toBeInTheDocument();
  });

  it('a cast of one: no browsing controls', () => {
    const doc = makeSampleDoc((d) => { d.cast = d.cast.slice(0, 1); });
    const studio = makeStudio(doc);
    render(<CharacterDetail studio={studio} characterId="ch_maya" onClose={() => {}} />);
    expect(screen.queryByRole('group', { name: 'Characters' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Next character' })).toBeNull();
  });

  it('a character without art says so, and Edit character opens their own page in the Cast tab', () => {
    const studio = makeStudio();
    render(<CharacterDetail studio={studio} characterId="ch_arjun" onClose={() => {}} />);
    expect(screen.getByRole('dialog', { name: 'Arjun' })).toHaveTextContent('No portrait yet');
    fireEvent.click(screen.getByRole('button', { name: 'Edit character' }));
    expect(studio.setTab).toHaveBeenCalledWith('cast');
    const tab = render(<CastTab studio={studio} doc={studio.doc!} />);
    expect(within(tab.container).getByTestId('character-page')).toHaveAttribute('aria-label', 'Arjun');
    expect(studio.patch).not.toHaveBeenCalled();
    closeSubject();
  });

  it('selects a saved sheet through the existing free restore and Undo pipeline', () => {
    const doc = makeSampleDoc((d) => { d.pages = []; });
    const studio = makeStudio(doc);
    render(<CharacterDetail studio={studio} characterId="ch_maya" onClose={() => {}} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Saved sheets (2)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Older version' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use v1 · Free' }));
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'render_use', target: { kind: 'sheet', id: 'ch_maya' }, path: 'u/proj/sheets/maya-v1.png', at: expect.any(Number) }], expect.objectContaining({ label: 'Use version' }));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'render_use', target: { kind: 'sheet', id: 'ch_maya' }, path: 'u/proj/sheets/maya-v2.png', at: expect.any(Number) }], expect.anything());
    expect(studio.act).not.toHaveBeenCalled();
  });

  it('never requests blocked art and still allows inspecting a safe reference', () => {
    const doc = makeSampleDoc((d) => { d.cast[0].sheet.asset = asset('u/proj/blocked.png', { safety: { assessed: 'X', at: 1 } as never }); });
    const studio = makeStudio(doc);
    render(<CharacterDetail studio={studio} characterId="ch_maya" onClose={() => {}} />);
    expect(screen.queryByRole('img', { name: 'Maya — model sheet' })).toBeNull();
    expect(studio.urlFor).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Reference photo 1' }));
    expect(screen.getByRole('img', { name: 'Maya — reference photo 1' })).toBeInTheDocument();
  });
});
