// QA scene `simple-start` (KID-4; the scene contract is in qa/app/index.tsx): New comic's Simple start, the first of the
// two taps (docs/features/simple-creation.md § Make my comic). One question, one 16 px box with the mic, Add my drawings
// (and Take a photo under a coarse pointer), three picture starters, one ink "Make my comic", and "More ways to start".
//
//   ?surface=app&scene=simple-start                  empty: Make my comic waits for words or a drawing
//                                 &state=drawings    a story and three drawings: two ready, one that could not be
//                                                    opened (with Try again)
//                                 &state=pending     after the tap: "Getting your book ready…", everything waits
//                                 &dir=rtl           the page mirrors
//
// Phone: one column, the button docked at the foot, the starters out of the way while the keyboard is up. A phone held
// sideways and a tablet: the box beside the starters. A desktop: one 720 px column. Nothing reaches the network and
// nothing spends: Make my comic and every way in are recorded in window.__qaOps. The drawings are synthetic files made
// ready by a fake (their tiles show the picture starters' own art), never uploaded.

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, INK } from '../../../components/chat/studioDesign';
import { PrepareError, type PreparedImage } from '../../../components/comicstudio/refs/downscale';
import { SimpleStart, type SimpleStartWays } from '../../../components/comicstudio/start/SimpleStart';
import type { DrawingTrayDeps } from '../../../components/comicstudio/start/DrawingTray';
import { STORY_SEEDS } from '../../../components/comicstudio/start/StorySeeds';
import { recordQaOp } from '../../../components/comicstudio/testing/qaController';
import type { QaAppScene } from '../index';

export const SIMPLE_START_STATES = ['empty', 'drawings', 'pending'] as const;
export type SimpleStartSceneState = (typeof SIMPLE_START_STATES)[number];

const STORY = 'My cat Pip finds a door in the garden wall that only opens when it rains.';

const param = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  const v = new URLSearchParams(window.location.search).get(name);
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback;
};

/** Three synthetic drawings: two get ready (their tiles show the starters' art), the third cannot be opened. */
export const sceneDrawings = (): File[] => ['pip.png', 'door.png', 'blurry.png'].map((name) => new File([name], name, { type: 'image/png' }));

export const sceneTrayDeps = (state: SimpleStartSceneState): DrawingTrayDeps => {
  let n = 0;
  return {
    initial: state === 'empty' ? [] : sceneDrawings(),
    reject: async () => null,
    prepare: async (file) => {
      if (file.name === 'blurry.png') throw new PrepareError('decode', 'synthetic');
      const ready: PreparedImage = {
        blob: file,
        mimeType: 'image/png',
        w: 800,
        h: 1000,
        hash: `qa-${file.name}`,
        name: file.name || 'drawing.png',
        bytes: file.size,
        sourceBytes: file.size
      };
      return ready;
    },
    createUrl: () => STORY_SEEDS[n++ % STORY_SEEDS.length].src,
    revokeUrl: () => undefined
  };
};

/** Every way in is a recorded client op (`window.__qaOps`, kind 'client'): New comic would make the comic here. */
const record = (action: string) => () => recordQaOp('client', { action });

function SimpleStartScene() {
  const state = useMemo(() => param<SimpleStartSceneState>('state', SIMPLE_START_STATES, 'empty'), []);
  const dir = useMemo(() => param<'ltr' | 'rtl'>('dir', ['ltr', 'rtl'], 'ltr'), []);
  const [idea, setIdea] = useState(state === 'empty' ? '' : STORY);
  const [trayDeps] = useState(() => sceneTrayDeps(state));
  const ways: SimpleStartWays = {
    onDraft: record('new_comic_draft'),
    onStart: record('new_comic_step_by_step'),
    onStartBlank: record('new_comic_blank'),
    onClassic: record('new_comic_classic'),
    onHandmade: record('new_comic_handmade'),
    onImages: record('new_comic_images')
  };
  return (
    <main dir={dir} aria-label="New comic" className={cn('min-h-[100dvh] min-w-0', CANVAS_BG, INK)}>
      <SimpleStart
        idea={idea}
        onIdea={setIdea}
        pending={state === 'pending'}
        error={null}
        onMake={({ text, drawings }) => recordQaOp('client', { action: 'make_my_comic', text, drawings: drawings.map((d) => d.name) })}
        ways={ways}
        trayDeps={trayDeps}
      />
    </main>
  );
}

const scene: QaAppScene = { id: 'simple-start', title: 'New comic: the Simple start (Make my comic)', Scene: SimpleStartScene };
export default scene;
