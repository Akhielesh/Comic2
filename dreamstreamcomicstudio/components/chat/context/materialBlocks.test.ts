// The browser writes the words of files, books and pastes into a message; the server tells them from what the person
// typed (shared/files/blocks.ts). These hold the two together.
import { describe, expect, it } from 'vitest';
import { MATERIAL_HEADER, withoutMaterial } from '../../../shared/files/blocks';
import { referenceBlock } from '../../../services/library/reference';
import { askBlock, type FileRef } from '../../../services/reader/askAbout';
import type { ChatAttachment } from '../../../services/chatStorage';
import { wordsOfTurn } from './requestMessages';

const text = (words: string): string => `data:text/plain;base64,${Buffer.from(words).toString('base64')}`;
const PARTS: FileRef['part'][] = ['quote', 'page', 'whole', 'more'];

describe('material in a message', () => {
  it('every kind of block is known by its first line, and goes again', () => {
    const blocks = [
      ...PARTS.map((part) => askBlock({ name: 'Lease.pdf', part }, 'Line one.\n\n"""\nLine two.')),
      ...(['whole', 'quote', 'more'] as const).map((part) => referenceBlock({ itemId: 'b', title: 'Tides', part }, 'Line one.\n\n"""\nLine two.'))
    ];
    for (const block of blocks) {
      expect(MATERIAL_HEADER.test(`What does it say?\n\n${block}`), block.slice(0, 40)).toBe(true);
      expect(withoutMaterial(`What does it say?\n\n${block}`)).toBe('What does it say?');
      expect(withoutMaterial(`${block}\n\n${blocks[0]}`)).toBe('');
    }
  });
  it('what the person typed stays, and so does a long paste', () => {
    const turn = {
      content: 'Which one is right?',
      attachments: [
        { id: '1', name: 'Pasted text', mimeType: 'text/plain', kind: 'text', dataUrl: text('A long story I wrote.') },
        { id: '2', name: 'Lease.pdf', mimeType: 'application/pdf', kind: 'document', dataUrl: '', file: { key: 'k', name: 'Lease.pdf', kind: 'pdf', part: 'whole', read: { state: 'read', label: 'PDF', size: 1, passages: 'File: Lease.pdf\n\nThe rent is due.' } } }
      ] as ChatAttachment[]
    };
    const said = wordsOfTurn(turn);
    expect(said).toContain('The rent is due.');
    const own = withoutMaterial(said);
    expect(own).toContain('Which one is right?');
    expect(own).toContain('A long story I wrote.');
    expect(own).not.toContain('The rent is due.');
  });
  it('a document nobody could read adds nothing to the message', () => {
    expect(wordsOfTurn({ content: 'Hello', attachments: [{ id: '2', name: 'x.bin', mimeType: '', kind: 'document', dataUrl: '' }] })).toBe('Hello');
  });
});
