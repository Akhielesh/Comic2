// Gallery demo (Settings → Gallery → Comic Studio) for New comic (docs/features/simple-creation.md § Make my comic): the one
// screen a comic starts from, on a tablet with chips filled in from the words, and on a phone with a failed start.
// Synthetic only: a tap says what it would do, reaches no server and spends nothing. (Touch sizes on purpose: with a mouse
// the box takes the focus when it opens, which a gallery must not.)

import React, { useState } from 'react';
import type { FormFactor } from '../mobile/formFactor';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { StartComic } from './StartComic';

const TABLET = formFactorFor({ w: 1024, h: 1366, coarse: true });
const PHONE = formFactorFor({ w: 390, h: 844, coarse: true });

const Demo: React.FC<{ ff: FormFactor; first: string; failed?: boolean }> = ({ ff, first, failed }) => {
  const [idea, setIdea] = useState(first);
  const [name, setName] = useState('');
  const [error, setError] = useState(!!failed);
  const [did, setDid] = useState('');
  return (
    <FormFactorProvider value={ff}>
      <StartComic
        idea={idea}
        onIdea={setIdea}
        name={name}
        onName={setName}
        pending={false}
        error={error ? { message: 'Couldn’t create your comic. Check your connection and try again.', onRetry: () => (setError(false), setDid('Would try the same start again.')) } : null}
        onMake={({ text }) => setDid(`Would make a comic and send: “${text}”`)}
        ways={{
          onBlank: () => setDid('Would open blank pages.'),
          onHandmade: () => setDid('Would open the Book bench.'),
          onClassic: () => setDid('Would open the classic editor.'),
          onImages: () => setDid('Would open Images.')
        }}
      />
      <p role="status" className="m-0 min-h-[1.25rem] whitespace-pre-line px-4 pb-3 text-[length:var(--ds-text-sm)] text-[var(--ds-ink)] [overflow-wrap:anywhere]">
        {did}
      </p>
    </FormFactorProvider>
  );
};

const FRAME = 'overflow-hidden rounded-[var(--ds-radius-panel)] border border-[var(--ds-hairline)] bg-[var(--ds-canvas)]';
const Caption: React.FC<{ children: React.ReactNode }> = ({ children }) => <figcaption className="text-[length:var(--ds-text-sm)] font-medium text-[var(--ds-muted)]">{children}</figcaption>;

export function StartGallery() {
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_390px]" data-slot="start-gallery">
      <figure className="m-0 min-w-0 space-y-1.5">
        <Caption>New comic · the chips fill in from the words</Caption>
        <div className={FRAME}>
          <Demo ff={TABLET} first="A funny 12-page manga about a dragon who is scared of the dark." />
        </div>
      </figure>
      <figure className="m-0 min-w-0 max-w-[390px] space-y-1.5">
        <Caption>On a phone · a start that did not go through keeps every word</Caption>
        <div className={FRAME}>
          <Demo ff={PHONE} first="My cat Pip finds a door in the garden wall that only opens when it rains." failed />
        </div>
      </figure>
    </div>
  );
}

export default StartGallery;
