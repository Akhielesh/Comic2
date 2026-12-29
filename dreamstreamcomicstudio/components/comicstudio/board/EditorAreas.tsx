// The page editor's four modes: Layout (the panels on the page), Pictures (what is drawn in them), Words (balloons and
// script) and Effects (what lies over the art). The editor opens on Layout. A mode chooses what a tap on the page does
// and which tools stand beside it; it is a place inside the editor, not a step in the app's history, and it stays through
// page turns. Something picked elsewhere (a balloon the Director shows, an overlay in Layers) brings its own mode.

import React from 'react';
import { ImageIcon, LayoutPanelLeft, Sparkles, Type } from 'lucide-react';
import type { StudioSelection } from '../types';

export type EditorArea = 'layout' | 'pictures' | 'words' | 'effects';

export const EDITOR_AREAS: readonly { id: EditorArea; label: string; hint: string; icon: React.ReactNode }[] = [
  { id: 'layout', label: 'Layout', hint: 'The panels on the page: their size, shape and order', icon: <LayoutPanelLeft className="h-4 w-4" aria-hidden /> },
  { id: 'pictures', label: 'Pictures', hint: 'What is drawn: point at it, change it, pick another version', icon: <ImageIcon className="h-4 w-4" aria-hidden /> },
  { id: 'words', label: 'Words', hint: 'Balloons, lettering and the script', icon: <Type className="h-4 w-4" aria-hidden /> },
  { id: 'effects', label: 'Effects', hint: 'Rain, light, speed lines and sound words over the art', icon: <Sparkles className="h-4 w-4" aria-hidden /> }
];

/** The mode an editor opens in: the one of what is already picked on that page, else Layout. */
export const openingArea = (selection: StudioSelection | null | undefined, pageId: string): EditorArea => {
  if (!selection || selection.pageId !== pageId || selection.surface !== 'page_editor') return 'layout';
  if (selection.lineIds.length) return 'words';
  return selection.layerIds?.length ? 'effects' : 'layout';
};
