// Storyboard mode's link between the reader and the owner's studio (dr-storyboard). Tiny on purpose: the reader's page
// slots read this context to draw a planned page, and only the owner's StoryboardReader fills it, with the page renderer
// (confidence/StoryboardPage) and the panel tap. The shared, public and embedded readers never fill it, so they never
// load the wireframe code at all: ReaderSlot draws a storyboard item only through `Page` here.

import { createContext, type ComponentType } from 'react';
import type { ComicDoc, Page } from '../../../shared/comic/doc';
import type { StoryboardPanelRef } from './storyboardModel';

export interface StoryboardPageProps {
  doc: ComicDoc;
  /** The blueprint page (the storyboard item's page). */
  page: Page;
  /** The page box on screen (CSS px). */
  width: number;
  height: number;
  /** Page aspect (w/h) of the box. */
  aspect: number;
  letteringAriaHidden: boolean;
  visibleLineIds?: ReadonlySet<string>;
}

export interface StoryboardSlot {
  /** Draws a planned page (confidence/StoryboardPage). */
  Page: ComponentType<StoryboardPageProps>;
  /** A tapped panel caption: the owner's StoryboardReader opens the panel's sheet. */
  onPanel(ref: StoryboardPanelRef, opener: HTMLElement): void;
}

/** Null everywhere but the owner's storyboard: a storyboard item then draws nothing (it is never made there anyway). */
export const StoryboardContext = createContext<StoryboardSlot | null>(null);
