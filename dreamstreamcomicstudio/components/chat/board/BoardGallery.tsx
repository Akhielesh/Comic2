// Every tile that shows the person's own data, in every view and size, with sample rows that stay on this page.
// Adding, ticking and undoing work here, on the samples only.
import React, { useMemo, useRef, useState } from 'react';
import { Button, Segmented } from '../../ds';
import { HEADING, MUTED } from '../studioDesign';
import { cn } from '../../../lib/utils';
import type { TileSize } from '../../../shared/board/types';
import type { Dataset, DatasetKind } from '../../../shared/board/data/types';
import { DatasetPreviewContext, type DatasetPreview } from './data/parts';
import { MailPreviewContext } from './data/MailTile';
import { HoldingsPreviewContext } from './data/HoldingsTile';
import { PersonalTile } from './data/PersonalTile';
import { PERSONAL_TILES } from './data/personalTiles';
import { ImportSheet } from './import/ImportSheet';
import { SAMPLE_QUOTES, sampleData, sampleMails } from './boardSamples';

const BOX: Record<TileSize, string> = { s: 'h-[152px] w-[173px] medium:w-[340px]', m: 'h-[152px] w-full max-w-[520px]', l: 'h-[316px] w-full max-w-[520px]', xl: 'h-[316px] w-full max-w-[1052px]' };
type Fill = 'sample' | 'empty';

const BoardGallery: React.FC = () => {
  const [size, setSize] = useState<TileSize>('l');
  const [fill, setFill] = useState<Fill>('sample');
  const [now] = useState(() => new Date());
  const [data, setData] = useState<Partial<Record<DatasetKind, unknown>>>(() => sampleData(now));
  const [adding, setAdding] = useState<{ kind?: DatasetKind; text?: string } | null>(null);
  const latest = useRef(data);
  latest.current = data;
  const preview = useMemo<DatasetPreview>(() => ({
    read: (kind) => (data[kind] ? ({ id: kind, kind, title: kind, rev: 1, updatedAt: now.toISOString(), data: data[kind] } as Dataset) : null),
    // The ref keeps two edits in one moment from losing the first.
    write: (kind, next) => { latest.current = { ...latest.current, [kind]: next }; setData(latest.current); }
  }), [data, now]);
  const show = (next: Fill) => { setFill(next); setData(next === 'sample' ? sampleData(now) : {}); };
  const mails = useMemo(() => (fill === 'sample' ? sampleMails(now) : { mails: [], me: [] }), [fill, now]);
  return (
    <DatasetPreviewContext.Provider value={preview}>
      <MailPreviewContext.Provider value={mails}>
        <HoldingsPreviewContext.Provider value={SAMPLE_QUOTES}>
          <section className="flex flex-col gap-6" data-testid="board-gallery">
            <div className="flex flex-wrap items-center gap-3">
              <h3 className={cn(HEADING, 'm-0 mr-auto text-base')}>Your own data on a board</h3>
              <Segmented size="sm" className="shrink-0" label="Rows" value={fill} onChange={(v) => show(v as Fill)} options={[{ value: 'sample', label: 'Sample rows' }, { value: 'empty', label: 'Empty' }]} />
              <Segmented size="sm" className="shrink-0" label="Tile size" value={size} onChange={(v) => setSize(v as TileSize)} options={[{ value: 's', label: 'Small' }, { value: 'm', label: 'Medium' }, { value: 'l', label: 'Large' }, { value: 'xl', label: 'Wide' }]} />
              <Button size="sm" variant="outline" onClick={() => setAdding({})}>Open the add sheet</Button>
            </div>
            {PERSONAL_TILES.map((t) => (
              <div key={t.tool} className="flex min-w-0 flex-col gap-2">
                <span className={cn(MUTED, 'text-[13px]')}>{t.label}</span>
                <div className="flex min-w-0 flex-wrap gap-3">
                  {t.views.map((v) => (
                    <div key={v.view} className={cn('min-w-0', BOX[size])}>
                      <PersonalTile tile={{ id: `gallery-${t.tool}-${v.view}`, tool: t.tool, args: { view: v.view }, density: 'compact' }} size={size} density="compact" onImport={(kind, text) => setAdding({ kind, text })} />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </section>
          <ImportSheet open={!!adding} boardId={null} kind={adding?.kind} initialText={adding?.text} onClose={() => setAdding(null)} onDone={() => setAdding(null)} />
        </HoldingsPreviewContext.Provider>
      </MailPreviewContext.Provider>
    </DatasetPreviewContext.Provider>
  );
};
export default BoardGallery;
