// The files of the open chat, for the marks in its answers: a mark shows the passage it stands on and opens the reader
// there. Only for a file this chat really has, at a page or a heading it really has; anything else stays plain words.
import React, { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { broughtBack, handOf, handChanges, onHand } from '../../../services/chatFiles/hand';
import { asWritten, citedUnread, placesCited, wordsBehind, type Citable, type FoundPlace } from '../../../services/chatFiles/cites';
import { filesIn } from '../../../services/chatFiles/send';
import type { ChatAttachment, ChatTurn } from '../../../services/chatStorage';
import { referencesAtHand } from '../../../services/library/reference';
import { requestOpenItem } from '../../../services/library/openItem';
import { openInReader } from '../../../services/reader/openFile';
import { plainFileName, type ChatFileSteps } from '../../../shared/files/chatFiles';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { HoverPanel, type HoverPanelState } from '../../ds/HoverPanel';
import { COARSE_HIT_AREA } from '../../ds/layout';
import { Icon, iconForFile } from '../../icons';
import { SourceQuote } from '../SourcePanel';
import { claimAround } from '../sourceText';
import { CLIP_TEXT, FOCUS_RING, INK, MUTED } from '../studioDesign';
import { FileCiteContext } from './fileCiteMarks';
import { openChatFile } from './openChatFile';
import { PictureRuleContext, pictureRuleOf } from './pictureRule';

interface CitedFile extends Citable {
  label: string;
  steps?: ChatFileSteps;
  /** Have its words at hand, when they are not yet. */
  bring(): void;
  open(place: { at: string; show?: string }): void;
}

const numberedOf = (kind: string | undefined, steps: ChatFileSteps | undefined): Citable['numbered'] =>
  steps && (kind === 'pdf' || kind === 'slides') ? { mark: kind === 'pdf' ? 'p' : 's', count: steps.count } : undefined;

const kindByPlace = (at: string | undefined): 'pdf' | 'slides' | undefined => (at?.startsWith('p:') ? 'pdf' : at?.startsWith('s:') ? 'slides' : undefined);

const fromMessages = (turns: readonly ChatTurn[], chatId: string): CitedFile[] =>
  filesIn(turns).map(({ key, name, attachment, turnId }) => {
    // A file sent before messages kept what was read of it: how many pages it has comes with its words.
    const here = attachment.file ? undefined : handOf(key);
    const read = attachment.file?.read ?? here?.read;
    const numbered = numberedOf(attachment.file?.kind ?? kindByPlace(here?.words.sections[0]?.at), read?.steps);
    return {
      name,
      label: read?.label ?? 'File',
      ...(read?.steps ? { steps: read.steps } : {}),
      ...(numbered ? { numbered } : {}),
      sections: () => handOf(key)?.words.sections ?? null,
      bring: () => void broughtBack(attachment),
      open: ({ at, show }) => void openChatFile(attachment, { chatId, ...(turnId ? { turnId } : {}), at, ...(show ? { show } : {}) })
    };
  });

const fromLibrary = (turns: readonly ChatTurn[], chatId: string): CitedFile[] =>
  referencesAtHand(turns).map(({ doc, text }) => {
    const pages = doc.pageCount ?? text.pageCount;
    const steps = pages ? { count: pages, one: 'page', many: 'pages' } : undefined;
    const mark = text.sections[0]?.at.startsWith('p:') ? 'p' : text.sections[0]?.at.startsWith('s:') ? 's' : undefined;
    return {
      name: plainFileName(doc.title),
      label: 'From your library',
      ...(steps ? { steps } : {}),
      ...(mark ? { numbered: { mark, count: pages ?? text.total } } : {}),
      sections: () => text.sections,
      bring: () => undefined,
      open: ({ at, show }) =>
        void openInReader({ name: doc.title, source: { from: 'library', itemId: doc.id }, at, chatId, ...(show ? { show } : {}) }).then((taken) => {
          if (!taken) requestOpenItem({ id: doc.id, title: doc.title, at, chatId });
        })
    };
  });

/** A passage somebody asked about in the reader: its own place can be cited, and no other. */
const fromReader = (turns: readonly ChatTurn[], chatId: string): CitedFile[] => {
  const refs = turns.flatMap((t) => (t.role === 'user' ? (t.attachments ?? []) : [])).flatMap((a: ChatAttachment) => (a.file && (a.file.part === 'quote' || a.file.part === 'page') && a.file.source && a.file.at && a.file.label ? [a.file] : []));
  return refs.map((ref) => {
    const page = /^([ps]):(\d+)/.exec(ref.at!);
    return {
      name: plainFileName(ref.name),
      label: 'File',
      ...(page ? { numbered: { mark: page[1] as 'p' | 's', count: Number(page[2]) } } : {}),
      sections: () => [{ label: ref.label!, at: ref.at!, text: ref.show ?? '' }],
      bring: () => undefined,
      open: ({ at, show }) => void openInReader({ name: ref.name, source: ref.source!, at, chatId, ...(show || ref.show ? { show: show || ref.show } : {}), ...(ref.connected ? { connected: true as const } : {}) })
    };
  });
};

// ── The mark ─────────────────────────────────────────────────────────────────

/** A small tile like a source's number, with the place in it. */
const TILE = cn(
  'relative -top-px ms-1 me-px inline-block max-w-full rounded-[var(--ds-radius-sm)] bg-[var(--ds-hairline)] px-1.5 align-middle text-xs font-medium leading-[1.125rem] tabular-nums text-[var(--ds-ink)] hover:bg-[var(--ds-ink)] hover:text-[var(--ds-canvas)] data-[state=open]:bg-[var(--ds-ink)] data-[state=open]:text-[var(--ds-canvas)]',
  FOCUS_RING,
  COARSE_HIT_AREA
);

const Panel: React.FC<{ place: FoundPlace<CitedFile>; claim: string; state: HoverPanelState; onOpen(words?: ReturnType<typeof wordsBehind>): void }> = ({ place, claim, state, onOpen }) => {
  const { file, label } = place;
  useSyncExternalStore(onHand, handChanges, handChanges);
  const words = wordsBehind({ sections: place.sections.length ? place.sections : sectionsNow(place) }, claim);
  const there = file.sections() !== null;
  return (
    <div className="flex flex-col gap-2.5 p-3.5">
      <div className="flex min-w-0 items-center gap-2">
        <Icon name={iconForFile(file.name)} className={cn('size-5 shrink-0', MUTED)} />
        <span className="min-w-0 flex-1">
          <span dir="auto" className={cn('block text-[length:var(--ds-text-sm)] font-medium leading-5', CLIP_TEXT, INK)}>{file.name}</span>
          <span dir="auto" className={cn('block text-xs leading-4 tabular-nums', CLIP_TEXT, MUTED)}>{file.steps && file.numbered ? `${label} of ${file.steps.count.toLocaleString('en-US')}` : label}</span>
        </span>
      </div>
      {words ? (
        <div dir="auto"><SourceQuote id={state.wordsId} words={words.quote} claim={claim} {...(words.show ? { exact: words.show } : {})} /></div>
      ) : (
        <p id={state.wordsId} className={cn('m-0 text-[length:var(--ds-text-sm)] leading-5', MUTED)}>
          {there ? 'There are no words to show from here. Open the file to see it.' : 'Open the file to see what it says here.'}
        </p>
      )}
      <div className="flex items-center justify-between gap-2 pt-0.5">
        <Button type="button" variant="outline" size="sm" onClick={() => { state.close(); onOpen(words); }}>Open here</Button>
        {state.openedBy === 'keyboard' ? <span className={cn('text-xs leading-4', MUTED)}>Down arrow to go in</span> : null}
      </div>
    </div>
  );
};

/** The words may have arrived after the mark was drawn. */
const sectionsNow = (place: FoundPlace<CitedFile>): FoundPlace<CitedFile>['sections'] =>
  (place.file.sections() ?? []).filter((s) => s.at === place.at || s.at.startsWith(`${place.at}:`));

/** A long name gives way; the place does not. */
const shortName = (name: string): string => {
  const letters = [...name.replace(/\.[a-z0-9]{1,8}$/i, '')];
  return letters.length > 18 ? `${letters.slice(0, 15).join('').trimEnd()}…` : letters.join('');
};

const Mark: React.FC<{ place: FoundPlace<CitedFile>; named: boolean }> = ({ place, named }) => {
  const el = useRef<HTMLElement | null>(null);
  const { file, at, said, label } = place;
  const open = (words?: ReturnType<typeof wordsBehind>): void => file.open({ at: words?.at ?? at, ...(words?.show ? { show: asWritten(words.show) } : {}) });
  return (
    <HoverPanel label={`${file.name}, ${label}`} panel={(state) => <Panel place={place} claim={claimAround(el.current)} state={state} onOpen={open} />}>
      {(trigger) => (
        <button
          {...trigger}
          ref={(node) => {
            el.current = node;
            trigger.ref(node);
          }}
          type="button"
          data-source-mark=""
          data-file-mark={at}
          onPointerEnter={file.bring}
          onFocus={(e) => {
            file.bring();
            trigger.onFocus(e);
          }}
          onClick={(e) => {
            trigger.onClick(e);
            // A first tap shows the words; the next one, or a press with a pointer or a key, opens the file.
            if (e.defaultPrevented) return;
            open(wordsBehind({ sections: place.sections.length ? place.sections : sectionsNow(place) }, claimAround(el.current)));
          }}
          className={TILE}
        >
          <span className="sr-only select-none">{`Open ${file.name}, ${label}`}</span>
          <span aria-hidden="true" className="block max-w-[32ch] truncate">{named ? `${shortName(file.name)}, ${said}` : said}</span>
        </button>
      )}
    </HoverPanel>
  );
};

// ── The chat ─────────────────────────────────────────────────────────────────

/** Changes only when a file joins the chat or leaves it, and not with every word of an answer. */
const signature = (turns: readonly ChatTurn[]): string =>
  turns.flatMap((t) => (t.role === 'user' ? (t.attachments ?? []) : [])).filter((a) => a.library || a.file || a.kind === 'document').map((a) => a.id).join(' ');

/**
 * Around a chat: its answers' marks find their files, and what is shown beside the thread (a document in the panel) follows
 * the chat's rule for pictures. In the thread each answer has the rule of its own place (ChatConversation.tsx).
 */
export const FileCitesProvider: React.FC<{ chatId?: string; turns: readonly ChatTurn[]; children: React.ReactNode }> = ({ chatId, turns, children }) => {
  const now = useRef(turns);
  now.current = turns;
  const signed = signature(turns);
  const Drawn = useMemo(() => {
    if (!signed || !chatId) return null;
    let made: { files: CitedFile[]; at: number } | null = null;
    const files = (at: number): CitedFile[] => {
      if (made?.at !== at) made = { at, files: [...fromMessages(now.current, chatId), ...fromLibrary(now.current, chatId), ...fromReader(now.current, chatId)] };
      return made.files;
    };
    const FileCite: React.FC<{ words: string; children: React.ReactNode }> = ({ words, children: written }) => {
      const at = useSyncExternalStore(onHand, handChanges, handChanges);
      const all = files(at);
      const places = useMemo(() => placesCited(words, all), [words, all]);
      // An older file of the chat: the mark is there as soon as its words are.
      useEffect(() => {
        if (!places.length) citedUnread(words, files(handChanges())).forEach((f) => f.bring());
      }, [places.length, words]);
      if (!places.length) return <>{written}</>;
      const named = new Set(all.map((f) => f.name)).size > 1;
      return <>{places.map((p, i) => <Mark key={`${p.file.name}|${p.at}|${i}`} place={p} named={named} />)}</>;
    };
    return FileCite;
  }, [signed, chatId]);
  return (
    <FileCiteContext.Provider value={Drawn}>
      <PictureRuleContext.Provider value={pictureRuleOf(turns)}>{children}</PictureRuleContext.Provider>
    </FileCiteContext.Provider>
  );
};
