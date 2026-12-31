// @vitest-environment jsdom
// QuickFinder's right-click menu never lands on another menu (fx-chatmodels, code-chat-quickfinder-double-menu): a
// surface that answered the right-click itself (a timeline clip, a page card, a long-press) prevented the default, and
// comic art opted out with [data-no-quickfinder], where the browser's own menu (Save image) comes back. In Comic
// Studio "Ask the Director" writes into the Director's composer instead of leaving the comic.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { COMPOSE_EVENT } from './comicstudio/conversation/composerBus';

vi.mock('../services/chatApi', () => ({ sendChatMessageStream: vi.fn(() => new Promise(() => {})) }));

import { QuickFinder } from './QuickFinder';

afterEach(cleanup);

const rightClick = (el: Element) => {
  const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 40 });
  act(() => {
    el.dispatchEvent(event);
  });
  return event;
};

describe('QuickFinder right-click', () => {
  it('opens its menu on plain page content (and takes the event)', () => {
    render(<><p>Plain words on a page</p><QuickFinder onAskInChat={() => {}} /></>);
    const event = rightClick(screen.getByText('Plain words on a page'));
    expect(event.defaultPrevented).toBe(true);
    expect(screen.getByRole('button', { name: /Ask the chat/ })).toBeInTheDocument();
  });

  it('stays away when the surface already answered the right-click (its own menu)', () => {
    const Clip = () => (
      <div role="option" aria-selected="false" onContextMenu={(e) => e.preventDefault()}>
        Page 2 clip
      </div>
    );
    render(<><Clip /><QuickFinder onAskInChat={() => {}} /></>);
    rightClick(screen.getByText('Page 2 clip'));
    expect(screen.queryByRole('button', { name: /Ask the chat/ })).toBeNull();
  });

  it('leaves comic art to the browser’s own menu (Save image)', () => {
    render(
      <>
        <div data-no-quickfinder="">
          <img alt="Page 1" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" />
        </div>
        <QuickFinder onAskInChat={() => {}} />
      </>
    );
    const event = rightClick(screen.getByAltText('Page 1'));
    expect(event.defaultPrevented).toBe(false);
    expect(screen.queryByRole('button', { name: /Ask the chat/ })).toBeNull();
  });

  it('leaves the words of an open file to the reader, which has its own menu for them', async () => {
    const box = { top: 100, left: 40, bottom: 120, right: 240, width: 200, height: 20, x: 40, y: 100, toJSON: () => ({}) } as DOMRect;
    Range.prototype.getBoundingClientRect = () => box;
    render(
      <>
        <p>Words of the chat</p>
        <div data-reader-root=""><p>Words of the file</p></div>
        <QuickFinder onAskInChat={() => {}} />
      </>
    );
    const mark = async (words: string, endsOn: Element) => {
      window.getSelection()?.selectAllChildren(screen.getByText(words));
      fireEvent.mouseUp(endsOn);
      await act(() => new Promise((r) => setTimeout(r, 5)));
    };
    const [chat, file] = [screen.getByText('Words of the chat'), screen.getByText('Words of the file')];
    await mark('Words of the chat', chat);
    expect(screen.getByRole('button', { name: 'More actions' })).toBeInTheDocument();
    await mark('Words of the file', file);
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
    // Let go of the mouse outside of the reader.
    await mark('Words of the file', chat);
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
    // A right-click there is the browser's own.
    expect(rightClick(file).defaultPrevented).toBe(false);
    expect(screen.queryByRole('button', { name: /Ask the chat/ })).toBeNull();
    window.getSelection()?.removeAllRanges();
  });

  it('in Comic Studio, Ask the Director goes to its composer after the draft; Chat is not opened', () => {
    const ask = vi.fn();
    const composed: unknown[] = [];
    const onCompose = (e: Event) => composed.push((e as CustomEvent).detail);
    window.addEventListener(COMPOSE_EVENT, onCompose);
    render(<><p>A line of the script</p><QuickFinder onAskInChat={ask} inStudio /></>);
    rightClick(screen.getByText('A line of the script'));
    expect(screen.queryByRole('button', { name: /Ask the chat/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Ask the Director/ }));
    window.removeEventListener(COMPOSE_EVENT, onCompose);
    expect(ask).not.toHaveBeenCalled();
    expect(composed).toEqual([expect.objectContaining({ append: true, focus: true, text: expect.stringContaining('About this:') })]);
  });

  it('outside the studio, Ask the chat hands the prompt to Chat', () => {
    const ask = vi.fn();
    render(<><p>Some words</p><QuickFinder onAskInChat={ask} /></>);
    rightClick(screen.getByText('Some words'));
    fireEvent.click(screen.getByRole('button', { name: /Ask the chat/ }));
    expect(ask).toHaveBeenCalledWith(expect.stringContaining('About this:'));
  });
});
