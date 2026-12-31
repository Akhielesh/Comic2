import { describe, expect, it, vi } from 'vitest';
import { MAX_IMAGE_ATTACHMENTS } from '../shared/attachmentLimits';
import { readAttachmentBatch } from './attachmentBatch';

const file = (name: string, size: number): File => Object.defineProperty(new File(['x'], name), 'size', { value: size });
type Item = { name: string; url: string };
const read = vi.fn(async (f: File): Promise<Item> => ({ name: f.name, url: 'x'.repeat(Math.ceil(f.size / 3) * 4) }));
const add = (files: File[], withoutBytes?: (f: File) => Item | null) => readAttachmentBatch(files, 0, 0, read, (i: Item) => i.url, 1000, withoutBytes);

describe('readAttachmentBatch', () => {
  it('keeps what fits and says what does not', async () => {
    const { added, notice } = await add([file('a', 300), file('b', 3000), file('c', 300)]);
    expect(added.map((i) => i.name)).toEqual(['a', 'c']);
    expect(notice).toBe('b exceeds the remaining attachment space. Choose a smaller file.');
  });
  it('a file whose words can go without its bytes is attached that way, and never loaded', async () => {
    read.mockClear();
    const { added, notice } = await add([file('book.pdf', 3000), file('photo.png', 3000), file('c', 300)], (f) => (f.name.endsWith('.pdf') ? { name: f.name, url: '' } : null));
    expect(added).toEqual([{ name: 'book.pdf', url: '' }, expect.objectContaining({ name: 'c' })]);
    expect(notice).toMatch(/^photo\.png exceeds/);
    expect(read).toHaveBeenCalledTimes(1);
  });
  it('they count as attachments too', async () => {
    const { added, notice } = await add(Array.from({ length: MAX_IMAGE_ATTACHMENTS + 1 }, (_, i) => file(`${i}`, 3000)), (f) => ({ name: f.name, url: '' }));
    expect(added).toHaveLength(MAX_IMAGE_ATTACHMENTS);
    expect(notice).toContain(`Up to ${MAX_IMAGE_ATTACHMENTS} attachments`);
  });
});
