// How flowing text looks: one set of choices for every file and for the articles of the news (the same setting,
// components/chat/artifacts/news/readerLook.ts), so nobody has to say it twice.
import React from 'react';
import { cn } from '../../lib/utils';
import type { ReaderType } from '../../services/reader/types';
import { DEFAULT_LOOK, READER_SIZES, type ReaderLook } from '../chat/artifacts/news/readerLook';
import { WIDGET_LABEL } from '../chat/studioDesign';
import { Button } from '../ds/Button';
import { IconButton } from '../ds/IconButton';
import { Segmented } from '../ds/Segmented';
import { Icon } from '../icons';

/** The look as an adapter hears it: steps from the usual size. */
export const typeOf = (look: ReaderLook): ReaderType => ({ size: look.size - DEFAULT_LOOK.size, face: look.face, width: look.width, spacing: look.spacing, flow: look.flow });
export const largerText = (look: ReaderLook, by: 1 | -1): ReaderLook => ({ ...look, size: Math.min(READER_SIZES.length - 1, Math.max(0, look.size + by)) });
export const usualLook = (look: ReaderLook): boolean => (Object.keys(DEFAULT_LOOK) as (keyof ReaderLook)[]).every((k) => look[k] === DEFAULT_LOOK[k]);

const Choice = <T extends string>({ name, value, options, onChange }: { name: string; value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void }) => (
  <div>
    <p aria-hidden="true" className={cn('m-0 mb-1', WIDGET_LABEL)}>{name}</p>
    <Segmented label={name} value={value} onChange={onChange} options={options} size="sm" fullWidth className="flex w-full" />
  </div>
);

/** `paged`: this file can also be read page by page (ReaderCapabilities.paged). `even`: every letter is as wide as the next, as in code. */
export const LookPanel: React.FC<{ look: ReaderLook; paged?: boolean; even?: boolean; onChange: (look: ReaderLook) => void }> = ({ look, paged, even, onChange }) => {
  const set = (patch: Partial<ReaderLook>) => onChange({ ...look, ...patch });
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <span className={WIDGET_LABEL}>Text size</span>
        <span className="flex items-center gap-1">
          <IconButton label="Smaller text" size="sm" variant="outline" disabled={look.size === 0} onClick={() => onChange(largerText(look, -1))}><Icon name="minus" className="size-4" /></IconButton>
          <span aria-live="polite" className="w-12 text-center text-[length:var(--ds-text-sm)] tabular-nums">{READER_SIZES[look.size]} px</span>
          <IconButton label="Larger text" size="sm" variant="outline" disabled={look.size === READER_SIZES.length - 1} onClick={() => onChange(largerText(look, 1))}><Icon name="plus" className="size-4" /></IconButton>
        </span>
      </div>
      {paged ? <Choice name="Reading" value={look.flow} onChange={(flow) => set({ flow })} options={[{ value: 'scroll', label: 'Scroll' }, { value: 'pages', label: 'Turn pages' }]} /> : null}
      {even ? null : <Choice name="Letters" value={look.face} onChange={(face) => set({ face })} options={[{ value: 'serif', label: 'Serif' }, { value: 'sans', label: 'Sans' }]} />}
      <Choice name="Page" value={look.tone} onChange={(tone) => set({ tone })} options={[{ value: 'app', label: 'As the app' }, { value: 'paper', label: 'Paper' }, { value: 'night', label: 'Dark' }]} />
      {even ? null : <Choice name="Line length" value={look.width} onChange={(width) => set({ width })} options={[{ value: 'narrow', label: 'Short' }, { value: 'normal', label: 'Medium' }, { value: 'wide', label: 'Long' }]} />}
      <Choice name="Line spacing" value={look.spacing} onChange={(spacing) => set({ spacing })} options={[{ value: 'close', label: 'Close' }, { value: 'normal', label: 'Medium' }, { value: 'open', label: 'Open' }]} />
      <Button variant="ghost" size="sm" disabled={usualLook(paged ? look : { ...look, flow: DEFAULT_LOOK.flow })} onClick={() => onChange(DEFAULT_LOOK)}>Back to the usual</Button>
    </div>
  );
};
