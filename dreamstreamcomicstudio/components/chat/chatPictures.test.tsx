// @vitest-environment jsdom
import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ChatTurn } from '../../services/chatStorage';
import * as pagePictures from '../../shared/pagePictures';
import { ChatPictures, createPictureStore, useChatPictures, usePagePictures } from './chatPictures';

const { MISSING_PICTURE, pictureAddress, pictureId } = pagePictures;
const png = (name: string) => `data:image/png;base64,${btoa(name)}`;
const turn = (over: Partial<ChatTurn>): ChatTurn => ({ id: 't', role: 'assistant', content: '', createdAt: 1, ...over });
const drawn = (url: string) => ({ url, prompt: 'x' }) as NonNullable<ChatTurn['images']>[number];
const found = (url: string) => ({ type: 'image_results', data: { query: 'x', images: [{ url }] } }) as NonNullable<ChatTurn['artifacts']>[number];
const made = (dataUrl: string, mimeType: string) => ({ type: 'made_files', data: { title: 'x', files: [{ name: 'x', mimeType, size: 1, dataUrl }] } }) as NonNullable<ChatTurn['artifacts']>[number];

describe('the pictures of a chat', () => {
  it('are found by address wherever they stand in it', () => {
    const store = createPictureStore();
    const csv = 'data:text/csv;base64,YSxi';
    store.hold([
      turn({ attachments: [{ id: 'a', name: 'me.png', mimeType: 'image/png', dataUrl: png('attached') }] as ChatTurn['attachments'] }),
      turn({ images: [drawn(png('drawn'))], artifacts: [found('https://pictures.example/loaf.jpg'), made(png('chart'), 'image/png'), made(csv, 'text/csv')] }),
      turn({ variants: [{ images: [drawn(png('older version'))] }] as unknown as ChatTurn['variants'] })
    ]);
    for (const url of [png('attached'), png('drawn'), 'https://pictures.example/loaf.jpg', png('chart'), png('older version')]) expect(store.urlOf(pictureId(url)), url).toBe(url);
    expect(store.urlOf(pictureId(csv))).toBeUndefined();
    expect(store.urlOf('00000000')).toBeUndefined();
  });

  it('are looked at only when a page asks, and each once', () => {
    const count = vi.spyOn(pagePictures, 'pictureId');
    const store = createPictureStore();
    const first = turn({ images: [drawn(png('one'))] });
    store.hold([first]);
    expect(count).not.toHaveBeenCalled();
    store.urlOf('00000000');
    store.urlOf('00000000');
    store.hold([first, turn({ id: 'u', images: [drawn(png('two'))] })]);
    store.urlOf('00000000');
    expect(count).toHaveBeenCalledTimes(2);
    count.mockRestore();
  });
});

describe('a page in the chat', () => {
  it('gets a picture of the answer being written as soon as it is there, and is not drawn again for anything else', () => {
    const html = `<img src="${pictureAddress(png('late'))}">`;
    let draws = 0;
    const Page = React.memo(function Page({ html: code }: { html: string }) {
      draws += 1;
      const { missing, fill } = usePagePictures(code);
      return <pre>{`${missing} ${fill(code)}`}</pre>;
    });
    const Chat = ({ turns }: { turns: ChatTurn[] }) => <ChatPictures.Provider value={useChatPictures(turns)}><Page html={html} /><Page html="<p>no picture</p>" /></ChatPictures.Provider>;
    const { rerender } = render(<Chat turns={[turn({ content: 'a' })]} />);
    expect(screen.getByText(/^true/).textContent).toBe(`true <img src="${MISSING_PICTURE}">`);
    expect(draws).toBe(2);
    rerender(<Chat turns={[turn({ content: 'a b' })]} />);
    rerender(<Chat turns={[turn({ content: 'a b c' })]} />);
    expect(draws).toBe(2);
    act(() => rerender(<Chat turns={[turn({ content: 'a b c', images: [drawn(png('late'))] })]} />));
    expect(screen.getByText(/img/).textContent).toBe(`false <img src="${png('late')}">`);
    expect(draws).toBe(3);
  });
});
