// The Panel sheet's body (VIS-1; docs/features/direct.md): "Page N · Panel M" with previous/next and Close, the tabs
// (icon + one word; the big-picture variant has Camera · Faces · Light and a Magic row), the tab's picture tiles, and
// the bottom bar. Every pick is one free `panel` edit through the studio's patch (one Undo, the toast names it); on a
// drawn page it is saved to the plan and the bar offers "Redraw panel N". Keys on fine pointers: 1-9 shots,
// Shift+1-6 angles, M the Mood tab, [ and ] the previous and next panel.
//
// Self-contained: the host (PanelSheet) only presents it. Reopens on the tab used last in this visit to the studio.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, ChevronLeft, ChevronRight, MessageSquareText, Smile, Sparkles, SunMoon, Users, Wrench, X } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import { directEdit, type DirectChange } from '../../../../shared/comic/direct/ops';
import { controlsProfile, type DirectTab } from '../../../../shared/comic/direct/profile';
import { nextTweaksFor } from '../../../../shared/comic/direct/suggest';
import { ANGLES, SHOTS } from '../../../../shared/comic/direct/vocab';
import { MUTED } from '../../../chat/studioDesign';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../ds/Tabs';
import { announce } from '../../../ds/announce';
import type { StudioController } from '../../types';
import { studioByok } from '../../board/boardModel';
import { GhostButton, IconButton } from '../../board/ui';
import { useFormFactor } from '../../mobile/useFormFactor';
import { useStudioPrices } from '../../usage/useStudioPrices';
import { BottomBar } from './BottomBar';
import { CameraTab } from './CameraTab';
import { FixTab } from './FixTab';
import { MoodTab } from './MoodTab';
import { PeopleTab } from './PeopleTab';
import { WordsTab } from './WordsTab';
import { directBarOf, lastDirectTab, rememberDirectTab } from './directModel';

export interface DirectPanelProps {
  studio: StudioController;
  pageId: string;
  panelId: string;
  /** Move the sheet to another panel of the same page (previous/next, [ and ]). */
  onPanel: (panelId: string) => void;
  onClose: () => void;
  /** Open the page in the editor (mark an area there). Absent where there is no editor (the storyboard reader). */
  onOpenPage?: () => void;
  /** The tab to open on (tests, the QA scene); otherwise the one used last. */
  initialTab?: DirectTab;
  /** Focus the first control when it opens (a sheet or a popover). */
  autoFocus?: boolean;
  /** A translated edition is shown (the page editor's language switch): Words leaves the lettering style to the original. */
  edition?: boolean;
}

const TAB_ICONS: Record<DirectTab, React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>> = {
  camera: Camera,
  mood: SunMoon,
  people: Users,
  words: MessageSquareText,
  fix: Wrench
};

const tabWord = (tab: DirectTab, big: boolean): string =>
  tab === 'camera' ? 'Camera' : tab === 'mood' ? (big ? 'Light' : 'Mood') : tab === 'people' ? (big ? 'Faces' : 'People') : tab === 'words' ? 'Words' : 'Fix';

/** A key that types into a field belongs to the field. */
const typing = (el: EventTarget | null): boolean => {
  const node = el as HTMLElement | null;
  if (!node || !node.tagName) return false;
  return node.isContentEditable || node.tagName === 'INPUT' || node.tagName === 'TEXTAREA' || node.tagName === 'SELECT';
};

