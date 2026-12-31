// The reader, shown with files it can open. The files are made and the reader is loaded when one is chosen.
import React, { lazy, Suspense, useRef, useState } from 'react';
import { cn } from '../../../lib/utils';
import { ErrorBoundary } from '../../ds/ErrorBoundary';
import { Icon, iconForFile } from '../../icons';
import type { GalleryDemo } from '../ComponentGallery';
import { FOCUS_RING, HAIRLINE, MUTED, RADIUS_CONTROL, RADIUS_PANEL, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL } from '../studioDesign';
import { READER_SAMPLES, type ReaderSample } from './readerSamples';

const SampleWindow = lazy(() => import('../../reader/SampleWindow').then((m) => ({ default: m.SampleWindow })));

export const ReaderDemo: React.FC = () => {
  const [open, setOpen] = useState<ReaderSample | null>(null);
  const shelf = useRef<HTMLUListElement>(null);
  const close = (): void => {
    const { name } = open ?? {};
    setOpen(null);
    requestAnimationFrame(() => shelf.current?.querySelector<HTMLElement>(`[data-sample="${CSS.escape(name ?? '')}"]`)?.focus());
  };
  if (open) {
    return (
      <div className={cn('flex h-[min(38rem,calc(100dvh-23rem))] min-h-80 min-w-0 flex-col overflow-hidden bg-[var(--ds-canvas)] text-[var(--ds-ink)]', HAIRLINE, RADIUS_PANEL)}>
        <ErrorBoundary fallback={<p className={cn('m-0 p-4', WIDGET_BODY)}>The reader did not load. Check your connection and reload the page.</p>}>
          <Suspense fallback={<p role="status" className={cn('m-auto', WIDGET_LABEL)}>Opening {open.name}</p>}>
            <SampleWindow key={open.name} name={open.name} make={open.make} onClose={close} />
          </Suspense>
        </ErrorBoundary>
      </div>
    );
  }
  return (
    <div className="min-w-0 [container-type:inline-size]">
      <p className={cn('m-0 mb-3', WIDGET_LABEL)}>Choose a file. It opens here in the same reader that stands beside your chats.</p>
      <ul ref={shelf} aria-label="Sample files" className="m-0 grid list-none grid-cols-2 gap-2 p-0 [@container_(max-width:21rem)]:grid-cols-1">
        {READER_SAMPLES.map((sample) => (
          <li key={sample.name} className="min-w-0">
            <button
              type="button"
              data-sample={sample.name}
              onClick={() => setOpen(sample)}
              className={cn('flex h-full w-full items-start gap-2.5 bg-[var(--ds-surface)] p-3 text-start hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, HAIRLINE, TRANSITION, FOCUS_RING)}
            >
              <Icon name={iconForFile(sample.name)} size={20} className={cn('mt-0.5 shrink-0', MUTED)} />
              <span className="min-w-0">
                <span className={cn('block truncate font-medium', WIDGET_BODY)}>{sample.name}</span>{' '}
                <span className={cn('block', WIDGET_CAPTION)}>{sample.line}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
};

export const READER_DEMOS: GalleryDemo[] = [
  {
    title: 'Reader (PDF, books, Word, sheets, slides, notes, code, pictures, sound and zips, opened in place)',
    category: 'News & knowledge',
    label: 'File reader',
    line: 'Open almost any file beside the chat, search it, mark it and ask about it.',
    prompt: 'Open the PDF I attach and tell me what it covers',
    needs: ['study', 'work'],
    node: <ReaderDemo />
  }
];
