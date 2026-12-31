import React, { useMemo, useRef } from 'react';
import { cn } from '../../../../lib/utils';
import { HUE_TEXT, RADIUS_CONTROL, TRANSITION } from '../../studioDesign';
import { indentEdit, newlineEdit, tokens, type CodeLang, type Edit, type TokenKind } from './codeTokens';

// A small editor: the browser's own text box, see-through, over the same words in colour. Typing, undo, spelling
// helpers and screen readers are all the browser's; the colours and the line numbers are only paint underneath.
// Tab indents. Escape and then Tab leaves the editor, so nobody using a keyboard is held in it.

const PAINT: Record<TokenKind, string> = {
  key: HUE_TEXT[4],
  text: HUE_TEXT[6],
  number: HUE_TEXT[0],
  call: 'font-semibold',
  note: 'text-[var(--ds-muted)]',
  word: '',
  plain: ''
};
/** The same letters, size and spacing in both layers, or the caret would drift from the words. */
const TYPE = 'm-0 whitespace-pre font-mono text-[length:var(--ds-text-base)] leading-6 coarse:text-base';

export const CodeText: React.FC<{ code: string; lang: CodeLang }> = ({ code, lang }) => {
  const parts = useMemo(() => tokens(code, lang), [code, lang]);
  return <>{parts.map((t, i) => (PAINT[t.kind] ? <span key={i} className={PAINT[t.kind]}>{t.text}</span> : t.text))}</>;
};

export const CodeEditor: React.FC<{
  value: string;
  onChange: (value: string) => void;
  onRun?: () => void;
  onLeave?: () => void;
  lang: CodeLang;
  label: string;
  placeholder?: string;
  readOnly?: boolean;
  /** The line the last run stopped at, marked at its number. */
  badLine?: number | null;
  /** How many lines are always there to click into. */
  rows?: number;
  /** Keeps to a few lines and scrolls, beside an answer. */
  short?: boolean;
  boxRef?: React.RefObject<HTMLTextAreaElement | null>;
}> = ({ value, onChange, onRun, onLeave, lang, label, placeholder, readOnly = false, badLine = null, rows = 4, short = false, boxRef }) => {
  const own = useRef<HTMLTextAreaElement>(null);
  const box = boxRef ?? own;
  const leaving = useRef(false);
  const lines = Math.max(rows, value.split('\n').length);
  const step = lang === 'python' ? '    ' : '  ';

  /** Through the browser's own typing where it can, so its undo keeps working. */
  const apply = (edit: Edit) => {
    const el = box.current;
    if (!el) return;
    let same = 0;
    while (same < value.length && value[same] === edit.value[same]) same += 1;
    let tail = 0;
    while (tail < Math.min(value.length, edit.value.length) - same && value[value.length - 1 - tail] === edit.value[edit.value.length - 1 - tail]) tail += 1;
    el.setSelectionRange(same, value.length - tail);
    const put = edit.value.slice(same, edit.value.length - tail);
    const typed = typeof document.execCommand === 'function' && document.execCommand(put ? 'insertText' : 'delete', false, put);
    if (!typed) onChange(edit.value);
    requestAnimationFrame(() => el.setSelectionRange(edit.start, edit.end));
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const { selectionStart: a, selectionEnd: b } = e.currentTarget;
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      onRun?.();
      return;
    }
    if (e.key === 'Escape') {
      leaving.current = true;
      return;
    }
    if (e.key === 'Tab' && !leaving.current && !readOnly) {
      e.preventDefault();
      apply(indentEdit(value, a, b, e.shiftKey, step));
    } else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !readOnly) {
      e.preventDefault();
      apply(newlineEdit(value, a, b, lang, step));
    }
    if (e.key !== 'Shift') leaving.current = false;
  };

  return (
    <div dir="ltr" className={cn(short ? 'max-h-[16.25rem]' : 'max-h-[26rem]', 'isolate overflow-auto border border-[var(--ds-hairline)] bg-[var(--ds-well)] can-hover:hover:border-[color:color-mix(in_srgb,var(--ds-ink)_25%,transparent)] focus-within:!border-[var(--ds-ink)]', RADIUS_CONTROL, TRANSITION)}>
      <div className="grid w-max min-w-full grid-cols-[auto_minmax(0,1fr)] py-2">
        <pre aria-hidden="true" className={cn(TYPE, 'sticky start-0 select-none bg-[var(--ds-well)] pe-3 ps-3 text-end tabular-nums text-[var(--ds-muted)]')} style={{ zIndex: 1 }}>
          {Array.from({ length: lines }, (_, i) => (
            <span key={i} className={cn('block', badLine === i + 1 && 'font-semibold text-[var(--ds-danger-text)]')}>{i + 1}</span>
          ))}
        </pre>
        <div className="relative pe-4">
          <pre aria-hidden="true" className={cn(TYPE, 'min-h-6 text-[var(--ds-ink)]')} style={{ minHeight: `${lines * 1.5}rem` }}>
            {value ? <CodeText code={value} lang={lang} /> : <span className="text-[var(--ds-muted)]">{placeholder}</span>}
            {'\n'}
          </pre>
          <textarea
            ref={box}
            aria-label={label}
            title={undefined}
            placeholder={placeholder}
            value={value}
            readOnly={readOnly}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            wrap="off"
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKeyDown}
            onBlur={onLeave}
            className={cn(TYPE, 'absolute inset-0 size-full resize-none overflow-hidden border-0 bg-transparent p-0 text-transparent caret-[var(--ds-ink)] outline-none placeholder:text-transparent selection:bg-[var(--ds-accent-soft)] selection:text-transparent forced-colors:text-[CanvasText]')}
          />
        </div>
      </div>
    </div>
  );
};
