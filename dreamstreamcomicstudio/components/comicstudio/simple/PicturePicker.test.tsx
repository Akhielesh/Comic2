// KID-4 (docs/features/simple-creation.md § The Book card): the Book card's pickers. A phone opens the studio's
// BottomSheet (its detents, scrim, Esc and focus back on the tile); a tablet or a desktop opens the ds Popover beside
// the tile. The choices are one radiogroup of picture tiles: one tab stop, arrows move (mirrored right to left), Home
// and End jump, a press picks. Synthetic data only.
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { PicturePicker, PickerTiles, type PickerTile } from './PicturePicker';

afterEach(cleanup);

const PHONE = formFactorFor({ w: 390, h: 844, coarse: true });
const DESKTOP = formFactorFor({ w: 1440, h: 900, coarse: false });

const tilesOf = (onPick: (id: string) => void, on = 'b'): PickerTile[] =>
  ['a', 'b', 'c'].map((id) => ({ id, label: `Tile ${id}`, line: `about ${id}`, art: <span>{id}</span>, on: id === on, onPick: () => onPick(id) }));

const Harness: React.FC<{ onPick: (id: string) => void }> = ({ onPick }) => {
  const [open, setOpen] = useState(false);
  return (
    <PicturePicker
      title="How long"
      open={open}
      onOpenChange={setOpen}
      trigger={(t) => (
        <button type="button" {...t}>
          Length
        </button>
      )}
    >
      <PickerTiles label="Lengths" tiles={tilesOf(onPick)} />
    </PicturePicker>
  );
};

describe('PicturePicker', () => {
  it('a phone opens the bottom sheet; Escape closes it and focus goes back to the tile', async () => {
    render(
      <FormFactorProvider value={PHONE}>
        <Harness onPick={() => undefined} />
      </FormFactorProvider>
    );
    const tile = screen.getByRole('button', { name: 'Length' });
    expect(tile).toHaveAttribute('aria-haspopup', 'dialog');
    tile.focus();
    fireEvent.click(tile);
    const dialog = await screen.findByRole('dialog', { name: 'How long' });
    expect(dialog.querySelector('[data-picture-picker="sheet"]')).not.toBeNull();
    expect(tile).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(document.activeElement ?? dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'How long' })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(tile));
  });

  it('a desktop opens a popover beside the tile', async () => {
    render(
      <FormFactorProvider value={DESKTOP}>
        <Harness onPick={() => undefined} />
      </FormFactorProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Length' }));
    const dialog = await screen.findByRole('dialog', { name: 'How long' });
    expect(dialog).toHaveAttribute('data-picture-picker', 'popover');
  });
});

describe('PickerTiles', () => {
  it('one tab stop on the checked tile; arrows, Home and End move; a press picks', () => {
    const onPick = vi.fn();
    render(<PickerTiles label="Lengths" tiles={tilesOf(onPick)} />);
    const group = screen.getByRole('radiogroup', { name: 'Lengths' });
    const radios = within(group).getAllByRole('radio');
    expect(radios.map((r) => r.getAttribute('tabindex'))).toEqual(['-1', '0', '-1']);
    expect(radios[1]).toHaveAttribute('aria-checked', 'true');
    expect(radios[0]).toHaveAccessibleName('Tile a · about a');
    radios[1].focus();
    fireEvent.keyDown(radios[1], { key: 'ArrowRight' });
    expect(document.activeElement).toBe(radios[2]);
    fireEvent.keyDown(radios[2], { key: 'ArrowRight' });
    expect(document.activeElement).toBe(radios[0]);
    fireEvent.keyDown(radios[0], { key: 'End' });
    expect(document.activeElement).toBe(radios[2]);
    fireEvent.keyDown(radios[2], { key: 'Home' });
    expect(document.activeElement).toBe(radios[0]);
    fireEvent.click(radios[0]);
    expect(onPick).toHaveBeenCalledWith('a');
  });

  it('right to left, the arrow that points forward is the left one', () => {
    render(
      <div dir="rtl">
        <PickerTiles label="Lengths" tiles={tilesOf(() => undefined)} />
      </div>
    );
    const radios = screen.getAllByRole('radio');
    radios[1].focus();
    fireEvent.keyDown(radios[1], { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(radios[2]);
  });

  it('disabled while a pick is saving', () => {
    render(<PickerTiles label="Lengths" tiles={tilesOf(() => undefined)} disabled />);
    for (const r of screen.getAllByRole('radio')) expect(r).toBeDisabled();
  });
});
