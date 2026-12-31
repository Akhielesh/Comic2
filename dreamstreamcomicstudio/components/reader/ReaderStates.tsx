// What stands in the page's place while a file is on its way, and when it cannot be shown.
import React, { useEffect, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import { downloadBlob } from '../../services/download';
import { readerCaps } from '../../services/reader/device';
import type { OpenFile, OpenRequest, ReaderError } from '../../services/reader/types';
import { FADE_IN, FIELD, HEADING, MUTED, RADIUS_PANEL, WIDGET_LABEL, WRAP_TEXT } from '../chat/studioDesign';
import { Button, buttonClasses } from '../ds/Button';
import { Progress } from '../ds/Progress';
import { Icon, type IconName } from '../icons';
import { pageOf, troubleWords, type TroubleStep } from './words';

/** Nothing is said in the first moment: most files are there before it is over. */
export const OpeningPage: React.FC<{ done: number | null; what?: string }> = ({ done, what = 'Opening' }) => {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 250);
    return () => clearTimeout(timer);
  }, []);
  if (!slow) return <div className="min-h-0 flex-1" />;
  const percent = done === null ? null : Math.round(done * 100);
  return (
    <div className={cn('grid min-h-0 flex-1 place-items-center px-6', FADE_IN)}>
      <div className="w-full max-w-60 space-y-3 text-center">
        <p role="status" className={cn('m-0 text-[length:var(--ds-text-base)] leading-5', MUTED)}>{percent === null || percent >= 100 ? what : `${what}, ${percent}%`}</p>
        <Progress value={percent ?? undefined} label={what} size="sm" />
      </div>
    </div>
  );
};

const ICON: Partial<Record<ReaderError['trouble'], IconName>> = { password: 'lock', 'wrong-password': 'lock', offline: 'offline' };

export interface TroublePageProps {
  error: ReaderError;
  request: OpenRequest;
  file?: OpenFile;
  onAgain: (password?: string) => void;
  onClose: () => void;
}

export const TroublePage: React.FC<TroublePageProps> = ({ error, request, file, onAgain, onClose }) => {
  const blob = file?.blob ?? request.blob;
  const name = file?.name ?? request.name;
  const size = file?.size ?? blob?.size;
  const page = pageOf(request);
  const words = troubleWords(error.trouble, { name, size, most: readerCaps().fileBytes, download: Boolean(blob), page: Boolean(page), mail: request.source.from === 'email' }, error.say);
  const [password, setPassword] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const asks = words.steps.includes('password');
  useEffect(() => {
    if (asks) field.current?.focus({ preventScroll: true });
  }, [asks, error]);

  const STEP: Record<Exclude<TroubleStep, 'password'>, React.ReactNode> = {
    again: <Button onClick={() => onAgain()}>Try again</Button>,
    download: blob ? <Button variant="outline" onClick={() => downloadBlob(blob, name)}><Icon name="download" className="size-4" />Download</Button> : null,
    page: page ? <a href={page} target="_blank" rel="noopener noreferrer" className={buttonClasses({ variant: 'outline' })}><Icon name="open-out" className="size-4" />Open the web page</a> : null,
    close: <Button variant="outline" onClick={onClose}>Close</Button>
  };
  // Whatever happened, there is always one way on.
  const steps = words.steps.filter((s): s is Exclude<TroubleStep, 'password'> => s !== 'password').filter((s) => STEP[s]);
  if (!asks && !steps.length) steps.push('close');

  return (
    <div className={cn('grid min-h-0 flex-1 place-items-center overflow-y-auto px-6 py-10', FADE_IN)}>
      <div role={asks ? undefined : 'alert'} data-reader-trouble={error.trouble} className="w-full max-w-sm">
        <Icon name={ICON[error.trouble] ?? 'file'} className={cn('size-6', MUTED)} />
        <h2 className={cn('m-0 mt-4 text-[length:var(--ds-text-xl)] leading-7', HEADING, WRAP_TEXT)}>{words.title}</h2>
        <p className={cn('m-0 mt-1.5 text-pretty text-[length:var(--ds-text-md)] leading-6', MUTED, WRAP_TEXT)}>{words.say}</p>
        {asks ? (
          <form
            className={cn('mt-5', RADIUS_PANEL)}
            onSubmit={(e) => {
              e.preventDefault();
              if (password) onAgain(password);
            }}
          >
            <label htmlFor="reader-password" className={WIDGET_LABEL}>Password</label>
            <div className="mt-1 flex gap-2">
              <input ref={field} id="reader-password" type="password" autoComplete="off" value={password} aria-invalid={error.trouble === 'wrong-password' && !password} onChange={(e) => setPassword(e.target.value)} className={cn(FIELD, 'h-9 min-w-0 flex-1 px-3 text-base coarse:h-11 sm:text-[length:var(--ds-text-base)]')} />
              <Button type="submit" disabled={!password}>Open</Button>
            </div>
          </form>
        ) : null}
        {steps.length ? <div className="mt-5 flex flex-wrap gap-2">{steps.map((s) => <React.Fragment key={s}>{STEP[s]}</React.Fragment>)}</div> : null}
      </div>
    </div>
  );
};
