import { describe, expect, it } from 'vitest';
import { pictureAddress } from '../../../../shared/pagePictures.js';
import { chatPictures } from './chatPictures.js';

const SHOP = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ';
const image = (url: string) => ({ type: 'image_url' as const, image_url: { url } });

describe('the pictures a page can show', () => {
  it('are what the person attached, by name, and what the AI made', () => {
    expect(
      chatPictures(
        [
          { role: 'assistant', content: 'A logo.', pictures: [{ id: '0a1b2c3d', title: 'a red\nlogo' }] },
          { role: 'user', content: [{ type: 'text', text: 'a site with both' }, image(SHOP)] }
        ],
        [{ name: 'shop.jpg', dataUri: SHOP }]
      )
    ).toEqual([
      { address: 'picture:0a1b2c3d', what: 'made earlier in this chat: a red logo' },
      { address: pictureAddress(SHOP), what: 'attached by the user, shop.jpg' }
    ]);
  });

  it('leave out what is not a picture of this chat', () => {
    expect(
      chatPictures([
        { role: 'user', content: [image('https://example.com/a.jpg')] },
        { role: 'assistant', content: 'x', pictures: [{ id: 'javascript:1' }, { id: 7 as never }, null as never] },
        null as never
      ])
    ).toEqual([]);
  });

  it('keep the newest twelve', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ id: String(i).padStart(8, '0') }));
    const kept = chatPictures([{ role: 'assistant', content: 'x', pictures: many }]);
    expect(kept).toHaveLength(12);
    expect(kept.at(-1)!.address).toBe('picture:00000019');
  });
});
