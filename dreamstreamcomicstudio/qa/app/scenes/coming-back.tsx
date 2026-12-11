// QA scene `coming-back` (RES-1, owner decision 25; docs/features/reliability.md; the scene contract is in
// qa/app/index.tsx): putting the phone down mid-turn and picking it up again. The real studio controller (useStudio)
// runs over a fake transport:
//
//   1. The comic opens with page 1 drawing, so the studio attaches to it. "Send the sample message" sends one message
//      and the Director's reply starts streaming.
//   2. "Put the phone down" does what a locking phone does: the page turns hidden, freezes and is kept for later
//      (pagehide, persisted), and the OS cuts both open connections. Meanwhile the server finishes the reply and the
//      page, and falls asleep: its next two reads answer 503 while it wakes.
//   3. "Pick it up again" sends what a waking phone sends, all at once: resume, pageshow (persisted), visible, focus,
//      online. The studio catches up once and quietly: no error, the reply and the page in place, one line that says
//      what changed while you were away.
//
// The record under the buttons lists every read, stream and link renewal the studio made, and every error it showed;
// tests/e2e/studio.return.spec.ts drives the same steps (window.__qaComingBack) and reads it. `?step=start` sends at
// once. Without a step nothing changes until a press (the layout smoke measures a still page). Nothing reaches the
// network and nothing spends: the "server" lives in this page, and so do its timers.

import React, { useEffect, useRef, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE } from '../../../components/chat/studioDesign';
import { Button } from '../../../components/ds';
import { applyOps, type DocOp } from '../../../shared/comic/ops';
import type { ComicDoc } from '../../../shared/comic/doc';
import type { StreamAttachRequest, StreamRequest, StudioEvent, StudioLive } from '../../../shared/comic/events';
import { ConversationPane } from '../../../components/comicstudio/conversation/ConversationPane';
import { useStudio, type StudioTransport } from '../../../components/comicstudio/useStudio';
import { StudioApiError, type StudioProjectResponse } from '../../../components/comicstudio/studioApi';
import { QA_NOW, makeQaDoc, qaImagePaths } from '../../../components/comicstudio/testing/qaFixtures';
import { qaImageUrl } from '../../../components/comicstudio/testing/qaController';
import type { QaAppScene } from '../index';

const PROJECT_ID = 'proj_qa_coming_back';
const SAMPLE_MESSAGE = 'Make page 1 rainier.';
const REPLY_ID = 'cb_reply';
const REPLY_START = 'On it — ';
const REPLY_FULL = 'On it — page 1 is redrawn with heavier rain, and the puddles catch the street lights.';
const STEP_MS = 120;
const LOST = 'Connection lost — the studio stopped responding. Resyncing your comic…';
const WAKING = 'The studio server is starting up or briefly unavailable. Try again in a moment.';

/** One thing the studio asked the "server" for. */
export interface ComingBackEntry {
  kind: 'read' | 'message' | 'attach' | 'action' | 'sign';
  /** The page was hidden when it was asked. */
  hidden: boolean;
  /** A read asked `since` a revision (the catch-up). */
  since?: number;
  /** What the "server" answered: ok, unchanged, or 503 while waking. */
  answer?: 'ok' | 'unchanged' | '503';
}

export interface ComingBackRecord {
  entries: ComingBackEntry[];
  errorsSeen: string[];
  awayLine: string | null;
  reply: string | null;
  page1: string | null;
}

declare global {
  interface Window {
    __qaComingBack?: { away: () => void; record: () => ComingBackRecord };
  }
}

const pageHidden = (): boolean => typeof document !== 'undefined' && document.visibilityState === 'hidden';

/** A pretend backend for one page: the doc it holds, its open streams and how sleepy it is. */
class ComingBackServer {
  doc: ComicDoc;
  entries: ComingBackEntry[] = [];
  private asleep = 0;
  private turn = false;
  private open: { emit: (e: StudioEvent) => void; resolve: () => void; reject: (err: unknown) => void }[] = [];
  private timers = new Set<ReturnType<typeof setTimeout>>();

  constructor() {
    const base = makeQaDoc('lake-1p');
    this.doc = {
      ...base,
      id: PROJECT_ID,
      conversation: [],
      // Page 1 is drawing: a job runs, so the studio attaches to it as it opens.
      pages: base.pages.map((p, i) => (i === 0 ? { ...p, render: { ...p.render, status: 'rendering' as const, updatedAt: QA_NOW } } : p))
    };
  }

  private get live(): StudioLive {
    return { turn: this.turn, jobs: this.doc.pages.some((p) => p.render.status === 'rendering') ? 1 : 0 };
  }

  dispose(): void {
    this.timers.forEach((t) => clearTimeout(t));
    this.timers.clear();
  }

  private later(ms: number, fn: () => void): void {
    const t = setTimeout(() => {
      this.timers.delete(t);
      fn();
    }, ms);
    this.timers.add(t);
  }

