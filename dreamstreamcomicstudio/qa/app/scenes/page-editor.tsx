// QA scene `page-editor`: the page editor over a drawn page whose panels are editable, so it opens on Layout with the
// handles on the page itself.
//
//   ?surface=app&scene=page-editor        &area=layout | pictures | words | effects   the mode it opens in
//
// The real editor over the browser-safe QA controller: nothing reaches the network and nothing spends.

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, INK } from '../../../components/chat/studioDesign';
import { EDITOR_AREAS } from '../../../components/comicstudio/board/EditorAreas';
import { PageEditor } from '../../../components/comicstudio/board/PageEditor';
import { handLayoutDemoDoc } from '../../../components/comicstudio/layout/LayoutGallery';
import { useQaController, type QaSceneInit } from '../../../components/comicstudio/testing/qaController';
import type { QaAppScene } from '../index';

/** A synthetic drawing of three panels, where this doc's panels are: no network, no real art. */
const DRAWING = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 900"><rect width="600" height="900" fill="white"/>${[
    [18, 27, 564, 405],
    [18, 468, 270, 405],
    [312, 468, 270, 405]
  ]
    .map(([x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="wheat" stroke="black" stroke-width="5"/>`)
    .join('')}<circle cx="300" cy="230" r="90" fill="gold"/><circle cx="150" cy="680" r="60" fill="teal"/><circle cx="450" cy="680" r="60" fill="coral"/></svg>`
)}`;

function PageEditorScene() {
  const [init] = useState<QaSceneInit>(() => ({ doc: { ...handLayoutDemoDoc('fits'), id: 'proj_qa_page_editor' }, tab: 'pages', caps: { composedPages: true } }));
  const base = useQaController(init);
  const studio = useMemo(() => ({ ...base, urlFor: (asset: Parameters<typeof base.urlFor>[0]) => (asset ? DRAWING : undefined) }), [base]);
  const [area] = useState(() => {
    const asked = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('area');
    return EDITOR_AREAS.find((a) => a.id === asked)?.id;
  });
  const page = studio.doc?.pages[0];
  return (
    <main aria-labelledby="page-editor-title" className={cn('min-h-[100dvh] min-w-0', CANVAS_BG, INK)}>
      <h1 id="page-editor-title" className="sr-only">
        Page editor
      </h1>
      {studio.doc && page && <PageEditor studio={studio} doc={studio.doc} pageId={page.id} initialArea={area} />}
    </main>
  );
}

const scene: QaAppScene = { id: 'page-editor', title: 'Page editor: Layout, Pictures, Words and Effects', Scene: PageEditorScene };
export default scene;
