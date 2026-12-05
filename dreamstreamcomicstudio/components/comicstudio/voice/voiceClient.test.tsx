// The client half of the Director's voice (docs/features/simple-creation.md): the per-message hint's pieces, the
// voice the client derives the way the server does, and the ⋯ menu's "How I talk" group.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComicDoc, Msg } from '../../../shared/comic/doc';
import { voiceOfDoc } from '../../../shared/comic/voiceDoc';
import { formFactorFor } from '../mobile/useFormFactor';
import { CompactHeaderMenu, groupMenuRows, onMenuKeyDown, type MenuRow } from '../mobile/shell/CompactHeaderMenu';
import { buildStudioHint, hintInputOf, surfaceOf, viewingOf } from './studioHint';
import { studioVoiceOf } from './useVoice';
import { VOICE_MENU_GROUP, voiceChoiceOp, voiceMenuRows } from './voiceMenu';

afterEach(cleanup);

const phone = formFactorFor({ w: 390, h: 844, coarse: true });
const phoneSideways = formFactorFor({ w: 844, h: 390, coarse: true });
const tablet = formFactorFor({ w: 820, h: 1180, coarse: true });
const bigTouch = formFactorFor({ w: 1366, h: 1024, coarse: true });
const desktop = formFactorFor({ w: 1440, h: 900, coarse: false });

const docWith = (conversation: Msg[], voice?: 'simple' | 'balanced' | 'detailed'): Pick<ComicDoc, 'conversation' | 'settings'> =>
  ({ conversation, settings: voice ? { voice } : {} }) as unknown as Pick<ComicDoc, 'conversation' | 'settings'>;
const said = (text: string, i = 0): Msg => ({ id: `u${i}`, role: 'user', text, at: i });

describe('the hint (studioHint.ts)', () => {
  it('surface: a phone (upright or sideways), a tablet (medium, or large on touch alone), a desktop', () => {
    expect(surfaceOf(phone)).toBe('phone');
    expect(surfaceOf(phoneSideways)).toBe('phone');
    expect(surfaceOf(tablet)).toBe('tablet');
    expect(surfaceOf(bigTouch)).toBe('tablet');
    expect(surfaceOf(desktop)).toBe('desktop');
  });

  it('input: spoken words first, then the last pointer pressed, else the primary pointer', () => {
    expect(hintInputOf(desktop, { said: true, lastPointer: 'mouse' })).toBe('voice');
    expect(hintInputOf(tablet, { lastPointer: 'pen' })).toBe('pen');
    expect(hintInputOf(desktop, { lastPointer: 'touch' })).toBe('touch');
    expect(hintInputOf(tablet)).toBe('touch');
    expect(hintInputOf(desktop, { lastPointer: 'unknown' })).toBe('mouse');
  });

  it('viewing: the reader, the conversation alone, the page in view, else the board', () => {
    expect(viewingOf({ readerOpen: true, boardShown: true, pageId: 'p1' })).toBe('reader');
    expect(viewingOf({ boardShown: false, pageId: 'p1' })).toBe('chat');
    expect(viewingOf({ boardShown: true, pageId: 'pg_2' })).toBe('page:pg_2');
    expect(viewingOf({ boardShown: true, pageId: 'not a page id!' })).toBe('board');
    expect(viewingOf({ boardShown: true })).toBe('board');
  });

  it('the hint as sent carries a voice only when the account chose one', () => {
    expect(buildStudioHint({ ff: phone, viewing: 'chat', said: true })).toEqual({ surface: 'phone', input: 'voice', viewing: 'chat' });
    expect(buildStudioHint({ ff: desktop, viewing: 'board', voice: 'detailed', lastPointer: 'mouse' })).toEqual({
      surface: 'desktop',
      input: 'mouse',
      viewing: 'board',
      voice: 'detailed'
    });
  });
});

describe('the voice on the client (useVoice.ts studioVoiceOf) agrees with the server (voiceOfDoc)', () => {
  it('kill switch off: always balanced, whatever the comic, the account or the creator', () => {
    expect(studioVoiceOf({ simple: false, youngCreator: true } as never, docWith([], 'simple'), 'simple')).toBe('balanced');
    expect(studioVoiceOf(null, docWith([]), undefined)).toBe('balanced');
  });

  it('an under-13 account talks young; its Simple stays young; Balanced or Detailed win', () => {
    const caps = { simple: true, youngCreator: true as const };
    expect(studioVoiceOf(caps as never, docWith([]))).toBe('young');
    expect(studioVoiceOf(caps as never, docWith([], 'simple'))).toBe('young');
    expect(studioVoiceOf(caps as never, docWith([], 'detailed'))).toBe('detailed');
  });

  it('the comic’s choice wins over the account’s, and both follow the same rules as the server', () => {
    const caps = { simple: true };
    const doc = docWith([said('make the cape red')], 'detailed');
    expect(studioVoiceOf(caps as never, doc, 'simple')).toBe('detailed');
    expect(studioVoiceOf(caps as never, docWith([]), 'simple')).toBe('simple');
    for (const d of [docWith([said('I am 8 and I love dragons')]), docWith([said('why does page 2 open wide? explain the reasoning behind the panel rhythm please')])]) {
      expect(studioVoiceOf(caps as never, d)).toBe(voiceOfDoc({ simpleOn: true }, d));
    }
    expect(studioVoiceOf(caps as never, docWith([said('I am 8 and I love dragons')]))).toBe('young');
  });

  it('is remembered per doc object and inputs (one derivation for every row)', () => {
    const caps = { simple: true };
    const doc = docWith([said('hi')]);
    const first = studioVoiceOf(caps as never, doc, 'simple');
    // The same doc object with a different preference is derived again, not read from the first answer.
    expect(studioVoiceOf(caps as never, doc, 'detailed')).toBe('detailed');
    expect(studioVoiceOf(caps as never, doc, 'simple')).toBe(first);
  });
});

