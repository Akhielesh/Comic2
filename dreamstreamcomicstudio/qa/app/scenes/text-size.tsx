// QA scene `text-size` (ios2-ctx; the scene contract is in qa/app/index.tsx; docs/features/ios-app-bridge.md § 6): the
// real studio at the largest text size the iPhone app can give it. Inside the app a v2 `app.context` carries the
// person's Dynamic Type as `textScale`; the studio holds it to its own range and applies it through one property
// (services/appChrome.ts applyTextScale: every absolute font size and line height of the page's stylesheets restated
// against `--ds-type-scale`; inline sizes, so comic lettering and art, never change). This scene applies the top of
// that range (STUDIO_TYPE_MAX) to the whole page, exactly as the app's largest size does, and mounts the real studio
// shell over the browser-safe QA controller: the studio header, the conversation and its composer, the stage strip,
// the Board and, on a phone's Board, the Director Dock, with the ⋯ menu and the sheets one tap away (the bars, the
// header, the tab bar or rail and the Dock's row, keep their own size, as an iOS app's bars do). The layout smoke
// measures it at every width it measures app scenes (320 px up, portrait and landscape): nothing clips, overlaps or
// loses a 44 px target. tests/e2e/studio.textscale.spec.ts walks it at 320, 375 and 430 px and 852 × 393, with the menu
// and a sheet open. Synthetic comic only; nothing reaches the network and nothing spends.

import React, { useLayoutEffect, useMemo } from 'react';
import { ComicStudioShell } from '../../../components/comicstudio/ComicStudio';
import { parseQaParams, qaSceneFromParams, recordQaOp, useQaController } from '../../../components/comicstudio/testing/qaController';
import { STUDIO_TYPE_MAX, applyTextScale } from '../../../services/appChrome';
import type { QaAppScene } from '../index';

/** The studio with the largest text size applied before its first paint, taken away again when the scene goes. */
function TextSizeScene(): React.ReactElement {
  useLayoutEffect(() => {
    applyTextScale(STUDIO_TYPE_MAX);
    return () => {
      applyTextScale(1);
    };
  }, []);
  const studio = useQaController(useMemo(() => qaSceneFromParams(parseQaParams('?surface=studio&fixture=lake-1p&tab=pages')), []));
  return (
    <div data-type-scale={STUDIO_TYPE_MAX} style={{ height: '100dvh', width: '100%', overflow: 'hidden' }}>
      <ComicStudioShell studio={studio} onBack={() => recordQaOp('client', { type: 'back' })} />
    </div>
  );
}

const scene: QaAppScene = {
  id: 'text-size',
  title: 'The studio at the iPhone app’s largest text size',
  Scene: TextSizeScene
};

export default scene;
