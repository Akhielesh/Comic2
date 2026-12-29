// QA scene `reader-layouts`: a book whose pages are all laid out differently (a full bleed, slants, insets, rounds, rows),
// in the full-screen reader, each page in its frames with its words over the art.
//
//   ?surface=app&scene=reader-layouts             from page 2 (a spread on a wide screen)
//                                    &page=N      from page N; &page=0 is the cover
//
// Nothing reaches the network and nothing spends.

import React, { useMemo, useState } from 'react';
import { CANVAS_BG, INK } from '../../../components/chat/studioDesign';
import { cn } from '../../../lib/utils';
import { ImmersiveReader } from '../../../components/comicstudio/immersive/ImmersiveReader';
import { recordQaOp, useQaController, type QaSceneInit } from '../../../components/comicstudio/testing/qaController';
import { finishedBookDoc, finishedBookImages } from '../finishedBook';
import type { QaAppScene } from '../index';

const pageOf = (count: number): number => {
  const raw = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('page');
  const n = raw === null || raw === '' ? 2 : Math.round(Number(raw));
  return Number.isFinite(n) ? Math.min(count, Math.max(0, n)) : 2;
};

function ReaderLayoutsScene() {
  const [init] = useState<QaSceneInit>(() => ({ doc: finishedBookDoc(), tab: 'read' }));
  const [images] = useState(() => finishedBookImages(init.doc!));
  const [start] = useState(() => pageOf(init.doc!.pages.length));
  const base = useQaController(init);
  const urlFor = useMemo(
    () => ((asset, o) => images[(typeof asset === 'string' ? asset : asset?.path) ?? ''] ?? base.urlFor(asset, o)) as typeof base.urlFor,
    [base, images]
  );
  return (
    <main aria-label="Reader" className={cn('h-[100dvh] min-w-0', CANVAS_BG, INK)}>
      <ImmersiveReader doc={init.doc!} urlFor={urlFor} initialPage={start === 0 ? 'cover' : start} intro={false} onExit={() => recordQaOp('client', { type: 'exit_reader' })} />
    </main>
  );
}

const scene: QaAppScene = { id: 'reader-layouts', title: 'Reader: a book whose pages are all laid out differently', Scene: ReaderLayoutsScene };
export default scene;
