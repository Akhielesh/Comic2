// QA scene `library-empty`: Chat's Library with nothing in it yet (synthetic data, nothing reaches the network).

import React from 'react';
import { PanelLeftOpen } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, INK } from '../../../components/chat/studioDesign';
import { IconButton } from '../../../components/ds/IconButton';
import { LibraryView } from '../../../components/chat/LibraryView';
import type { QaAppScene } from '../index';

const noop = () => undefined;
const Toggle = (
  <IconButton label="Show sidebar">
    <PanelLeftOpen />
  </IconButton>
);

function LibraryEmptyScene() {
  return (
    <main aria-label="Library" className={cn('h-[100dvh] min-w-0', CANVAS_BG, INK)}>
      <LibraryView sessions={[]} comics={[]} onOpenSource={noop} onUseInChat={noop} sidebarControl={Toggle} />
    </main>
  );
}

const scene: QaAppScene = { id: 'library-empty', title: "Chat's Library with nothing in it yet", Scene: LibraryEmptyScene };
export default scene;
