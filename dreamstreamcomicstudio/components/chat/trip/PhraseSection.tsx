// What to say at the table: the diet in the local language, large enough to hold out to a waiter, and as large as the
// phone when it is turned towards them. A machine translated it, and the card says so.
import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Maximize2, X } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { announce, Button, Dialog, DialogContent, DialogTitle } from '../../ds';
import { CANVAS_BG, FONT_DISPLAY, WRAP_TEXT } from '../studioDesign';
import type { TripSectionProps } from './contract';
import { gapsOnCard } from './listModel';
import { BODY, GapLines, QUIET, Section } from './listParts';

const NO_COPY = 'This browser did not allow copying. Select the words and copy them, or show them full screen.';

/** The longest word decides how large the words can be: a phone held at arm's length, and nothing cut. */
const shownSize = (text: string): string => (text.length > 150 ? 'text-[clamp(1.5rem,6.5vmin,3rem)]' : text.length > 80 ? 'text-[clamp(1.75rem,8vmin,4rem)]' : 'text-[clamp(2rem,10vmin,5rem)]');

export const PhraseSection: React.FC<TripSectionProps> = ({ board, view, mode }) => {
  const phrase = board.phrase;
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [refused, setRefused] = useState(false);
  const timer = useRef(0);
  const opener = useRef<HTMLButtonElement>(null);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  if (!phrase?.text.trim()) return null;

  const copy = () => {
    const done = () => {
      setCopied(true);
      setRefused(false);
      announce('Copied');
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 2000);
    };
    const failed = () => {
      setRefused(true);
      announce(NO_COPY);
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(phrase.text).then(done, failed);
    else failed();
  };

  return (
    <Section name="phrase" title={`What to say in ${phrase.language}`}>
      <figure className="m-0">
        <blockquote
          lang={phrase.lang}
          dir="auto"
          className={cn(FONT_DISPLAY, WRAP_TEXT, 'm-0 max-w-[32ch] font-medium tracking-tight text-[var(--ds-ink)]', mode === 'page' ? 'text-[length:var(--ds-text-2xl)] leading-8' : 'text-[length:var(--ds-text-xl)] leading-7')}
        >
          {phrase.text}
        </blockquote>
        <figcaption className="mt-2">
          <p className={cn(BODY, WRAP_TEXT, 'm-0')}>{phrase.means}</p>
          <p className={cn(QUIET, WRAP_TEXT, 'm-0 mt-0.5')}>Translated by a machine. If an allergy depends on it, ask someone who speaks {phrase.language} to read it first.</p>
        </figcaption>
      </figure>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button ref={opener} size="sm" variant="outline" onClick={() => setOpen(true)}>
          <Maximize2 aria-hidden="true" />
          Show it full screen
        </Button>
        <Button size="sm" variant="ghost" onClick={copy}>
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      {refused ? <p className={cn(BODY, WRAP_TEXT, 'm-0 mt-1.5')}>{NO_COPY}</p> : null}
      <GapLines gaps={gapsOnCard(board)} brief={board.brief} when={view.when} />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          hideClose
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            opener.current?.focus();
          }}
          aria-describedby={undefined}
          scrimClassName="p-0"
          className={cn('flex h-[var(--app-h,100dvh)] max-h-none max-w-none flex-col gap-0 overflow-y-auto rounded-none border-0 p-6 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]', CANVAS_BG)}
        >
          <DialogTitle className="sr-only">{`Your diet in ${phrase.language}`}</DialogTitle>
          <p lang={phrase.lang} dir="auto" className={cn(FONT_DISPLAY, WRAP_TEXT, shownSize(phrase.text), 'm-auto max-w-[22ch] text-center font-semibold leading-[1.2] tracking-tight text-[var(--ds-ink)]')}>{phrase.text}</p>
          <div className="mt-6 flex flex-col items-center gap-3">
            <p className={cn(BODY, WRAP_TEXT, 'm-0 max-w-[60ch] text-center text-[var(--ds-muted)]')}>{phrase.means}</p>
            <Button variant="outline" size="lg" onClick={() => setOpen(false)}>
              <X aria-hidden="true" />
              Close
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Section>
  );
};