  private commit(ops: DocOp[], emit = true): void {
    const rev = this.doc.rev + 1;
    this.doc = { ...applyOps(this.doc, ops, QA_NOW + rev), rev };
    if (emit) for (const s of this.open) s.emit({ type: 'ops', rev, ops });
  }

  /** The phone locked: the OS cuts every open connection; the server finishes the work, then falls asleep. */
  away(): void {
    const cut = this.open;
    this.open = [];
    this.dispose();
    for (const s of cut) s.reject(new StudioApiError('connection_lost', LOST, { retryable: true }));
    if (this.turn) {
      this.commit([{ op: 'message', msg: { id: REPLY_ID, role: 'assistant', text: REPLY_FULL, at: QA_NOW + 40 } }], false);
      this.turn = false;
    }
    const first = this.doc.pages[0];
    if (first && first.render.status === 'rendering') {
      this.commit([{ op: 'render', target: { kind: 'page', id: first.id }, patch: { status: 'ready', updatedAt: QA_NOW + 50 } }], false);
    }
    this.asleep = 2;
  }

  private sign(paths: string[]): Record<string, string> {
    const out: Record<string, string> = {};
    for (const p of paths) {
      const url = qaImageUrl(p, 'svg');
      if (url) out[p] = url;
    }
    return out;
  }

  readonly transport: StudioTransport = {
    loadStudioProject: async (_id: string, opts: { signal?: AbortSignal; since?: { rev: number; doc: ComicDoc } } = {}): Promise<StudioProjectResponse> => {
      const entry: ComingBackEntry = { kind: 'read', hidden: pageHidden(), ...(opts.since ? { since: opts.since.rev } : {}) };
      this.entries.push(entry);
      if (this.asleep > 0) {
        this.asleep -= 1;
        entry.answer = '503';
        throw new StudioApiError('server', WAKING, { status: 503, retryable: true });
      }
      if (opts.since && opts.since.rev === this.doc.rev) {
        entry.answer = 'unchanged';
        return { doc: opts.since.doc, urls: {}, unchanged: true, live: this.live };
      }
      entry.answer = 'ok';
      return { doc: this.doc, urls: this.sign(qaImagePaths(this.doc)), live: this.live };
    },
    signStudioUrls: async (_id: string, paths: string[]) => {
      this.entries.push({ kind: 'sign', hidden: pageHidden() });
      return this.sign(paths);
    },
    cancelStudio: async () => {
      const open = this.open;
      this.open = [];
      this.turn = false;
      for (const s of open) {
        s.emit({ type: 'done', rev: this.doc.rev, spentUsd: 0 });
        s.resolve();
      }
    },
    streamStudio: (_id: string, req: StreamRequest | StreamAttachRequest, onEvent: (e: StudioEvent) => void, signal?: AbortSignal) =>
      new Promise<void>((resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new StudioApiError('aborted', 'Cancelled.')), { once: true });
        const kind: ComingBackEntry['kind'] = req.kind === 'attach' ? 'attach' : req.kind === 'message' ? 'message' : 'action';
        this.entries.push({ kind, hidden: pageHidden() });
        if (req.kind === 'action') {
          // Edits save at once; any other action has nothing to do in this scene.
          onEvent({ type: 'hello', rev: this.doc.rev, turnId: 'cb_action' });
          if (req.action.type === 'patch' && Array.isArray(req.action.ops)) {
            this.commit(req.action.ops, false);
            onEvent({ type: 'ops', rev: this.doc.rev, ops: req.action.ops, origin: 'user' });
          }
          onEvent({ type: 'done', rev: this.doc.rev, spentUsd: 0 });
          resolve();
          return;
        }
        const stream = { emit: onEvent, resolve, reject };
        if (req.kind === 'attach') {
          onEvent({ type: 'hello', rev: this.doc.rev, turnId: 'cb_attach' });
          if (!this.live.turn && !this.live.jobs) {
            onEvent({ type: 'done', rev: this.doc.rev, spentUsd: 0 });
            resolve();
            return;
          }
          this.open.push(stream);
          return;
        }
        this.open.push(stream);
        this.turn = true;
        this.later(STEP_MS, () => onEvent({ type: 'hello', rev: this.doc.rev, turnId: 'cb_turn' }));
        this.later(STEP_MS * 2, () => this.commit([{ op: 'message', msg: { id: 'cb_user', role: 'user', text: req.text, at: QA_NOW + 10 } }]));
        this.later(STEP_MS * 3, () => onEvent({ type: 'delta', msgId: REPLY_ID, text: REPLY_START }));
      })
  };
}

/** What a locking phone sends: hidden, frozen, kept for later. */
const putDown = () => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
  document.dispatchEvent(new Event('visibilitychange'));
  document.dispatchEvent(new Event('freeze'));
  const hide = new Event('pagehide') as Event & { persisted?: boolean };
  Object.defineProperty(hide, 'persisted', { value: true });
  window.dispatchEvent(hide);
};

