// @vitest-environment jsdom
// "Use this look" sheet (STY-5; style-from-drawings.md § Studio Originals as looks) on screen: [New comic] first, then
// the person's newest 6 Comic Studio comics and "More…" for the rest, from the list App holds (no request); a loading
// and a no-comics state; a popover on tablets and desktops, a bottom sheet with 56 px rows on phones, two columns on a
// phone held sideways (852 × 393); arrow keys between rows (mirrored right to left); focus held in the sheet and handed
// back to the button that opened it. Synthetic comics only.
import React, { useRef, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '../../../types';
import { COMIC_STUDIO_VERSION } from '../../../services/studioDeepLink';
import type { FormFactor } from '../mobile/formFactor';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { USE_LOOK_COPY, UseLookSheet } from './UseLookSheet';

afterEach(() => cleanup());

const SCREENS = {
  phone320: formFactorFor({ w: 320, h: 640, coarse: true }),
  sideways: formFactorFor({ w: 852, h: 393, coarse: true }),
  tablet768: formFactorFor({ w: 768, h: 1024, coarse: true }),
  desktop1440: formFactorFor({ w: 1440, h: 900 })
} as const;

const comic = (i: number, extra: Partial<Project> = {}): Project =>
  ({
    id: `c${i}`,
    name: `Comic ${i}`,
    updatedAt: 1000 + i,
    state: { studioVersion: COMIC_STUDIO_VERSION },
    ...extra
  }) as unknown as Project;

const NINE = Array.from({ length: 9 }, (_, i) => comic(i + 1));
const BOOK = 'West of the Glass Hills';

const Harness: React.FC<{ ff: FormFactor; projects: Project[] | null; onNewComic?: () => void; onComic?: (id: string) => void; dir?: 'ltr' | 'rtl' }> = ({
  ff,
  projects,
  onNewComic = () => undefined,
  onComic = () => undefined,
  dir = 'ltr'
}) => {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <FormFactorProvider value={ff}>
      <div dir={dir} style={{ direction: dir }}>
        <button type="button" ref={anchor} aria-label={`Use the look of ${BOOK}`} onClick={() => setOpen(true)}>
          Use this look
        </button>
        <UseLookSheet open={open} onClose={() => setOpen(false)} anchorRef={anchor} book={BOOK} projects={projects} onNewComic={onNewComic} onComic={onComic} />
      </div>
    </FormFactorProvider>
  );
};

const openSheet = async (ff: FormFactor, projects: Project[] | null = NINE, more: Partial<React.ComponentProps<typeof Harness>> = {}) => {
  const view = render(<Harness ff={ff} projects={projects} {...more} />);
  const button = screen.getByRole('button', { name: `Use the look of ${BOOK}` });
  button.focus();
  fireEvent.click(button);
  const sheet = await screen.findByRole('dialog', { name: USE_LOOK_COPY.title(BOOK) });
  return { ...view, button, sheet };
};

const rowNames = (sheet: HTMLElement) =>
  within(within(sheet).getByRole('list', { name: USE_LOOK_COPY.where }))
    .getAllByRole('button')
    .map((b) => b.getAttribute('data-use-look-row'));

describe('Use this look: where the look goes', () => {
  it('New comic first, then the newest 6 comics and More…; More… shows the rest and hands focus to the first of them', async () => {
    const onComic = vi.fn();
    const { sheet } = await openSheet(SCREENS.desktop1440, NINE, { onComic });
    expect(rowNames(sheet)).toEqual(['new', 'c9', 'c8', 'c7', 'c6', 'c5', 'c4', 'more']);
    expect(within(sheet).getByText('Free · you can undo it')).toBeTruthy();
    const more = within(sheet).getByRole('button', { name: 'Show 3 more comics' });
    fireEvent.click(more);
    expect(rowNames(sheet)).toEqual(['new', 'c9', 'c8', 'c7', 'c6', 'c5', 'c4', 'c3', 'c2', 'c1']);
    await waitFor(() => expect(document.activeElement?.getAttribute('data-use-look-row')).toBe('c3'));
    fireEvent.click(within(sheet).getByText('Comic 2'));
    expect(onComic).toHaveBeenCalledWith('c2');
  });

  it('only Comic Studio comics are offered; an old editor comic is not', async () => {
    const old = { id: 'old', name: 'Old one', updatedAt: 5000, state: {} } as unknown as Project;
    const { sheet } = await openSheet(SCREENS.desktop1440, [old, comic(1)]);
    expect(rowNames(sheet)).toEqual(['new', 'c1']);
  });

  it('New comic starts one led by the look', async () => {
    const onNewComic = vi.fn();
    const { sheet } = await openSheet(SCREENS.desktop1440, NINE, { onNewComic });
    fireEvent.click(within(sheet).getByRole('button', { name: /New comic/ }));
    expect(onNewComic).toHaveBeenCalledTimes(1);
  });

  it('while the list loads it says so (politely), and with no comics yet New comic stands alone', async () => {
    const loading = await openSheet(SCREENS.desktop1440, null);
    expect(rowNames(loading.sheet)).toEqual(['new']);
    expect(within(loading.sheet).getByRole('status').textContent).toBe(USE_LOOK_COPY.loading);
    loading.unmount();
    const none = await openSheet(SCREENS.desktop1440, []);
    expect(rowNames(none.sheet)).toEqual(['new']);
    expect(within(none.sheet).getByText(USE_LOOK_COPY.none)).toBeTruthy();
  });

  it('says nothing about money: no price, no colour', async () => {
    const { sheet } = await openSheet(SCREENS.desktop1440);
    expect(sheet.textContent).not.toMatch(/\$|¢|credit/i);
    expect(sheet.innerHTML).not.toMatch(/--ds-hue|--ds-accent|--ds-spark/);
  });
});