describe('the ⋯ menu’s "How I talk" group', () => {
  const caps = { simple: true };

  it('nothing while the kill switch is off', () => {
    expect(voiceMenuRows({ caps: { simple: false } as never, choice: undefined, set: () => undefined })).toEqual([]);
    expect(voiceMenuRows({ caps: null, choice: 'simple', set: () => undefined })).toEqual([]);
  });

  it('three choices in one group; the comic’s choice is checked, Automatic when it has none', () => {
    const rows = voiceMenuRows({ caps: caps as never, choice: undefined, set: () => undefined });
    expect(rows.map((r) => r.label)).toEqual(['Talk simpler', 'More detail', 'Automatic']);
    expect(rows.every((r) => r.radio?.group === VOICE_MENU_GROUP)).toBe(true);
    expect(rows.map((r) => r.radio?.checked)).toEqual([false, false, true]);
    expect(voiceMenuRows({ caps: caps as never, choice: 'simple', set: () => undefined }).map((r) => r.radio?.checked)).toEqual([true, false, false]);
    expect(voiceMenuRows({ caps: caps as never, choice: 'detailed', set: () => undefined }).map((r) => r.radio?.checked)).toEqual([false, true, false]);
    // A comic set to Balanced (by saying "talk normally") checks none of the three.
    expect(voiceMenuRows({ caps: caps as never, choice: 'balanced', set: () => undefined }).map((r) => r.radio?.checked)).toEqual([false, false, false]);
  });

  it('each row sets the comic’s choice with a free settings patch; Automatic clears it (null)', () => {
    const set = vi.fn();
    const rows = voiceMenuRows({ caps: caps as never, choice: undefined, set });
    rows.forEach((r) => r.onSelect());
    expect(set.mock.calls.map((c) => c[0])).toEqual(['simple', 'detailed', null]);
    expect(voiceChoiceOp(null)).toEqual({ op: 'settings', patch: { voice: null } });
    expect(voiceChoiceOp('simple')).toEqual({ op: 'settings', patch: { voice: 'simple' } });
  });

  it('renders as one labelled group of menuitemradio rows beside the plain rows, and the arrow keys reach them', () => {
    const set = vi.fn();
    const onClose = vi.fn();
    const plain: MenuRow[] = [
      { id: 'settings', label: 'Settings', icon: null, onSelect: () => undefined },
      { id: 'resync', label: 'Resync', icon: null, onSelect: () => undefined }
    ];
    const rows = [...plain, ...voiceMenuRows({ caps: caps as never, choice: 'simple', set })];
    expect(groupMenuRows(rows).map((e) => ('rows' in e ? `group:${e.rows.length}` : e.id))).toEqual(['settings', 'resync', 'group:3']);
    const anchor = { current: document.createElement('div') };
    render(<CompactHeaderMenu open onClose={onClose} anchorRef={anchor} rows={rows} />);
    const group = screen.getByRole('group', { name: 'How I talk' });
    const radios = within(group).getAllByRole('menuitemradio');
    expect(radios.map((r) => r.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'Talk simplerShort and in everyday words',
      'More detailCraft words and the reasons why',
      'AutomaticFollows your Preferences and how you write'
    ]);
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false']);
    expect(screen.getAllByRole('menuitem').map((r) => r.textContent)).toEqual(['Settings', 'Resync']);
    // Keyboard: End lands on the last radio row; ↓ from there wraps to the first plain row.
    const menu = screen.getByRole('menu', { name: 'More' });
    menu.focus();
    fireEvent.keyDown(menu, { key: 'End' });
    expect(document.activeElement).toBe(radios[2]);
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Settings' }));
    fireEvent.click(radios[1]);
    expect(onClose).toHaveBeenCalled();
    expect(set).toHaveBeenCalledWith('detailed');
    expect(typeof onMenuKeyDown).toBe('function');
  });
});
