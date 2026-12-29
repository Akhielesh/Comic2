// QA scene `library`: Chat's Library: pictures, files, boards and comics on one wall (synthetic data, nothing reaches the network).

import React from 'react';
import { PanelLeftOpen } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, INK } from '../../../components/chat/studioDesign';
import { IconButton } from '../../../components/ds/IconButton';
import { LibraryView } from '../../../components/chat/LibraryView';
import { COMICS, SESSIONS, WithBoards } from '../chatHomeFixtures';
import type { QaAppScene } from '../index';

const noop = () => undefined;
const Toggle = (
  <IconButton label="Show sidebar">
    <PanelLeftOpen />
  </IconButton>
);

function LibraryScene() {
  return (
    <main aria-label="Library" className={cn('h-[100dvh] min-w-0', CANVAS_BG, INK)}>
      <WithBoards>
        <LibraryView sessions={SESSIONS} comics={COMICS} onOpenSource={noop} onUseInChat={noop} sidebarControl={Toggle} />
      </WithBoards>
    </main>
  );
}

const scene: QaAppScene = { id: 'library', title: "Chat's Library: pictures, files, boards and comics on one wall", Scene: LibraryScene };
export default scene;
