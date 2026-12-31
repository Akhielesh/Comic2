// @vitest-environment jsdom
import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GALLERY_DEMOS } from '../ComponentGallery';

vi.mock('../pageLibraries', () => ({ usesPageLibrary: () => false, withPageLibraries: async (html: string) => html }));

const show = (title: string) => render(<>{GALLERY_DEMOS.find((d) => d.title.startsWith(title))!.node}</>);

beforeEach(() => {
  // jsdom has no layout: the frame waits for a width.
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(400);
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('the samples of built pages show the state they are named for', () => {
  it.each(['Game built in chat', '3D page built in chat', 'Game that breaks when it is tried'])('%s: tried out', (title) => {
    show(title);
    expect(screen.getByText('Trying it out')).toBeTruthy();
  });
  it('a page that stopped before its end says so', () => {
    show('Web page that stopped before its end');
    expect(screen.getByText('This page stopped before its end. Ask to finish it.')).toBeTruthy();
  });
  it('a page that sends itself away rests after it came back once', () => {
    vi.useFakeTimers();
    const { container } = show('Web page that sends itself to another site');
    for (let i = 0; i < 2; i += 1) {
      const { srcdoc } = container.querySelector('iframe')!;
      expect(srcdoc).toContain('location.replace(');
      act(() => { window.dispatchEvent(new MessageEvent('message', { data: { dreamstreamPage: { kind: 'gone' }, word: /data-word="([^"]+)"/.exec(srcdoc)![1] } })); });
      act(() => { vi.advanceTimersByTime(600); });
    }
    expect(screen.getByRole('button', { name: 'Open it again' })).toBeTruthy();
  });
  it('a page being built shows how far it is', () => {
    show('Web page, while it is being built');
    expect(screen.getByText('Building Bluebird Bakery')).toBeTruthy();
  });
});
