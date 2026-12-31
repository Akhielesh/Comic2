// QA scene `library-books`: Chat's Library with kept books and documents: covers with and without a picture, progress,
// links, highlights (synthetic data kept in the page, nothing reaches the network).

import React, { useEffect, useState } from 'react';
import { PanelLeftOpen } from 'lucide-react';
import { cn } from '../../../lib/utils';
import type { LibraryDoc } from '../../../shared/library/types';
import { deviceStore } from '../../../services/library/deviceStore';
import { GUEST } from '../../../services/library/owner';
import { library } from '../../../services/library/store';
import { CANVAS_BG, INK } from '../../../components/chat/studioDesign';
import { IconButton } from '../../../components/ds/IconButton';
import { LibraryView } from '../../../components/chat/LibraryView';
import { COMICS, SESSIONS, WithBoards } from '../chatHomeFixtures';
import type { QaAppScene } from '../index';

const noop = () => undefined;
const DAY = 86_400_000;
const MB = 1024 * 1024;
const NOW = Date.UTC(2026, 5, 12, 9);

const cover = (ground: string, ink: string, a: string, b: string): string =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300"><rect width="200" height="300" fill="${ground}"/><circle cx="100" cy="190" r="70" fill="none" stroke="${ink}" stroke-width="2"/><path d="M0 210 Q50 190 100 210 T200 210 V300 H0Z" fill="${ink}" opacity=".18"/><text x="20" y="48" font-family="Georgia,serif" font-size="25" fill="${ink}">${a}</text><text x="20" y="78" font-family="Georgia,serif" font-size="25" fill="${ink}">${b}</text></svg>`)}`;

const TIDES = `# The Quiet Tide

This is a made-up book for looking at the Library. Its first pages say what the coast is like in winter.

${'The water goes out twice a day, and what it leaves behind is counted by the birds before anybody else is awake. '.repeat(6)}

## The moon

${'The moon pulls the water towards it, and the far side swells as well. '.repeat(14)}

## Harbours

${'A harbour that is not dredged fills slowly, and then all at once. '.repeat(14)}`;

const doc = (id: string, over: Partial<LibraryDoc>): LibraryDoc => ({
  id: `qa-${id}`, shelf: 'book', kind: 'epub', title: id, kept: 'device', compression: 'none', addedBy: 'upload', highlights: [], tags: [], createdAt: NOW, updatedAt: NOW, ...over
});
const DOCS: LibraryDoc[] = [
  doc('tide', {
    title: 'The Quiet Tide', author: 'M. Quill', kind: 'md', cover: cover('#E8E1D3', '#2A3A4A', 'The Quiet', 'Tide'), originalBytes: 1.4 * MB, storedBytes: 0.5 * MB, compression: 'gzip', createdAt: NOW - 9 * DAY, openedAt: NOW - 3_600_000,
    pageUrl: 'https://books.example.org/tide', fileUrl: 'https://books.example.org/tide.md', licence: { basis: 'open-licence', words: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/', source: 'Example Press' },
    place: { at: 'c:900', percent: 42, label: 'The moon', when: NOW - 3_600_000 }, tags: ['coast', 'term 2'], chatId: SESSIONS[0]?.id, turnId: 't1',
    highlights: [
      { id: 'h1', at: 'c:700', text: 'The moon pulls the water towards it, and the far side swells as well.', hue: 4, label: 'The moon', note: 'Why the far side too?', asked: [{ chatId: SESSIONS[0]?.id ?? 's', turnId: 't2', when: NOW }], createdAt: NOW, updatedAt: NOW },
      { id: 'h2', at: 'c:1700', text: 'A harbour that is not dredged fills slowly, and then all at once.', hue: 6, label: 'Harbours', asked: [], createdAt: NOW, updatedAt: NOW }
    ]
  }),
  doc('field', { title: 'A Field Guide to Ordinary Clouds and the Weather They Bring', author: 'Orla Penhallow', originalBytes: 18.2 * MB, storedBytes: 18.2 * MB, createdAt: NOW - 30 * DAY, place: { at: 'x', percent: 100, when: NOW - 2 * DAY }, openedAt: NOW - 2 * DAY }),
  doc('grammar', { title: 'Grammar for Night Owls', author: 'T. Ashdown', kind: 'pdf', pageCount: 212, originalBytes: 6.1 * MB, storedBytes: 6.1 * MB, cover: cover('#253B33', '#F2E9D8', 'Grammar for', 'Night Owls'), createdAt: NOW - 4 * DAY }),
  doc('atlas', { title: 'The Pocket Atlas of Small Islands', author: 'Various authors', kind: 'pdf', kept: 'link', originalBytes: 240 * MB, storedBytes: undefined, fileUrl: 'https://maps.example.org/islands.pdf', pageUrl: 'https://maps.example.org/islands', createdAt: NOW - 1 * DAY }),
  doc('bread', { title: 'Bread', author: 'Lea Marsh', originalBytes: 2.2 * MB, storedBytes: 2.2 * MB, createdAt: NOW - 60 * DAY, place: { at: 'x', percent: 7, when: NOW - 20 * DAY }, openedAt: NOW - 20 * DAY }),
  doc('paper', { shelf: 'document', kind: 'pdf', title: 'Sediment transport in shallow estuaries: a review of thirty years of field data', author: 'R. Okafor, L. Brandt', pageCount: 31, originalBytes: 3.3 * MB, storedBytes: 3.3 * MB, pageUrl: 'https://arxiv.org/abs/0000.00000', fileUrl: 'https://arxiv.org/pdf/0000.00000', licence: { basis: 'publisher-free', words: 'Free to download from arXiv', source: 'arXiv' }, addedBy: 'auto', createdAt: NOW - 2 * DAY, place: { at: 'p:9', percent: 28, label: 'Page 9', when: NOW - DAY }, openedAt: NOW - DAY }),
  doc('notes', { shelf: 'document', kind: 'md', title: 'Lecture 4 notes', originalBytes: 48 * 1024, storedBytes: 17 * 1024, compression: 'gzip', createdAt: NOW - 3 * DAY }),
  doc('slides', { shelf: 'document', kind: 'pptx', title: 'Coastal processes, week 5', author: 'Prof. Hale', originalBytes: 9.7 * MB, storedBytes: 9.7 * MB, createdAt: NOW - 5 * DAY })
];

/** The shelf as somebody signed out would have it, put in place before the page is drawn. */
const WithShelf: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void (async () => {
      for (const old of await deviceStore.docs(GUEST)) if (!old.id.startsWith('qa-')) await deviceStore.dropDoc(GUEST, old.id);
      for (const d of DOCS) await deviceStore.putDoc(GUEST, d);
      await deviceStore.putFile(GUEST, 'qa-tide', { blob: new Blob([TIDES]), compression: 'none' }, true);
      await library.refresh();
      setReady(true);
    })();
  }, []);
  return ready ? <>{children}</> : null;
};

const Toggle = (
  <IconButton label="Show sidebar">
    <PanelLeftOpen />
  </IconButton>
);

function LibraryBooksScene() {
  return (
    <main aria-label="Library" className={cn('h-[100dvh] min-w-0', CANVAS_BG, INK)}>
      <WithBoards>
        <WithShelf>
          <LibraryView sessions={SESSIONS} comics={COMICS} onOpenSource={noop} onUseInChat={noop} onUseReference={noop} sidebarControl={Toggle} initialTab="book" />
        </WithShelf>
      </WithBoards>
    </main>
  );
}

const scene: QaAppScene = { id: 'library-books', title: "Chat's Library: kept books and documents, with reading progress and highlights", Scene: LibraryBooksScene };
export default scene;
