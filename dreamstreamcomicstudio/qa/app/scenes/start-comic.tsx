// QA scene `start-comic` (the scene contract is in qa/app/index.tsx): New comic, the one way to start a comic
// (docs/features/simple-creation.md § Make my comic). One story box with the mic and Add my drawings, the four chips
// (Format, Length, Feel, Look), one ink "Make my comic", "Other ways", and six story ideas.
//
//   ?surface=app&scene=start-comic                   empty: every chip says You decide
//                                &state=words       the chips filled in from the words ("a funny 12-page manga")
//                                &state=library     "Start a comic like this": the book's look and format on the chips
//                                &state=usual       what the person saved for their next comics
//                                &state=drawings    a story and three drawings: two ready, one that could not be opened
//                                &state=young       a young creator: the large mic, the kids choices
//                                &state=error       a start that failed: the words are kept, Try again
//                                &state=pending     after the tap: "Getting your book ready…", everything waits
//                                &dir=rtl           the page mirrors
//
// Nothing reaches the network and nothing spends: Make my comic and every way in are recorded in window.__qaOps. The
// drawings are synthetic files made ready by a fake (their tiles show the story ideas' own art), never uploaded.

import React, { useMemo, useState } from 'react';
import { ORIGINAL_SLUGS } from '../../../shared/comic/originals';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, INK } from '../../../components/chat/studioDesign';
import { PrepareError, type PreparedImage } from '../../../components/comicstudio/refs/downscale';
import { lookBriefOf, withLookBrief } from '../../../components/comicstudio/library/originalLooks';
import type { DrawingTrayDeps } from '../../../components/comicstudio/start/DrawingTray';
import { StartComic, type StartWays } from '../../../components/comicstudio/start/StartComic';
import { STORY_SEEDS } from '../../../components/comicstudio/start/StorySeeds';
import { recordQaOp } from '../../../components/comicstudio/testing/qaController';
import type { QaAppScene } from '../index';

export const START_COMIC_STATES = ['empty', 'words', 'library', 'usual', 'drawings', 'young', 'error', 'pending'] as const;
export type StartComicState = (typeof START_COMIC_STATES)[number];

const STORY = 'My cat Pip finds a door in the garden wall that only opens when it rains.';
const IDEAS: Partial<Record<StartComicState, string>> = {
  empty: '',
  usual: '',
  words: 'A funny 12-page manga about a dragon who is scared of the dark, and the night-shift firefly who keeps him company.',
  library: withLookBrief(STORY, lookBriefOf(ORIGINAL_SLUGS.harbor) ?? '')
};

const param = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  const v = new URLSearchParams(window.location.search).get(name);
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback;
};

/** Three synthetic drawings: two get ready (their tiles show the story ideas' art), the third cannot be opened. */
export const sceneDrawings = (): File[] => ['pip.png', 'door.png', 'blurry.png'].map((name) => new File([name], name, { type: 'image/png' }));

export const sceneTrayDeps = (state: StartComicState): DrawingTrayDeps => {
  let n = 0;
  return {
    initial: state === 'drawings' ? sceneDrawings() : [],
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

function StartComicScene() {
  const state = useMemo(() => param<StartComicState>('state', START_COMIC_STATES, 'empty'), []);
  const dir = useMemo(() => param<'ltr' | 'rtl'>('dir', ['ltr', 'rtl'], 'ltr'), []);
  const [idea, setIdea] = useState(IDEAS[state] ?? STORY);
  const [name, setName] = useState('');
  const [trayDeps] = useState(() => sceneTrayDeps(state));
  const ways: StartWays = {
    onBlank: record('new_comic_blank'),
    onHandmade: record('new_comic_handmade'),
    onClassic: record('new_comic_classic'),
    onImages: record('new_comic_images')
  };
  return (
    <main dir={dir} aria-label="New comic" className={cn('min-h-[100dvh] min-w-0', CANVAS_BG, INK)}>
      <StartComic
        idea={idea}
        onIdea={setIdea}
        name={name}
        onName={setName}
        pending={state === 'pending'}
        error={state === 'error' ? { message: "Couldn't create your comic. Check your connection and try again.", onRetry: record('try_again') } : null}
        young={state === 'young'}
        usual={state === 'usual' ? { kind: 'webtoon', look: 'Look: Noir ink.' } : undefined}
        onMake={({ text, drawings }) => recordQaOp('client', { action: 'make_my_comic', text, drawings: drawings.map((d) => d.name) })}
        ways={ways}
        trayDeps={trayDeps}
      />
    </main>
  );
}

const scene: QaAppScene = { id: 'start-comic', title: 'New comic: the one way to start a comic', Scene: StartComicScene };
export default scene;
