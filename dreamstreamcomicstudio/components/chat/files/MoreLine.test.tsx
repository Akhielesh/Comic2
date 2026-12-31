// What the app added to a later question by itself is a quiet line on the message, and opens where it came from.
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const opened = vi.hoisted(() => [] as unknown[]);
vi.mock('../../../services/reader/openFile', () => ({ openInReader: async (request: unknown) => Boolean(opened.push(request)) }));
vi.mock('../../../services/library/openItem', () => ({ requestOpenItem: (request: unknown) => Boolean(opened.push(request)) }));

import { FileMoreLine, LibraryMoreLine } from './MoreLine';

beforeEach(() => void (opened.length = 0));

describe('more of an earlier file', () => {
  const item = { key: 'k', name: 'Lease.pdf', kind: 'pdf' as const, part: 'more' as const, at: 'p:12', label: 'Page 12', sent: ['a', 'b', 'c'] };
  it('says which file and where, and opens it there', async () => {
    render(<FileMoreLine chatId="c1" item={{ ...item, source: { from: 'attachment', chatId: 'c1', turnId: 't1', attachmentId: 'a1' } }} />);
    const line = screen.getByRole('button', { name: 'Open Lease.pdf. Also sent: Page 12 and 2 more' });
    expect(line).toHaveTextContent('Also from Lease.pdf');
    fireEvent.click(line);
    await waitFor(() => expect(opened).toHaveLength(1));
    expect(opened[0]).toMatchObject({ source: { from: 'attachment', attachmentId: 'a1' }, at: 'p:12' });
  });
  it('is plain words when the file cannot be opened from here', () => {
    render(<FileMoreLine item={item} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText(/Page 12 and 2 more/)).toBeInTheDocument();
  });
  it('a book of the library too', () => {
    render(<LibraryMoreLine chatId="c1" item={{ itemId: 'tide', title: 'The Quiet Tide', part: 'more', at: 'p:3' }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open The Quiet Tide. Also sent: more passages' }));
    expect(opened[0]).toMatchObject({ id: 'tide', at: 'p:3', chatId: 'c1' });
  });
});
