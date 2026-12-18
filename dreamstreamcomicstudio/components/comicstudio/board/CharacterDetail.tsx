import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pencil } from 'lucide-react';
import type { AssetRef, CharacterLook } from '../../../shared/comic/doc';
import { versionList } from '../../../shared/comic/book';
import { effectiveRating } from '../../../shared/comic/safety';
import type { StudioController } from '../types';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../ds/Tabs';
import { IconButton } from '../../ds/IconButton';
import { prefersReducedMotion } from '../../ds/useReducedMotion';
import { CHIP, CHIP_VARIANT, FOCUS_RING } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import { feel } from '../mobile/feedback';
import { capturePointer } from '../mobile/touch/pointerPolicy';
import { castRoleLabel, KIND_NAME, kindOf } from '../conversation/cards/castVisual';
import { VersionStack } from '../timeline/VersionStack';
import { TimelineDialog } from '../timeline/ui';
import { ImageFrame, frameSources, VIEW_MAX_W } from './ImageFrame';
import { GhostButton } from './ui';

const LOOK_LABELS: Partial<Record<keyof CharacterLook, string>> = {
  species: 'Species', age: 'Age', gender: 'Gender', build: 'Build', face: 'Face', hair: 'Hair', eyes: 'Eyes',
  skin: 'Skin', outfit: 'Outfit', palette: 'Colors', props: 'Props', markings: 'Markings', marks: 'Distinguishing marks'
};

export const characterCardId = (id: string) => `cast-character-${id}`;

/** A horizontal swipe on the portrait that browses the cast: this far, and mostly sideways. */
export const CAST_SWIPE_PX = 48;

/** Which way a finished pointer gesture browses the cast: +1 next, -1 previous, 0 none (a tap, a scroll, a short drag). */
export const castSwipeStep = (dx: number, dy: number): -1 | 0 | 1 => (Math.abs(dx) >= CAST_SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 1.5 ? (dx < 0 ? 1 : -1) : 0);

/** The cast strip's chips (the CHIP recipe): the one shown on the accent-soft tint with the accent edge, as the source chips. */
const CAST_CHIP_CURRENT = 'border-[var(--ds-accent)] bg-[var(--ds-accent-soft)] text-[var(--ds-ink)]';
const CAST_CHIP_IDLE = `${CHIP_VARIANT.outline} hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)]`;

/** What the inspector remembers for each character while it stays open: the tab and the portrait shown. */
interface CharacterView {
  tab?: string;
  path?: string;
}

/**
 * Read a character at portrait size, and page through the cast without closing it (codex-asks-17; the hand port of #295):
 * previous and next buttons with a count, a strip of the cast's names (arrow keys, Home and End move along it), and a
 * swipe on the portrait. Each character keeps the tab and portrait source you left it on; its saved sheets are its own
 * VersionStack. Nothing here edits or spends: changing a saved sheet still uses the existing version/undo flow.
 */
