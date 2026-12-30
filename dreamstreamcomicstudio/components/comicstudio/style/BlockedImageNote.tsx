// "Can't use that one" (STY-4; style-from-drawings.md § Reuse and refusals): when a rule blocks a picture as a source,
// one plain sentence says why (shared/comic/style/sourceWords.ts: the medium, never the maker) and the closest allowed
// looks follow as pictures, each one tap to apply (use_preset: free, no model call; a published Studio Original's look,
// STY-5, is adopted for free with its Undo toast, and a held book's note offers the closest published one). A photo offers "Use it for a
// character", a tiny picture "Snap it closer" (the Style tab, where a new photo goes), writing "Make a comic from a
// handmade book" (New comic, where a handmade book is one of the ways in). Shown in the chat (the source_note card the
// server posts) and inside the "Use a look from…" sheet. Never a spend: nothing here has a price beside it.

import React, { useId, useState } from 'react';
import type { CardProps } from '../extensions';
import type { SourceNoteCard } from '../../../shared/comic/doc';
import { parseItemId, SOURCE_OFFER_WORDS, sourceWords } from '../../../shared/comic/style/sourceRules';
import { getStylePreset } from '../../../shared/comic/stylePresets';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { FOCUS_RING, HAIRLINE, INK, MUTED, OVERLINE, RADIUS_CONTROL, WRAP_TEXT } from '../../chat/studioDesign';
import { CardShell } from '../conversation/ui';
import { LookArt } from '../library/LookArt';
import { KitArt } from '../library/KitArt';
import { actOutcomeOf } from '../actOutcome';
import { requestNewComic } from '../newComic';
import type { StudioController } from '../types';
import { SOURCE_COPY, kitAdoptItem, targetsOf } from './sourceModel';
import { titleOfProject, useAdopt, useSourceProjects, type AdoptWhere } from './useAdopt';

export const NOTE_COPY = {
  looksLabel: 'Looks with a similar feel',
  use: (name: string) => `Use the ${name} look`,
  useOriginal: (title: string) => `Use the look of ${title}`,
  using: (name: string) => `Your book now uses ${name}.`,
  pickCharacter: 'Which character?',
  failed: "That didn't change the look. Try again."
} as const;

type NoteLook =
  | { kind: 'preset'; id: string; name: string }
  | { kind: 'original'; id: string; name: string; kit: NonNullable<ReturnType<typeof kitAdoptItem>> };

export interface BlockedImageNoteProps {
  note: SourceNoteCard;
  studio: StudioController;
  className?: string;
  /** The chat card has its own shell; inside the sheet it sits in a plain box. */
  bare?: boolean;
}

/** Where an item came from, for the toast ("from “Sky Lanterns”", "from Images", or this comic; a look names itself). */
const whereOf = (itemId: string | undefined, docId: string | undefined, title: (id: string) => string | undefined): AdoptWhere => {
  const id = parseItemId(itemId);
  if (!id || id.kind === 'original' || id.kind === 'preset') return { kind: 'this' };
  if (id.kind === 'image') return { kind: 'image' };
  if (id.projectId === docId) return { kind: 'this' };
  const t = title(id.projectId);
  return t ? { kind: 'comic', title: t } : { kind: 'this' };
};

