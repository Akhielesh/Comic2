// Client feature module: book timeline, versions and the media bin (cards: versions; tabs: media).
// Owner: P1-TIMELINE (wave 1). Registered through ../features.ts (contract §13.2).
// BookTimeline itself is mounted by the shell's dock slot (P1-SHELL) and, compact, by the page
// editor (P2-EDITOR); VersionStack replaces ImageFrame's VersionStrip (P2-BOARD).

import React from 'react';
import { BookImage, Images } from 'lucide-react';
import type { FeatureModule } from '../extensions';
import { hasMedia } from './bookModel';
import { CoverTab, coverTabVisible } from '../board/CoverTab';
import { FinishingCard } from './FinishingCard';
import { MediaTab } from './MediaTab';
import { VersionsCard } from './VersionsCard';

export const feature: FeatureModule = {
  // `finishing`: the free "While it draws" card (fn-premiere) a page run posts with its progress; its settled line comes
  // from shared/comic/settle.ts summaryOf.
  cards: [
    { type: 'versions', Component: VersionsCard },
    { type: 'finishing', Component: FinishingCard }
  ],
  tabs: [
    {
      id: 'cover',
      label: 'Cover',
      icon: React.createElement(BookImage, { className: 'h-4 w-4', 'aria-hidden': true }),
      order: 450,
      Component: CoverTab,
      visible: (doc) => coverTabVisible(doc)
    },
    {
      id: 'media',
      label: 'Assets',
      icon: React.createElement(Images, { className: 'h-4 w-4', 'aria-hidden': true }),
      order: 500,
      Component: MediaTab,
      visible: (doc) => hasMedia(doc)
    }
  ]
};

export { BookTimeline } from './BookTimeline';
export type { BookTimelineProps } from './BookTimeline';
export { VersionStack } from './VersionStack';
export type { VersionStackProps } from './VersionStack';
export { MediaBin } from './MediaBin';
export { MediaTab } from './MediaTab';
export { VersionsCard } from './VersionsCard';
export { FinishingCard } from './FinishingCard';
export { PlateView, PlateEditor } from './PlateView';
export { plateLayout, PLATE_COLORS, PLATE_FONTS, PLATE_WIDTH, type PlateKind, type PlateLayout } from './plates';
export { UndoToast, useTimelineEdit } from './UndoToast';
export { CompareView } from './CompareView';
export * as bookModel from './bookModel';