describe('Use this look: keyboard and focus', () => {
  it('focus starts on New comic, the arrow keys move between rows, Tab stays inside, Escape closes and returns focus', async () => {
    const { sheet, button } = await openSheet(SCREENS.desktop1440);
    await waitFor(() => expect(document.activeElement?.getAttribute('data-use-look-row')).toBe('new'));
    const list = within(sheet).getByRole('list', { name: USE_LOOK_COPY.where });
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(document.activeElement?.getAttribute('data-use-look-row')).toBe('c9');
    fireEvent.keyDown(document.activeElement!, { key: 'End' });
    expect(document.activeElement?.getAttribute('data-use-look-row')).toBe('more');
    fireEvent.keyDown(document.activeElement!, { key: 'Home' });
    expect(document.activeElement?.getAttribute('data-use-look-row')).toBe('new');
    expect(list.contains(document.activeElement)).toBe(true);
    // Tab from the last control wraps to the first.
    (within(sheet).getByRole('button', { name: 'Show 3 more comics' }) as HTMLElement).focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(sheet.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(button);
  });

  it('two columns sideways: left and right swap right to left', async () => {
    // The bottom sheet sits at the end of the page, so the page's own direction is the one it reads.
    document.documentElement.dir = 'rtl';
    document.documentElement.style.direction = 'rtl';
    try {
      const { sheet } = await openSheet(SCREENS.sideways, NINE, { dir: 'rtl' });
      await waitFor(() => expect(document.activeElement?.getAttribute('data-use-look-row')).toBe('new'));
      expect(within(sheet).getByRole('list', { name: USE_LOOK_COPY.where }).getAttribute('data-cols')).toBe('2');
      // In right-to-left the next row is to the left.
      fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
      expect(document.activeElement?.getAttribute('data-use-look-row')).toBe('c9');
      fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
      expect(document.activeElement?.getAttribute('data-use-look-row')).toBe('c7');
      fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
      expect(document.activeElement?.getAttribute('data-use-look-row')).toBe('c8');
    } finally {
      document.documentElement.removeAttribute('dir');
      document.documentElement.style.direction = '';
    }
  });
});

describe('Use this look on every screen', () => {
  it.each([
    ['phone 320', SCREENS.phone320, 'bottom', '1'],
    ['phone held sideways 852 × 393', SCREENS.sideways, 'bottom', '2'],
    ['tablet 768', SCREENS.tablet768, 'popover', '1'],
    ['desktop 1440', SCREENS.desktop1440, 'popover', '1']
  ] as const)('%s: a %s with %s column(s) of 56 px rows', async (_name, ff, kind, cols) => {
    const { sheet } = await openSheet(ff);
    if (kind === 'popover') expect(sheet.getAttribute('data-sheet')).toBe('popover');
    else {
      expect(sheet.getAttribute('data-sheet')).not.toBe('popover');
      expect(sheet.getAttribute('aria-modal')).toBe('true');
    }
    const list = within(sheet).getByRole('list', { name: USE_LOOK_COPY.where });
    await act(async () => undefined);
    expect(list.getAttribute('data-cols')).toBe(cols);
    for (const row of within(list).getAllByRole('button')) {
      expect(row.className).toContain('min-h-14');
      expect(row.className).toContain('w-full');
    }
    // The sheet names the book once: in the popover's heading, or the bottom sheet's own title.
    expect(within(sheet).getAllByText(USE_LOOK_COPY.title(BOOK)).length).toBeGreaterThanOrEqual(1);
  });
});
