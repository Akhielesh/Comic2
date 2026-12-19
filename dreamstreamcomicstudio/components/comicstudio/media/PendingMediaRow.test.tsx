// ios2-media: "Add the 12 photos you picked?" after a quiet reload inside the iPhone app (bridge v2 pendingMedia).
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PENDING_MEDIA_GONE, PendingMediaRow, pendingMediaLine } from './PendingMediaRow';
import { resetAppBridgeForTests, startAppBridge } from '../../../services/appBridge';
import { announcedText, resetAnnouncer } from '../../ds/announce';

type Message = { id: string; type: string; v: number } & Record<string, unknown>;
const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const sent: Message[] = [];
let pickReply: (m: Message) => unknown;
const install = (version: number, pendingMedia: number) => {
  const postMessage = vi.fn((m: Message) => {
    sent.push(m);
    if (m.type === 'bridge.hello') return Promise.resolve({ v: 1, id: m.id, status: 'success', version, actions: ['media.pick', 'media.ack'], pendingMedia });
    if (m.type === 'media.pick') return Promise.resolve(pickReply(m));
    return Promise.resolve({ v: 1, id: m.id, status: 'success' });
  });
  (window as unknown as { webkit?: unknown }).webkit = { messageHandlers: { dsBridge: { postMessage } } };
};
const settle = async () => {
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve(); });
};

beforeEach(() => {
  sent.length = 0;
  sessionStorage.clear();
  resetAnnouncer();
  resetAppBridgeForTests();
  pickReply = (m) => ({ v: 1, id: m.id, status: 'success', files: [{ name: 'a.png', type: 'image/png', data: PNG_1PX, id: 'p-1' }] });
});
afterEach(() => {
  delete (window as unknown as { webkit?: unknown }).webkit;
  sessionStorage.clear();
  resetAnnouncer();
  resetAppBridgeForTests();
});

describe('pendingMediaLine', () => {
  it('reads naturally for one and for many, in each place’s words', () => {
    expect(pendingMediaLine(1, 'photos')).toBe('Add the photo you picked?');
    expect(pendingMediaLine(12, 'photos')).toBe('Add the 12 photos you picked?');
    expect(pendingMediaLine(1, 'young')).toBe('Add your picture?');
    expect(pendingMediaLine(12, 'young')).toBe('Add your 12 pictures?');
    expect(pendingMediaLine(1, 'drawings')).toBe('Add your drawing?');
    expect(pendingMediaLine(12, 'drawings')).toBe('Add your 12 drawings?');
  });
});

