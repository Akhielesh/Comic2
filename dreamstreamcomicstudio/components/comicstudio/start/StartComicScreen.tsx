// New comic, wired (docs/features/simple-creation.md § Make my comic): StartComic with this account's draft, caps and
// saved defaults, and the one place a start is sent from. One start at a time (Enter and a click in the same tick make one
// comic), the draft is dropped only once the comic exists, and a start that fails is kept whole for Try again. The caps
// are read once per page session while New comic shows (studioApi fetchCaps); nothing polls.

import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { isFriendlyMessage } from '../../../services/apiErrors';
import { youngCreatorOf, type StudioCaps } from '../../../shared/comic/capabilities';
import { usualOf, type StartUsual } from '../../../shared/comic/startLines';
import { Button } from '../../ds/Button';
import type { ComicIdeaDraft } from '../comicIdeaDraft';
import { SavedDefaultsLine, fetchComicDefaults } from '../creatorDefaults';
import { PROJECT_NAME_MAX } from '../home/homeModel';
import type { PreparedImage } from '../refs/downscale';
import { fetchCaps, peekCaps } from '../studioApi';
import type { DrawingTrayDeps } from './DrawingTray';
import { StartComic, type StartMake } from './StartComic';

/** App's one creator: a studio comic (with its first message, sent once it opens), or the classic editor. */
export type CreateComic = (
  name: string,
  mode: 'studio' | 'classic',
  idea?: string,
  directorCreationId?: string,
  start?: 'handmade' | 'simple',
  drawings?: readonly PreparedImage[],
  fixed?: number
) => void | Promise<void>;

/** What to say when a comic could not be made: the studio's own calm words (its errors have a `kind`), else ours. */
export const friendlyCreateError = (err: unknown): string => {
  const { kind, message } = (err && typeof err === 'object' ? err : {}) as { kind?: unknown; message?: unknown };
  return typeof kind === 'string' && isFriendlyMessage(message) ? message.trim() : "Couldn't create your comic. Check your connection and try again.";
};

/** This account's caps once read (null: none; undefined: not yet), known in the first frame when this page read them. */
function useStartCaps(accountId: string | undefined): StudioCaps | null | undefined {
  const [read, setRead] = useState<{ id: string; caps: StudioCaps | null } | null>(null);
  useEffect(() => {
    if (!accountId) return;
    let live = true;
    void fetchCaps(accountId).then((caps) => live && setRead({ id: accountId, caps }));
    return () => {
      live = false;
    };
  }, [accountId]);
  return !accountId ? null : read?.id === accountId ? read.caps : peekCaps(accountId);
}

/** The kind and look this person saved for their next comics. Never offered to a young creator. */
function useStartUsual(accountId: string | undefined, on: boolean): StartUsual | undefined {
  const [usual, setUsual] = useState<{ id: string; usual: StartUsual } | null>(null);
  useEffect(() => {
    if (!accountId || !on) return;
    let live = true;
    void fetchComicDefaults(accountId).then((rows) => live && setUsual({ id: accountId, usual: usualOf(rows) }));
    return () => {
      live = false;
    };
  }, [accountId, on]);
  return on && usual && usual.id === accountId ? usual.usual : undefined;
}

export interface StartComicScreenProps {
  accountId?: string;
  draft: ComicIdeaDraft;
  onCreate: CreateComic;
  /** The comic exists (its studio or editor is opening). */
  onCreated(): void;
  /** A start is on its way: the page around holds still. */
  onBusy(busy: boolean): void;
  onImages?(): void;
  /** The way back to My comics where no frame carries it. */
  onBack?(): void;
  trayDeps?: DrawingTrayDeps;
}

export const StartComicScreen: React.FC<StartComicScreenProps> = ({ accountId, draft, onCreate, onCreated, onBusy, onImages, onBack, trayDeps }) => {
  const caps = useStartCaps(accountId);
  const young = youngCreatorOf(caps);
  const usual = useStartUsual(accountId, caps !== undefined && !young);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ text: string; onRetry?(): void } | null>(null);
  const inFlight = useRef(false);
  const live = useRef(true);
  // Try again may come after the title was changed: a start reads it when it goes.
  const name = useRef(draft.name);
  name.current = draft.name;
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  /** `made`: from Make my comic, whose Try again makes it from the box as it now stands. */
  const begin = async (create: () => void | Promise<void>, made = false) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setError(null);
    setPending(true);
    onBusy(true);
    try {
      await create();
      if (made) draft.clear();
      onCreated();
    } catch (err) {
      if (live.current) setError({ text: friendlyCreateError(err), ...(made ? {} : { onRetry: () => void begin(create) }) });
    } finally {
      inFlight.current = false;
      onBusy(false);
      if (live.current) setPending(false);
    }
  };

  const title = () => name.current.trim().slice(0, PROJECT_NAME_MAX);
  const make = ({ text, drawings, fixed }: StartMake) =>
    void begin(
      () => (fixed ? onCreate(title(), 'studio', text, undefined, 'simple', drawings, fixed) : onCreate(title(), 'studio', text, undefined, 'simple', drawings)),
      true
    );

  return (
    <>
      {onBack && (
        <div className="mx-auto flex w-full max-w-[920px] px-4 pt-4 medium:px-8">
          <Button type="button" variant="ghost" size="sm" className="-ms-2" disabled={pending} onClick={onBack}>
            <ArrowLeft aria-hidden className="rtl:rotate-180" />
            My comics
          </Button>
        </div>
      )}
      <StartComic
        idea={draft.idea}
        onIdea={draft.setIdea}
        name={draft.name}
        onName={draft.setName}
        onMake={make}
        pending={pending}
        error={error}
        young={young}
        maxPages={caps?.maxPages}
        usual={usual}
        trayDeps={trayDeps}
        note={<SavedDefaultsLine accountId={accountId} young={young || caps === undefined} className="m-0" />}
        ways={{
          // These leave an unfinished idea where it is, for next time.
          onBlank: () => void begin(() => onCreate(title(), 'studio')),
          onHandmade: () => void begin(() => onCreate(title(), 'studio', undefined, undefined, 'handmade')),
          onClassic: () => void begin(() => onCreate(title(), 'classic')),
          onImages
        }}
      />
    </>
  );
};

export default StartComicScreen;
