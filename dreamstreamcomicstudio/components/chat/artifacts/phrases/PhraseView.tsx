// One phrase over the whole screen, to hold up to somebody: as large as it fits, turned around for a person across the
// table, said aloud, and the next one a press or a swipe of the arrow keys away. The screen stays on while it is open.
import React, { useState } from 'react';
import type { CheatsheetPhrase } from '../../../../apiTypes';
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, IconButton } from '../../../ds';
import { Icon } from '../../../icons';
import { useAwake } from '../cook/useAwake';
import type { Say } from './useSay';
import './phrases.css';

/** Long phrases get smaller letters, by how much of a line they need. */
const sizeOf = (text: string): number => {
  const wide = [...text].reduce((n, c) => n + (c.charCodeAt(0) > 0x2e80 ? 1.8 : 1), 0);
  return wide < 12 ? 18 : wide < 24 ? 14 : wide < 48 ? 11 : 8;
};

export const PhraseView: React.FC<{ phrases: readonly CheatsheetPhrase[]; at: number | null; onAt(at: number | null): void; lang?: string; voice: Say }> = ({ phrases, at, onAt, lang, voice }) => {
  const [turned, setTurned] = useState(false);
  useAwake(at !== null);
  const p = at === null ? null : phrases[at];
  const go = (by: number) => {
    voice.stop();
    if (at !== null) onAt((at + by + phrases.length) % phrases.length);
  };
  return (
    <Dialog open={p !== null} onOpenChange={(open) => { if (!open) { voice.stop(); onAt(null); } }}>
      {p ? (
        <DialogContent hideClose scrimClassName="p-0" className="ph-view" onKeyDown={(e) => { if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); }}>
          <div className="ph-stage" data-turned={turned || undefined}>
            <DialogTitle className="ph-large" lang={lang} dir="auto" style={{ '--ph': sizeOf(p.local) } as React.CSSProperties}><span key={at} className="ph-in">{p.local}</span></DialogTitle>
          </div>
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
            <DialogDescription className="m-0 min-w-0 text-[length:var(--ds-text-lg)] leading-snug text-[var(--ds-ink)]">
              {p.meaning}
              {p.say ? <span className="block text-[length:var(--ds-text-md)] text-[var(--ds-muted)]">{p.say}</span> : null}
              {voice.notice ? <span role="status" className="block text-[length:var(--ds-text-base)] text-[var(--ds-muted)]">{voice.notice}</span> : null}
            </DialogDescription>
            <div className="flex flex-wrap items-center gap-2">
              {phrases.length > 1 ? (
                <span className="flex items-center gap-1" dir="ltr">
                  <IconButton label="Phrase before" variant="outline" onClick={() => go(-1)}><Icon name="chevron-left" size={20} /></IconButton>
                  <IconButton label="Next phrase" variant="outline" onClick={() => go(1)}><Icon name="chevron-right" size={20} /></IconButton>
                </span>
              ) : null}
              {voice.can ? <Button variant="outline" onClick={() => voice.say(p.local, at!)}><Icon name={voice.saying === at ? 'stop' : 'volume'} size={18} />{voice.saying === at ? 'Stop' : 'Say it'}</Button> : null}
              <Button variant="outline" aria-pressed={turned} onClick={() => setTurned(!turned)}><Icon name="refresh" size={18} />Turn it around</Button>
              <Button variant="outline" onClick={() => { voice.stop(); onAt(null); }}>Close</Button>
            </div>
          </div>
        </DialogContent>
      ) : null}
    </Dialog>
  );
};
