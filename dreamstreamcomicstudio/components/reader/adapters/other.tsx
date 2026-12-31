// A file nobody can draw here: what it is, why it is not shown, and what to do with it instead.
import React, { useEffect, useMemo, useRef } from 'react';
import { cn } from '../../../lib/utils';
import { downloadBlob } from '../../../services/download';
import type { ReaderAdapter, ReaderHandle, ReaderViewProps } from '../../../services/reader/types';
import { sizeWords } from '../../../shared/library/words';
import { HEADING, MUTED, WIDGET_LABEL, WRAP_TEXT } from '../../chat/studioDesign';
import { Button, buttonClasses } from '../../ds/Button';
import { Icon, iconForFile } from '../../icons';
import { pageOf } from '../words';

const View: React.FC<ReaderViewProps<null>> = (props) => {
  const { file } = props;
  const calls = useRef(props);
  calls.current = props;
  const handle = useMemo<ReaderHandle>(
    () => ({
      capabilities: { find: false, outline: false, thumbs: false, zoom: false, type: false, select: false, highlight: false, print: false, night: false, listen: false },
      goTo: () => undefined,
      // eslint-disable-next-line require-yield
      find: async function* () {
        return;
      },
      outline: async () => [],
      selection: () => null,
      selectionBox: () => null,
      setMarks: () => undefined,
      wordsAt: async () => ''
    }),
    []
  );
  useEffect(() => void calls.current.onReady(handle), [handle]);
  const page = pageOf(file.request);
  return (
    <div data-reader-scroll="" className="absolute inset-0 grid place-items-center overflow-y-auto bg-[var(--ds-canvas)] px-6 py-10 text-[var(--ds-ink)]">
      <div className="ds-fade-in w-full max-w-sm">
        <span className="grid size-14 place-items-center rounded-[var(--ds-radius-panel)] bg-[var(--ds-well)]"><Icon name={iconForFile(file.name)} className={cn('size-6', MUTED)} /></span>
        <h2 dir="auto" className={cn('m-0 mt-4 text-[length:var(--ds-text-xl)] leading-7', HEADING, WRAP_TEXT)}>{file.name}</h2>
        <p className={cn('m-0 mt-0.5', WIDGET_LABEL)}>{[file.label ?? 'File', sizeWords(file.size)].join(' · ')}</p>
        <p className={cn('m-0 mt-4 text-pretty text-[length:var(--ds-text-md)] leading-6', WRAP_TEXT)}>{file.say ?? 'This kind of file cannot be shown here. Download it and open it in the app it belongs to.'}</p>
        <div className="mt-5 flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => downloadBlob(file.blob, file.name)}><Icon name="download" className="size-4" />Download</Button>
          {page ? <a href={page} target="_blank" rel="noopener noreferrer" className={buttonClasses({ variant: 'outline' })}><Icon name="open-out" className="size-4" />Open the web page</a> : null}
        </div>
      </div>
    </div>
  );
};

const adapter: ReaderAdapter<null> = { kind: 'other', load: async () => null, View, dispose: () => undefined };
export default adapter;