export function CharacterDetail({ studio, characterId, onClose }: { studio: StudioController; characterId: string; onClose: () => void }) {
  const doc = studio.doc;
  const cast = doc?.cast ?? [];
  const [activeId, setActiveId] = useState(characterId);
  /** The one shown left the comic while the inspector was open: its name, for the note that says why another is shown. */
  const [left, setLeft] = useState<string | null>(null);
  useEffect(() => {
    setActiveId(characterId);
    setLeft(null);
  }, [characterId]);
  const [views, setViews] = useState<Record<string, CharacterView>>({});
  const strip = useRef<HTMLDivElement>(null);
  const portrait = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ x: number; y: number; pointer: number } | null>(null);
  /** The last character shown, and where it stood in the cast. */
  const lastShown = useRef<{ id: string; name: string; index: number } | null>(null);
  const found = cast.findIndex((entry) => entry.id === activeId);
  // Removed while the inspector is open (a Director edit, its add undone, another tab): the nearest one still in the cast
  // takes its place (the one after it, or the new last), so Previous, Next and the strip stay. Only an empty cast is a
  // dead end.
  const index = found >= 0 ? found : cast.length ? Math.min(lastShown.current?.index ?? 0, cast.length - 1) : -1;
  const character = index >= 0 ? cast[index] : undefined;
  const shownId = character?.id ?? activeId;
  useEffect(() => {
    if (found >= 0) {
      lastShown.current = { id: cast[found].id, name: cast[found].name, index: found };
      return;
    }
    if (!character) return;
    setLeft(lastShown.current?.id === activeId && lastShown.current.name ? lastShown.current.name : 'That character');
    setActiveId(character.id);
  }, [found, character, activeId, cast]);
  const selectedPath = views[shownId]?.path;
  const tab = views[shownId]?.tab ?? 'portrait';
  const remember = (patch: CharacterView) => setViews((previous) => ({ ...previous, [shownId]: { ...previous[shownId], ...patch } }));
  const setSelectedPath = (path: string) => remember({ path });
  const setTab = (value: string) => remember({ tab: value });
  /** Show the character at `next` (clamped by the caller); `focus` moves keyboard focus along the strip with it. */
  const browse = (next: number, focus = false) => {
    const entry = cast[next];
    if (!entry) return;
    setLeft(null);
    setActiveId(entry.id);
    const chip = strip.current?.querySelectorAll<HTMLButtonElement>('button')[next];
    chip?.scrollIntoView?.({ block: 'nearest', inline: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    if (focus) chip?.focus({ preventScroll: true });
  };
  const prevButton = useRef<HTMLButtonElement>(null);
  const nextButton = useRef<HTMLButtonElement>(null);
  /** The footer arrows: reaching an end disables the arrow just pressed, so its focus moves to the other one (not the page). */
  const step = (dir: -1 | 1) => {
    const next = index + dir;
    const pressed = (dir < 0 ? prevButton : nextButton).current;
    const hadFocus = !!pressed && document.activeElement === pressed;
    browse(next);
    if (hadFocus && (next <= 0 || next >= cast.length - 1)) (dir < 0 ? nextButton : prevButton).current?.focus();
  };
  /** A swipe (fn-feel): the next character with the lift tick, or a nudge where the cast ends. */
  const swipe = (dir: -1 | 1) => {
    const next = index + dir;
    if (next < 0 || next >= cast.length) {
      feel('refuse', portrait.current);
      return;
    }
    feel('lift');
    browse(next);
  };
  const choices: { label: string; asset: AssetRef }[] = character ? [
    ...(character.sheet.asset ? [{ label: 'Model sheet', asset: character.sheet.asset }] : []),
    ...character.refs.map((asset, index) => ({ label: `Reference photo ${index + 1}`, asset }))
  ].filter((choice, index, all) => all.findIndex(({ asset }) => asset.path === choice.asset.path) === index) : [];
  const selected = choices.find(({ asset }) => asset.path === selectedPath) ?? choices[0];
  const sources = frameSources(studio.urlFor, selected?.asset, { maxW: VIEW_MAX_W, sizes: '(max-width: 640px) 90vw, 560px' });
  const versions = doc && character ? versionList(doc, { kind: 'sheet', id: character.id }).length : 0;
  const rating = doc ? effectiveRating(doc, studio.caps?.ratingCeiling).rating : 'PG';
  const edit = () => {
    const id = shownId;
    onClose();
    studio.setTab('cast');
    requestAnimationFrame(() => document.getElementById(characterCardId(id))?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')?.focus());
  };
  const browsing = cast.length > 1;
  return (
    <TimelineDialog open onClose={onClose} title={character?.name || 'Character'} wide
      footer={character && (
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          {browsing && (
            <div role="group" aria-label="Browse the cast" className="flex items-center gap-2">
              <IconButton ref={prevButton} label="Previous character" variant="outline" disabled={index <= 0} onClick={() => step(-1)}>
                <ChevronLeft />
              </IconButton>
              <span role="status" aria-live="polite" className="text-[12px] tabular-nums text-[var(--ds-muted)]" data-testid="cast-position">
                <span aria-hidden>{index + 1} / {cast.length}</span>
                <span className="sr-only">
                  {left ? `${left} is no longer in the comic. ` : ''}
                  {character.name}, character {index + 1} of {cast.length}
                </span>
              </span>
              <IconButton ref={nextButton} label="Next character" variant="outline" disabled={index >= cast.length - 1} onClick={() => step(1)}>
                <ChevronRight />
              </IconButton>
            </div>
          )}
          <GhostButton size="sm" onClick={edit}><Pencil className="h-3.5 w-3.5" aria-hidden /> Edit character</GhostButton>
        </div>
      )}>
      {!character ? <p className="text-sm text-[var(--ds-muted)]">This character is no longer in the comic.</p> : (
        <>
        {left && (
          // Why another character is shown (the status above speaks it with the new position; a cast of one has no status).
          <p className="mb-3 text-[12px] text-[var(--ds-muted)]" data-testid="cast-left" {...(browsing ? {} : { role: 'status' })}>
            {left} is no longer in the comic.
          </p>
        )}
        {browsing && (
          <div
            ref={strip}
            role="group"
            aria-label="Characters"
            className="-mx-1 mb-3 flex gap-1.5 overflow-x-auto overscroll-x-contain px-1 pb-2"
            onKeyDown={(event) => {
              if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
              event.preventDefault();
              const next = event.key === 'Home' ? 0 : event.key === 'End' ? cast.length - 1 : Math.max(0, Math.min(cast.length - 1, index + (event.key === 'ArrowRight' ? 1 : -1)));
              browse(next, true);
            }}
          >
            {cast.map((entry, at) => {
              const current = entry.id === shownId;
              return (
                <button
                  key={entry.id}
                  type="button"
                  aria-current={current ? 'true' : undefined}
                  onClick={() => browse(at)}
                  className={cn(CHIP, 'max-w-[12rem] shrink-0 cursor-pointer coarse:min-h-11 coarse:px-3', FOCUS_RING, current ? CAST_CHIP_CURRENT : CAST_CHIP_IDLE)}
                >
                  <span className="min-w-0 truncate">{entry.name || 'Unnamed'}</span>
                </button>
              );
            })}
          </div>
        )}
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList label="Character view" fullWidth>
            <TabsTrigger value="portrait" className="min-w-0 flex-1 px-2 text-[12px]">Portrait & details</TabsTrigger>
            <TabsTrigger value="versions" className="min-w-0 flex-1 px-2 text-[12px]">Saved sheets ({versions})</TabsTrigger>
          </TabsList>
          <TabsContent value="portrait" className="pt-3">
            <div className="grid min-w-0 items-start gap-5 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
              <div
                ref={portrait}
                // Browsing: a sideways swipe is ours, vertical scrolling and pinch stay the browser's.
                className={cn('min-w-0 space-y-3', browsing && '[touch-action:pan-y_pinch-zoom]')}
                onPointerDown={(event) => {
                  if (!browsing || !event.isPrimary || event.button !== 0 || (event.target as Element).closest('button')) return;
                  gesture.current = { x: event.clientX, y: event.clientY, pointer: event.pointerId };
                  capturePointer(event.currentTarget, event.pointerId);
                }}
                onPointerUp={(event) => {
                  const start = gesture.current;
                  gesture.current = null;
                  if (!start || start.pointer !== event.pointerId) return;
                  const dir = castSwipeStep(event.clientX - start.x, event.clientY - start.y);
                  if (dir) swipe(dir);
                }}
                onPointerCancel={() => {
                  gesture.current = null;
                }}
              >
                {browsing && <p className="sr-only">Swipe sideways on the portrait, or use the previous and next character buttons, to browse the cast.</p>}
                {selected ? <ImageFrame {...sources} asset={selected.asset} aspect={selected.asset.w && selected.asset.h ? selected.asset.w / selected.asset.h : '3 / 2'}
                  alt={`${character.name} — ${selected.label.toLowerCase()}`} tone="paper" className="max-h-[60dvh] overflow-hidden"
                  placeholder={<div className="grid h-full place-items-center p-4 text-sm text-[var(--ds-muted)]">Portrait unavailable. Your character details are still here.</div>}
                  safety={{ rating, onChangeRating: () => { onClose(); studio.setTab('story'); } }} />
                  : <div className="grid min-h-40 place-items-center rounded-xl bg-[var(--ds-well)] p-6 text-center text-sm text-[var(--ds-muted)]">No portrait yet. Character details are saved below.</div>}
                {choices.length > 1 && <div role="group" aria-label="Portrait source" className="flex flex-wrap gap-2">
                  {choices.map(({ label, asset }) => <GhostButton key={asset.path} size="xs" aria-pressed={selected?.asset.path === asset.path}
                    onClick={() => setSelectedPath(asset.path)} className={selected?.asset.path === asset.path ? 'border-[var(--ds-accent)] bg-[var(--ds-accent-soft)]' : undefined}>{label}</GhostButton>)}
                </div>}
                {selected?.label === 'Model sheet' && character.sheet.status === 'stale' && <p className="text-[12px] text-[var(--ds-muted)]">This sheet predates the latest character details.</p>}
              </div>
              <div className="min-w-0 space-y-4 [overflow-wrap:anywhere]">
                <p className="text-[12px] font-medium text-[var(--ds-muted)]">{castRoleLabel(character)} · {KIND_NAME[kindOf(character)]}{character.count && character.count > 1 ? ` · Group of ${character.count}` : ''}</p>
                {character.role && <p data-user-content className="text-[14px] font-medium text-[var(--ds-ink)]">{character.role}</p>}
                {character.look.summary && <p data-user-content className="text-[14px] leading-relaxed text-[var(--ds-ink)]">{character.look.summary}</p>}
                <dl className="grid gap-3 text-[13px]">
                  {Object.entries(LOOK_LABELS).flatMap(([key, label]) => {
                    const value = character.look[key as keyof CharacterLook];
                    return value ? [<div key={key}><dt className="font-medium text-[var(--ds-muted)]">{label}</dt><dd data-user-content className="mt-0.5 whitespace-pre-wrap text-[var(--ds-ink)]">{value}</dd></div>] : [];
                  })}
                  {character.personality && <div><dt className="font-medium text-[var(--ds-muted)]">Personality</dt><dd data-user-content className="mt-0.5 whitespace-pre-wrap text-[var(--ds-ink)]">{character.personality}</dd></div>}
                  {character.voice && <div><dt className="font-medium text-[var(--ds-muted)]">Voice</dt><dd data-user-content className="mt-0.5 whitespace-pre-wrap text-[var(--ds-ink)]">{character.voice}</dd></div>}
                </dl>
              </div>
            </div>
          </TabsContent>
          <TabsContent value="versions" className="pt-3"><VersionStack key={character.id} studio={studio} target={{ kind: 'sheet', id: character.id }} /></TabsContent>
        </Tabs>
        </>
      )}
    </TimelineDialog>
  );
}