export const BlockedImageNote: React.FC<BlockedImageNoteProps> = ({ note, studio, className, bare }) => {
  const sentence = sourceWords(note.code, note.limit);
  // A preset look applies with use_preset; a Studio Original's look (`original:<key>`, STY-5) is adopted for free with
  // its Undo toast (library_use), its picture the kit's own thumbnail.
  const looks: NoteLook[] = (note.looks ?? []).flatMap((id): NoteLook[] => {
    const kit = kitAdoptItem(id);
    if (kit) return [{ kind: 'original', id, name: kit.title, kit }];
    const p = getStylePreset(id);
    return p ? [{ kind: 'preset', id: p.id, name: p.name }] : [];
  });
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const projects = useSourceProjects();
  const adopter = useAdopt(studio);
  const headId = useId();
  const doc = studio.doc;

  const useLook = async (presetId: string, name: string) => {
    if (busy || !doc) return;
    setBusy(presetId);
    setStatus(null);
    try {
      // The person's own pick: it may replace a look their drawings lead (as a preset tile of a Picked card does).
      const led = doc.style.lead === 'samples';
      const out = actOutcomeOf(await studio.act({ type: 'use_preset', presetId, ...(led ? { switchFrom: 'samples' as const } : {}) }));
      // Calm words only: a look that waits for an OK says so in the chat (its gate card), a stop says nothing.
      if (!out || out.ok) setStatus(out?.gated ? null : NOTE_COPY.using(name));
      else if (!out.aborted) setStatus(NOTE_COPY.failed);
    } catch {
      setStatus(NOTE_COPY.failed);
    } finally {
      setBusy(null);
    }
  };

  const useKit = async (kit: NonNullable<ReturnType<typeof kitAdoptItem>>) => {
    if (busy || !doc) return;
    setBusy(kit.itemId);
    setStatus(null);
    try {
      const out = await adopter.adopt({ itemId: kit.itemId, label: kit.label }, { kind: 'style' }, { kind: 'this' });
      if (!out.ok && 'words' in out) setStatus(out.words);
    } catch {
      setStatus(NOTE_COPY.failed);
    } finally {
      setBusy(null);
    }
  };

  const characters = targetsOf(doc).characters;
  const offer = note.offer;
  const runOffer = () => {
    if (offer === 'snap') studio.setTab('style');
    else if (offer === 'handmade') requestNewComic();
    else if (offer === 'likeness') setChoosing((v) => !v);
  };

  const body = (
    <div className={cn('flex min-w-0 flex-col gap-2.5', className)} data-source-note={note.code} aria-labelledby={headId}>
      <p id={headId} className={cn('m-0 text-[13.5px] leading-snug', INK, WRAP_TEXT)}>
        {sentence}
      </p>
      {looks.length > 0 && (
        <ul className="m-0 grid list-none grid-cols-3 gap-2 p-0" aria-label={NOTE_COPY.looksLabel}>
          {looks.map((p) => (
            <li key={p.id} className="min-w-0">
              <button
                type="button"
                data-source-look={p.id}
                disabled={!!busy || !doc}
                aria-label={p.kind === 'original' ? NOTE_COPY.useOriginal(p.name) : NOTE_COPY.use(p.name)}
                onClick={() => void (p.kind === 'original' ? useKit(p.kit) : useLook(p.id, p.name))}
                className={cn('flex w-full min-w-0 flex-col overflow-hidden bg-[var(--ds-surface-soft)] text-start hover:bg-[var(--ds-hover)] disabled:opacity-60', RADIUS_CONTROL, HAIRLINE, FOCUS_RING)}
              >
                <span className="block aspect-[4/3] w-full overflow-hidden bg-[var(--ds-well)]" aria-hidden>
                  {p.kind === 'original' ? <KitArt kitKey={p.kit.key} alt="" /> : <LookArt presetId={p.id} size="tile" alt="" />}
                </span>
                <span className={cn('line-clamp-2 min-h-11 px-2 py-1.5 text-[12.5px] font-medium leading-snug', INK, WRAP_TEXT)}>{p.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {offer && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" className="min-h-11" aria-expanded={offer === 'likeness' ? choosing : undefined} onClick={runOffer}>
            {SOURCE_OFFER_WORDS[offer]}
          </Button>
        </div>
      )}
      {offer === 'likeness' && choosing && (
        <div className="flex flex-col gap-1.5">
          <p className={cn('m-0', OVERLINE)}>{NOTE_COPY.pickCharacter}</p>
          {characters.length ? (
            <div className="flex flex-wrap gap-2">
              {characters.map((c) => (
                <Button
                  key={c.id}
                  variant="ghost"
                  size="sm"
                  className="min-h-11"
                  disabled={!note.itemId || !!busy}
                  onClick={() => {
                    if (!note.itemId) return;
                    setChoosing(false);
                    void adopter.adopt(
                      { itemId: note.itemId, label: 'the photo' },
                      { kind: 'character', id: c.id },
                      whereOf(note.itemId, doc?.id, (id) => titleOfProject(projects, id))
                    );
                  }}
                >
                  {c.name}
                </Button>
              ))}
            </div>
          ) : (
            <p className={cn('m-0 text-[12.5px]', MUTED)}>{SOURCE_COPY.noCharacters}</p>
          )}
        </div>
      )}
      <p className="sr-only" role="status" aria-live="polite">
        {status ?? ''}
      </p>
      {status && (
        <p className={cn('m-0 text-[12.5px]', MUTED)} aria-hidden>
          {status}
        </p>
      )}
      {adopter.toast}
    </div>
  );

  if (bare) return body;
  return (
    <CardShell aria-label="Can't use that one" className="min-w-0 max-w-full">
      {body}
    </CardShell>
  );
};

/** The chat's source_note card (registered in ./index.ts). */
export const SourceNoteChatCard: React.FC<CardProps<SourceNoteCard>> = ({ card, studio }) => <BlockedImageNote note={card} studio={studio} />;