describe('PendingMediaRow', () => {
  it('a v2 app holding 12: the row asks once; Add receives them through media.pick with source pending', async () => {
    install(2, 12);
    await startAppBridge();
    const onPicked = vi.fn();
    render(<PendingMediaRow place="message" words="photos" room={20} onPicked={onPicked} />);
    await settle();
    expect(screen.getByRole('group', { name: 'Add the 12 photos you picked?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await settle();
    expect(sent.find((m) => m.type === 'media.pick')).toMatchObject({ source: 'pending', max: 12 });
    expect(onPicked).toHaveBeenCalledTimes(1);
    expect(onPicked.mock.calls[0][0].files).toHaveLength(1);
    // One came: the other 11 stay offered.
    expect(screen.getByRole('group', { name: 'Add the 11 photos you picked?' })).toBeInTheDocument();
  });

  it('asks for no more than the place has room for, and hides when it has none', async () => {
    install(2, 12);
    await startAppBridge();
    const { rerender } = render(<PendingMediaRow place="drawings" words="drawings" room={3} onPicked={vi.fn()} />);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await settle();
    expect(sent.find((m) => m.type === 'media.pick')).toMatchObject({ source: 'pending', max: 3 });
    rerender(<PendingMediaRow place="drawings" words="drawings" room={0} onPicked={vi.fn()} />);
    expect(screen.queryByRole('group')).toBeNull();
  });

  it('one photo reads as one; Not now hides it for the visit and asks nothing', async () => {
    install(2, 1);
    await startAppBridge();
    render(<PendingMediaRow place="message" words="young" room={6} onPicked={vi.fn()} />);
    await settle();
    expect(screen.getByRole('group', { name: 'Add your picture?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    await settle();
    expect(screen.queryByRole('group')).toBeNull();
    expect(sent.some((m) => m.type === 'media.pick')).toBe(false);
  });

  it('an app that cannot hand them over: the row goes, and the place says so', async () => {
    install(2, 4);
    pickReply = (m) => ({ v: 1, id: m.id, status: 'unavailable' });
    await startAppBridge();
    const onNotice = vi.fn();
    render(<PendingMediaRow place="message" words="photos" room={20} onPicked={vi.fn()} onNotice={onNotice} />);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await settle();
    expect(onNotice).toHaveBeenCalledWith(PENDING_MEDIA_GONE);
    expect(screen.queryByRole('group')).toBeNull();
  });

  it('one place at a time shows it; the next takes it when that one goes', async () => {
    install(2, 2);
    await startAppBridge();
    const first = render(<PendingMediaRow place="message" words="photos" room={20} onPicked={vi.fn()} />);
    const second = render(<PendingMediaRow place="drawings" words="drawings" room={6} onPicked={vi.fn()} />);
    await settle();
    expect(screen.getAllByRole('group')).toHaveLength(1);
    expect(screen.getByRole('group', { name: 'Add the 2 photos you picked?' })).toBeInTheDocument();
    first.unmount();
    await settle();
    expect(screen.getByRole('group', { name: 'Add your 2 drawings?' })).toBeInTheDocument();
    second.unmount();
  });

  it('a v1 app or no app never shows it', async () => {
    render(<PendingMediaRow place="message" words="photos" room={20} onPicked={vi.fn()} />);
    await settle();
    expect(screen.queryByRole('group')).toBeNull();
    install(1, 5);
    await startAppBridge();
    render(<PendingMediaRow place="message" words="photos" room={20} onPicked={vi.fn()} />);
    await settle();
    expect(screen.queryByRole('group')).toBeNull();
  });

  it('says itself once to a screen reader when it appears', async () => {
    install(2, 3);
    await startAppBridge();
    render(<PendingMediaRow place="message" words="photos" room={20} onPicked={vi.fn()} />);
    await settle();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
    });
    expect(announcedText()).toBe('Add the 3 photos you picked?');
  });

  it('Not now from the keyboard puts the focus on the place’s own control, never the page', async () => {
    install(2, 2);
    await startAppBridge();
    const Host = () => {
      const box = React.useRef<HTMLTextAreaElement>(null);
      return (
        <>
          <PendingMediaRow place="message" words="photos" room={20} onPicked={vi.fn()} returnFocusRef={box} />
          <textarea ref={box} aria-label="Message" />
        </>
      );
    };
    render(<Host />);
    await settle();
    const notNow = screen.getByRole('button', { name: 'Not now' });
    notNow.focus();
    fireEvent.click(notNow);
    await settle();
    expect(screen.queryByRole('group')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Message' }));
  });

  it('a tap that focused nothing (a phone) moves no focus when the row goes', async () => {
    install(2, 2);
    await startAppBridge();
    const box = { current: document.createElement('textarea') };
    document.body.appendChild(box.current);
    const focus = vi.spyOn(box.current, 'focus');
    render(<PendingMediaRow place="message" words="photos" room={20} onPicked={vi.fn()} returnFocusRef={box} />);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    await settle();
    expect(screen.queryByRole('group')).toBeNull();
    expect(focus).not.toHaveBeenCalled();
    box.current.remove();
  });

  it('photos picked for a message wait for the message box; photos picked for the tray wait for the tray', async () => {
    sessionStorage.setItem('ds.appPickPlace', 'message');
    resetAppBridgeForTests();
    install(2, 3);
    await startAppBridge();
    const tray = render(<PendingMediaRow place="drawings" words="drawings" room={6} onPicked={vi.fn()} />);
    await settle();
    expect(screen.queryByRole('group')).toBeNull();
    tray.unmount();
    const box = render(<PendingMediaRow place="message" words="photos" room={20} onPicked={vi.fn()} />);
    await settle();
    expect(screen.getByRole('group', { name: 'Add the 3 photos you picked?' })).toBeInTheDocument();
    box.unmount();

    sessionStorage.setItem('ds.appPickPlace', 'drawings');
    resetAppBridgeForTests();
    install(2, 3);
    await startAppBridge();
    render(<PendingMediaRow place="message" words="photos" room={20} onPicked={vi.fn()} />);
    await settle();
    expect(screen.queryByRole('group')).toBeNull();
  });
});
