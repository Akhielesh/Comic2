// The line that says a value in full: its address, all of it, and copying either. An address typed into it leads there.
import React, { useEffect, useMemo, useState } from 'react';
import { holds, prettyOf, wordsAt, type JsonTape } from '../../../packages/platform-read/src/json';
import { cn } from '../../../lib/utils';
import { FADE_IN, FOCUS_RING, INK, MUTED, RADIUS_CONTROL, WIDGET_CAPTION, WRAP_TEXT, Z } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { isImeComposing } from '../../ds/enterKey';
import { IconButton } from '../../ds/IconButton';
import { Icon } from '../../icons';
import { glanceAt } from './jsonTree';
import { sizeWords } from './TreePane';

/** What is shown of one value at once. Copying takes all of it. */
const SHOWN = 20_000;

const PathBox: React.FC<{ path: string; onGo(path: string): boolean; className?: string }> = ({ path, onGo, className }) => {
  const [typed, setTyped] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
  useEffect(() => {
    setTyped(null);
    setWrong(false);
  }, [path]);
  return (
    <input
      value={typed ?? path}
      aria-label="Address. Type one to go there"
      aria-invalid={wrong || undefined}
      placeholder="Address"
      autoComplete="off"
      autoCapitalize="none"
      spellCheck={false}
      enterKeyHint="go"
      title={path}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        setTyped(e.target.value);
        setWrong(false);
      }}
      onBlur={() => {
        setTyped(null);
        setWrong(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && typed !== null) {
          e.preventDefault();
          e.stopPropagation();
          setTyped(null);
          return;
        }
        if (e.key !== 'Enter' || isImeComposing(e) || typed === null) return;
        e.preventDefault();
        if (onGo(typed.trim())) setTyped(null);
        else setWrong(true);
      }}
      className={cn('h-7 min-w-0 border-0 bg-[var(--ds-surface-soft)] px-2 text-[length:var(--ds-text-xs)] font-medium coarse:h-9 coarse:text-base', RADIUS_CONTROL, FOCUS_RING, wrong ? 'text-[var(--ds-danger-text)] outline outline-1 outline-[color:var(--ds-danger-mark)]' : INK, className)}
    />
  );
};

export interface NodeLineProps {
  tape: JsonTape;
  node: number | null;
  path: string;
  link: string | null;
  phone: boolean;
  onGo(path: string): boolean;
  onCopyPath(): void;
  onCopyValue(): void;
  onLink(): void;
  onAsk(): void;
}

export const NodeLine: React.FC<NodeLineProps> = ({ tape, node, path, link, phone, onGo, onCopyPath, onCopyValue, onLink, onAsk }) => {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (node === null) setOpen(false);
  }, [node]);
  const holder = node !== null && holds(tape, node);
  const short = useMemo(() => (node === null ? '' : holder ? glanceAt(tape, node, 200) || sizeWords(tape, node) : wordsAt(tape, node, 600).replace(/\s+/g, ' ')), [tape, node, holder]);
  const whole = useMemo(() => (node === null || !open ? '' : holder ? prettyOf(tape, node, SHOWN) : wordsAt(tape, node, SHOWN)), [tape, node, open, holder]);
  const long = node !== null && tape.end[node] - tape.start[node] > SHOWN;
  const where = path || (node === null ? '' : 'The whole file');
  return (
    <div className={cn('relative shrink-0 bg-[var(--ds-surface)]', Z.chrome, phone ? 'border-t border-[var(--ds-hairline)]' : 'border-b border-[var(--ds-hairline)]')}>
      <div className="flex min-h-10 items-center gap-1.5 px-2 coarse:min-h-12">
        {phone ? null : <PathBox path={path} onGo={onGo} className="w-[min(34%,22rem)] shrink-0" />}
        <button
          type="button"
          disabled={node === null}
          aria-expanded={node === null ? undefined : open}
          aria-label={node === null ? 'Nothing marked' : `${open ? 'Close' : 'Open'} the whole value of ${where}: ${short || 'empty'}`}
          onClick={() => setOpen((o) => !o)}
          className={cn('min-h-8 min-w-0 flex-1 px-1.5 text-start text-[length:var(--ds-text-sm)] enabled:hover:bg-[var(--ds-hover)] coarse:min-h-11', RADIUS_CONTROL, FOCUS_RING, INK)}
        >
          {node === null ? (
            <span className={MUTED}>{phone ? 'Tap a value to read it in full' : 'Press a value to read it in full'}</span>
          ) : (
            <>
              {phone ? <span className={cn('block truncate leading-4', WIDGET_CAPTION)}>{where}</span> : null}
              <span dir="auto" className={cn('block truncate leading-5 tabular-nums', (holder || !short) && MUTED)}>{short || 'Empty'}</span>
            </>
          )}
        </button>
        {node === null ? null : (
          <>
            {link ? <Button size="sm" variant="outline" onClick={onLink} className="shrink-0"><Icon name="link" className="size-3.5" />{phone ? 'Open' : 'Open link'}</Button> : null}
            {phone ? null : (
              <>
                <Button size="sm" variant="ghost" onClick={onCopyPath} className="shrink-0">Copy address</Button>
                <Button size="sm" variant="ghost" onClick={onCopyValue} className="shrink-0">Copy value</Button>
              </>
            )}
            <IconButton label="Ask, highlight or copy" size="sm" onClick={onAsk}><Icon name="chat" className="size-4" /></IconButton>
          </>
        )}
      </div>
      {open && node !== null ? (
        <div role="region" aria-label="The whole value" tabIndex={0} className={cn('absolute inset-x-0 max-h-[min(48vh,24rem)] space-y-3 overflow-y-auto overscroll-contain border-[var(--ds-hairline)] bg-[var(--ds-raised)] p-3 text-[length:var(--ds-text-sm)] shadow-[shadow:var(--ds-shadow-overlay)]', FADE_IN, phone ? 'bottom-full border-t' : 'top-full border-b')}>
          {phone ? (
            <>
              <PathBox path={path} onGo={onGo} className="w-full" />
              <div className="flex gap-2">
                <Button size="sm" variant="outline" className="flex-1" onClick={onCopyPath}>Copy address</Button>
                <Button size="sm" variant="outline" className="flex-1" onClick={onCopyValue}>Copy value</Button>
              </div>
            </>
          ) : null}
          <p dir={holder ? 'ltr' : 'auto'} className={cn('m-0 select-text whitespace-pre-wrap', INK, WRAP_TEXT, holder && 'font-mono text-[length:var(--ds-text-xs)] leading-5')}>{whole || 'Empty'}</p>
          {long ? <p className={cn('m-0', WIDGET_CAPTION)}>This is the beginning. Copy the value to get all of it.</p> : null}
        </div>
      ) : null}
    </div>
  );
};
