// QA scene `picture-picker` (KID-4; the scene contract is in qa/app/index.tsx): the Book card's four free pickers open
// (docs/features/simple-creation.md § The Book card), so each can be checked at every width without a tap. The young
// creator's Book card from the `book-card` scene, with one picker already open:
//
//   ?surface=app&scene=picture-picker                  Pick a look: picture tiles of looks, Different ones
//                                   &picker=length     How long: page counts with their reading minutes
//                                   &picker=characters Characters: each name to change, Remove, Add a character
//                                   &picker=parts      In your book: its parts, who it is for, what each step costs
//                                   &as=sheet          the phone's bottom sheet, at any width
//                                   &as=popover        the tablet and desktop popover, anchored to its tile
//
// With no `as`, the screen decides, as in the studio (a sheet on a phone, a popover elsewhere). Over the browser-safe
// QA controller (components/comicstudio/testing/qaController.ts): nothing reaches the network and nothing spends;
// every pick is a recorded patch in window.__qaOps. The allowance view reads a synthetic usage status published
// before the first render. Synthetic comic only.

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE } from '../../../components/chat/studioDesign';
import { BookCard } from '../../../components/comicstudio/simple/BookCard';
import { useQaController, type QaSceneInit } from '../../../components/comicstudio/testing/qaController';
import { publishAllowanceStatus } from '../../../services/usageAllowance';
import { bookCardAllowance, bookCardSceneDoc } from './book-card';
import type { QaAppScene } from '../index';

export const PICTURE_PICKERS = ['look', 'length', 'characters', 'parts'] as const;
export type PicturePickerSceneKind = (typeof PICTURE_PICKERS)[number];
export const PICKER_PRESENTATIONS = ['sheet', 'popover'] as const;
export type PickerPresentation = (typeof PICKER_PRESENTATIONS)[number];

const param = <T extends string>(name: string, allowed: readonly T[]): T | undefined => {
  if (typeof window === 'undefined') return undefined;
  const v = new URLSearchParams(window.location.search).get(name);
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : undefined;
};

const TITLES: Record<PicturePickerSceneKind, string> = { look: 'Pick a look', length: 'How long', characters: 'Characters', parts: 'In your book' };

const Card: React.FC<{ picker: PicturePickerSceneKind; as?: PickerPresentation }> = ({ picker, as }) => {
  const [init] = useState<QaSceneInit>(() => ({ doc: bookCardSceneDoc('young'), tab: 'story', caps: { simple: true, youngCreator: true } }));
  const studio = useQaController(init);
  const plan = studio.doc?.workPlan;
  if (!plan) return null;
  return (
    <div className="mx-auto w-full min-w-0 max-w-xl px-4 pb-[min(70vh,480px)] pt-2 sm:px-6">
      <BookCard plan={plan} studio={studio} pickerPresentation={as} initialPicker={picker} />
    </div>
  );
};

function PicturePickerScene() {
  const picker = useMemo(() => param('picker', PICTURE_PICKERS) ?? 'look', []);
  const as = useMemo(() => param('as', PICKER_PRESENTATIONS), []);
  // The young creator's card reads shares of a synthetic usage status (published before the first render).
  useState(() => {
    publishAllowanceStatus(bookCardAllowance(63));
    return null;
  });
  return (
    <main aria-labelledby="picture-picker-title" className={cn('flex min-h-[100dvh] min-w-0 flex-col', CANVAS_BG, INK)}>
      <header className="mx-auto flex w-full min-w-0 max-w-xl shrink-0 flex-col gap-2 px-4 pb-2 pt-4 sm:px-6">
        <p className={cn('m-0', OVERLINE)}>Make my comic</p>
        <h1 id="picture-picker-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          The Book card’s pickers
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>
          {TITLES[picker]}, open{as === 'sheet' ? ' as the phone’s sheet' : as === 'popover' ? ' as the popover beside its tile' : ''}. Every pick is free, with Undo.
        </p>
      </header>
      <Card picker={picker} as={as} />
    </main>
  );
}

const scene: QaAppScene = { id: 'picture-picker', title: 'Make my comic: the Book card’s Look, Length, Characters and In your book pickers, open (sheet or popover)', Scene: PicturePickerScene };
export default scene;
