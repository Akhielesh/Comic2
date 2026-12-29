// QA scene `style-page`: the Style page of a book that is finished, on its own cover and twelve pages.
//
//   ?surface=app&scene=style-page                 the finished book in its look
//                                &state=sample    a look chosen, nothing drawn: its sample drawing stands in
//                                &state=colours   a look with no sample drawing: its colours, large
//                                &state=new       no look yet: the looks to start from
//
// The three sections (Your look, Choose a look, Lettering) switch as in the studio. Over the browser-safe QA controller:
// nothing reaches the network and nothing spends.

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, INK } from '../../../components/chat/studioDesign';
import { StyleTab } from '../../../components/comicstudio/board/StyleTab';
import { useQaController, type QaSceneInit } from '../../../components/comicstudio/testing/qaController';
import { emptyRender, type ComicDoc } from '../../../shared/comic/doc';
import { finishedBookDoc, finishedBookImages } from '../finishedBook';
import type { QaAppScene } from '../index';

const STATES = ['book', 'sample', 'colours', 'new'] as const;
export type StylePageState = (typeof STATES)[number];

export const stylePageDoc = (state: StylePageState = 'book'): ComicDoc => {
  const doc = finishedBookDoc(state === 'colours' ? 'cozy-anime' : 'ligne-claire');
  if (state === 'book') return doc;
  return {
    ...doc,
    cover: { ...doc.cover, render: emptyRender() },
    pages: doc.pages.map((p) => ({ ...p, balloons: [], artMode: undefined, render: emptyRender() })),
    ...(state === 'new' ? { style: { status: 'empty' as const, refs: [], options: [] } } : {})
  };
};

const stateOf = (): StylePageState => {
  const v = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('state');
  return (STATES as readonly string[]).includes(v ?? '') ? (v as StylePageState) : 'book';
};

function StylePageScene() {
  const [init] = useState<QaSceneInit>(() => ({ doc: stylePageDoc(stateOf()), tab: 'style' }));
  const [images] = useState(() => finishedBookImages(finishedBookDoc()));
  const base = useQaController(init);
  const studio = useMemo(
    () => ({ ...base, urlFor: ((asset, o) => images[(typeof asset === 'string' ? asset : asset?.path) ?? ''] ?? base.urlFor(asset, o)) as typeof base.urlFor }),
    [base, images]
  );
  return (
    <main aria-labelledby="style-page-title" className={cn('h-[100dvh] min-w-0 overflow-y-auto', CANVAS_BG, INK)}>
      <h1 id="style-page-title" className="sr-only">
        Style
      </h1>
      {studio.doc && <StyleTab studio={studio} doc={studio.doc} />}
    </main>
  );
}

const scene: QaAppScene = { id: 'style-page', title: 'Style page: a finished book in its look, on its own pages', Scene: StylePageScene };
export default scene;
