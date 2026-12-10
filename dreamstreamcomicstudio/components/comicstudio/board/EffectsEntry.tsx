// The way into the Effects drawer from the page editor (fn-effects; docs/features/pro-edit.md § Effects for everyone):
// "Effects · Free" beside Layout and Page design in the page actions, on a drawn page whose art the owner may see. Thin:
// the drawer (its tiles, previews and sound words: editor/assets/EffectsDrawer) loads when it first opens. Only the tile
// catalogue's metadata (shared/comic/assets/effects: names and parameters, no drawing code) ships with the editor, for
// the one rule of where effects go (effectsCanGoOn); the fx registry it reads is already there for the page's overlays.

import React, { Suspense, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { Page } from '../../../shared/comic/doc';
import { effectsCanGoOn } from '../../../shared/comic/assets/effects';
import type { StudioController } from '../types';
import { GhostButton } from './ui';

const EffectsDrawer = React.lazy(() => import('../editor/assets/EffectsDrawer'));

/** The page carries a drawing the owner may see, with panels to put effects in. */
export const effectsButtonShown = (page: Page | null | undefined): boolean => effectsCanGoOn(page);

export interface EffectsButtonProps {
  studio: StudioController;
  page: Page;
  /** The panel it opens on (the editor's "Where" panel). */
  panelId?: string;
  editionLang?: string;
  sourceName?: string;
  onSelectLayer?: (id: string) => void;
  disabled?: boolean;
  /** Opens with the drawer showing (the QA scene and gallery); the editor starts it shut. */
  defaultOpen?: boolean;
}

export const EffectsButton: React.FC<EffectsButtonProps> = ({ studio, page, panelId, editionLang, sourceName, onSelectLayer, disabled, defaultOpen = false }) => {
  const [open, setOpen] = useState(defaultOpen);
  const anchor = useRef<HTMLSpanElement>(null);
  if (!effectsButtonShown(page)) return null;
  return (
    <>
      <span ref={anchor} className="inline-flex min-w-0">
        <GhostButton
          size="sm"
          aria-haspopup="dialog"
          aria-expanded={open}
          disabled={disabled}
          onClick={() => setOpen((o) => !o)}
          className="min-w-0"
          data-testid="editor-effects"
        >
          {/* The name is the words on it ("Effects · Free"): the page is the one in the editor. */}
          <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden /> <span className="truncate">Effects</span>{' '}
          <span className="shrink-0 font-normal text-[var(--ds-muted)]">· Free</span>
        </GhostButton>
      </span>
      {open && (
        <Suspense fallback={null}>
          <EffectsDrawer
            open
            onClose={() => setOpen(false)}
            anchorRef={anchor}
            studio={studio}
            pageId={page.id}
            {...(panelId ? { panelId } : {})}
            {...(editionLang ? { editionLang } : {})}
            {...(sourceName ? { sourceName } : {})}
            {...(onSelectLayer ? { onSelectLayer } : {})}
          />
        </Suspense>
      )}
    </>
  );
};