export const DirectPanel: React.FC<DirectPanelProps> = ({ studio, pageId, panelId, onPanel, onClose, onOpenPage, initialTab, autoFocus, edition = false }) => {
  const doc = studio.doc;
  const ff = useFormFactor();
  const prices = useStudioPrices(studio);
  const profile = useMemo(() => (doc ? controlsProfile(studio.caps, doc, { widthClass: ff.widthClass, coarse: ff.coarse }) : null), [doc, studio.caps, ff.widthClass, ff.coarse]);
  const big = profile?.variant === 'big';
  const [tab, setTabState] = useState<DirectTab>(() => initialTab ?? lastDirectTab());
  const [lastLabel, setLastLabel] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const setTab = (next: DirectTab) => {
    setTabState(next);
    rememberDirectTab(next);
  };

  // A new panel: its own last pick and note (the bar's Undo speaks for this panel's picks only).
  useEffect(() => {
    setNote(null);
    setLastLabel(null);
  }, [panelId]);

  useEffect(() => {
    if (autoFocus) rootRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
    // Only when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const page = doc?.pages.find((p) => p.id === pageId);
  const panel = page?.panels.find((p) => p.id === panelId);

  if (!doc || !page || !panel || !profile) {
    return (
      <div className="p-3" data-testid="direct-panel">
        <p className={cn('m-0 text-[13px]', MUTED)}>That panel is no longer on the page.</p>
        <GhostButton size="sm" className="mt-2" onClick={onClose}>
          Close
        </GhostButton>
      </div>
    );
  }

  const tabs = profile.tabs;
  const current: DirectTab = tabs.includes(tab) ? tab : tabs[0];
  const bar = directBarOf(doc, page, panel, { kid: big });
  const readOnly = bar.readOnly;
  const byok = studioByok(studio, doc);
  const panels = [...page.panels].sort((a, b) => a.n - b.n);
  const at = panels.findIndex((p) => p.id === panel.id);
  const prev = at > 0 ? panels[at - 1] : null;
  const next = at >= 0 && at < panels.length - 1 ? panels[at + 1] : null;

  const apply = (change: DirectChange) => {
    if (readOnly) return;
    const edit = directEdit(doc, { pageId: page.id, panelId: panel.id }, change);
    if (edit.ok === false) {
      setNote(edit.reason);
      announce(edit.reason);
      return;
    }
    setNote(null);
    setLastLabel(edit.label);
    announce(edit.cost === 'redraw' ? `${edit.label}. Saved to the plan; panel ${panel.n} needs a redraw to show it.` : `${edit.label}. Saved, free.`);
    // One pick, one Undo under its own name (never merged into the one before, so the name always says what Undo does).
    void studio.patch(edit.ops, {
      undo: true,
      label: edit.label,
      onFailed: () => setNote('That change didn’t save. Check your connection and try again.')
    });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Arrow keys belong to the sheet (its radiogroups and buttons): they never reach the page behind it, where the
    // editor and the readers turn the page on ← and →.
    if (e.key.startsWith('Arrow')) e.stopPropagation();
    if (!profile.keys || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
    const digit = /^Digit([1-9])$/.exec(e.code)?.[1];
    if (digit) {
      const i = Number(digit) - 1;
      if (e.shiftKey) {
        const angle = ANGLES[i];
        if (!angle) return;
        e.preventDefault();
        apply({ kind: 'angle', angle: angle.id });
      } else {
        const shot = SHOTS[i];
        if (!shot) return;
        e.preventDefault();
        apply({ kind: 'shot', shot: shot.id });
      }
      return;
    }
    if (e.shiftKey) return;
    if (e.code === 'KeyM' && tabs.includes('mood')) {
      e.preventDefault();
      setTab('mood');
    } else if (e.code === 'BracketLeft' && prev) {
      e.preventDefault();
      onPanel(prev.id);
    } else if (e.code === 'BracketRight' && next) {
      e.preventDefault();
      onPanel(next.id);
    }
  };

  const tabProps = { doc, page, panel, profile, kid: big, readOnly, apply };
  const magic = big ? nextTweaksFor(doc, page, panel) : [];

  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div ref={rootRef} data-testid="direct-panel" data-variant={profile.variant} data-panel={panel.n} className="flex min-w-0 flex-col" onKeyDown={onKeyDown}>
      <div className="flex min-w-0 items-center gap-1 px-3 pt-2.5">
        <IconButton label={prev ? `Panel ${prev.n}` : 'No earlier panel'} size="sm" disabled={!prev} onClick={() => prev && onPanel(prev.id)} data-testid="direct-prev">
          <ChevronLeft className="h-4 w-4" aria-hidden />
        </IconButton>
        <h2 className="m-0 min-w-0 flex-1 truncate text-center text-[14px] font-semibold text-[var(--ds-ink)]" data-testid="direct-title">
          Page {page.n} · Panel {panel.n}
        </h2>
        <IconButton label={next ? `Panel ${next.n}` : 'No later panel'} size="sm" disabled={!next} onClick={() => next && onPanel(next.id)} data-testid="direct-next">
          <ChevronRight className="h-4 w-4" aria-hidden />
        </IconButton>
        <IconButton label="Close" size="sm" onClick={onClose} data-testid="direct-close">
          <X className="h-4 w-4" aria-hidden />
        </IconButton>
      </div>
      {magic.length > 0 && (
        <div role="group" aria-label="Magic" className="flex min-w-0 flex-wrap gap-1.5 px-3 pt-2" data-testid="direct-magic">
          {magic.map((chip) => (
            <GhostButton key={chip.id} size="sm" disabled={readOnly} onClick={() => apply(chip.change)} data-magic={chip.id}>
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden /> {chip.label}
            </GhostButton>
          ))}
        </div>
      )}
      <Tabs value={current} onValueChange={(v) => setTab(v as DirectTab)} className="flex min-w-0 flex-col">
        <div className="px-3 pt-2">
          <TabsList label={`Panel ${panel.n}`} fullWidth size="sm">
            {tabs.map((t) => {
              const Icon = t === 'people' && big ? Smile : TAB_ICONS[t];
              return (
                <TabsTrigger key={t} value={t} data-testid={`direct-tab-${t}`}>
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden /> {tabWord(t, big)}
                </TabsTrigger>
              );
            })}
          </TabsList>
        </div>
        <div className="min-w-0 px-3 pb-3 pt-3">
          <TabsContent value="camera">
            <CameraTab {...tabProps} />
          </TabsContent>
          <TabsContent value="mood">
            <MoodTab {...tabProps} studio={studio} />
          </TabsContent>
          <TabsContent value="people">
            <PeopleTab {...tabProps} studio={studio} />
          </TabsContent>
          {tabs.includes('words') && (
            <TabsContent value="words">
              <WordsTab studio={studio} doc={doc} page={page} kid={big} edition={edition} />
            </TabsContent>
          )}
          {tabs.includes('fix') && (
            <TabsContent value="fix">
              <FixTab studio={studio} page={page} panel={panel} byok={byok} prices={prices} onOpenPage={onOpenPage} />
            </TabsContent>
          )}
          {note && (
            <p role="status" className="m-0 mt-2 text-[12px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]" data-testid="direct-note">
              {note}
            </p>
          )}
        </div>
      </Tabs>
      <div className="sticky bottom-0 min-w-0 border-t border-[var(--ds-hairline)] bg-[var(--ds-surface-strong)] px-3 py-2.5">
        <BottomBar studio={studio} doc={doc} page={page} panel={panel} kid={big} byok={byok} prices={prices} lastLabel={lastLabel} onOpenPage={onOpenPage} />
      </div>
    </div>
  );
};

export default DirectPanel;