/** What a waking phone sends, all at once. */
const pickUp = () => {
  document.dispatchEvent(new Event('resume'));
  const show = new Event('pageshow') as Event & { persisted?: boolean };
  Object.defineProperty(show, 'persisted', { value: true });
  window.dispatchEvent(show);
  // The page's own visibility again (the instance overrides go; the browser's getters answer).
  delete (document as unknown as Record<string, unknown>).visibilityState;
  delete (document as unknown as Record<string, unknown>).hidden;
  document.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new Event('focus'));
  window.dispatchEvent(new Event('online'));
};

const wantedStart = (): boolean => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('step') === 'start';

function ComingBackScene() {
  const [server] = useState(() => new ComingBackServer());
  const studio = useStudio(PROJECT_ID, { transport: server.transport });
  const [sent, setSent] = useState(false);
  const [phase, setPhase] = useState<'here' | 'away' | 'back'>('here');
  const [, setTick] = useState(0);
  const errorsRef = useRef(new Set<string>());
  const studioRef = useRef(studio);
  studioRef.current = studio;
  const loaded = !!studio.doc;

  // Every error the person would see, as the studio shows it.
  const error = studio.error;
  const failed = studio.pendingMessage?.status === 'failed' ? studio.pendingMessage.error : null;
  useEffect(() => {
    if (error) errorsRef.current.add(error);
    if (failed) errorsRef.current.add(`bubble: ${failed}`);
  }, [error, failed]);

  useEffect(() => () => server.dispose(), [server]);

  const send = () => {
    if (sent || !loaded) return;
    setSent(true);
    void studioRef.current.send(SAMPLE_MESSAGE);
  };
  const sendRef = useRef(send);
  sendRef.current = send;
  useEffect(() => {
    if (loaded && wantedStart()) sendRef.current();
  }, [loaded]);

  const away = () => {
    putDown();
    server.away();
    setPhase('away');
  };
  const back = () => {
    pickUp();
    setPhase('back');
    // The record re-reads as the catch-up lands.
    for (const ms of [500, 1500, 4000, 8000]) setTimeout(() => setTick((n) => n + 1), ms);
  };

  useEffect(() => {
    window.__qaComingBack = {
      away,
      record: () => {
        const s = studioRef.current;
        return {
          entries: server.entries.map((e) => ({ ...e })),
          errorsSeen: [...errorsRef.current],
          awayLine: s.resumeLine?.away?.text ?? null,
          reply: s.doc?.conversation.find((m) => m.id === REPLY_ID)?.text ?? null,
          page1: s.doc?.pages[0]?.render.status ?? null
        };
      }
    };
    return () => {
      delete window.__qaComingBack;
    };
  });

  const reads = server.entries.filter((e) => e.kind === 'read');
  const summary = `${reads.length} ${reads.length === 1 ? 'read' : 'reads'} (${reads.filter((e) => e.hidden).length} while away), ${server.entries.filter((e) => e.kind === 'attach').length} attach, ${errorsRef.current.size} ${errorsRef.current.size === 1 ? 'error' : 'errors'} shown`;

  return (
    <main aria-labelledby="coming-back-title" className={cn('flex h-[100dvh] min-h-0 min-w-0 flex-col', CANVAS_BG, INK)}>
      <header className="mx-auto flex w-full min-w-0 max-w-3xl shrink-0 flex-col gap-3 px-4 pb-3 pt-4 sm:px-6">
        <div className="flex min-w-0 flex-col gap-1">
          <p className={cn('m-0', OVERLINE)}>Director chat</p>
          <h1 id="coming-back-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
            Put the phone down mid-turn, then pick it up
          </h1>
          <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>
            Send the message, put the phone down while the reply streams, then pick it up: one quiet catch-up, no error, and a line that says what changed.
          </p>
        </div>
        {/* The controls appear with the comic, already in their state: a button that only turned on once the comic
            opened would fade in after the page loaded, which reduced motion forbids (the layout smoke checks it). */}
        {loaded ? (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" disabled={sent} onClick={send}>
              Send the sample message
            </Button>
            <Button variant="outline" size="sm" disabled={!sent || phase !== 'here'} onClick={away}>
              Put the phone down
            </Button>
            <Button variant="outline" size="sm" disabled={phase !== 'away'} onClick={back}>
              Pick it up again
            </Button>
          </div>
        ) : null}
        <p aria-live="polite" data-qa-coming-back="" className={cn('m-0 min-w-0 text-[length:var(--ds-text-xs)] [overflow-wrap:anywhere]', MUTED)}>
          {`What the studio asked for: ${summary}`}
        </p>
      </header>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {loaded ? (
          <ConversationPane studio={studio} />
        ) : (
          <p role="status" className={cn('m-0 px-4 py-6 text-center text-[length:var(--ds-text-sm)]', MUTED)}>
            Opening the comic…
          </p>
        )}
      </div>
    </main>
  );
}

const scene: QaAppScene = { id: 'coming-back', title: 'Coming back: put the phone down mid-turn and pick it up', Scene: ComingBackScene };
export default scene;
