// A sample file in the real reader, in a box of its own: the gallery's look at it (components/chat/gallery/ReaderDemo.tsx).
// The files stay in the box: they never take the place of what the person is reading.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { readyFile } from '../../services/reader/source';
import { ReaderError, type OpenFile, type OpenRequest } from '../../services/reader/types';
import { useCoarsePointer } from '../chat/artifacts/kit/useCoarsePointer';
import { useOverlayLayer } from '../ds/overlayLayer';
import { PlainBar } from './ReaderBar';
import { ReaderShell } from './ReaderShell';
import { OpeningPage, TroublePage } from './ReaderStates';

const nothing = (): void => undefined;

export const SampleWindow: React.FC<{ name: string; make: () => Promise<Blob>; onClose: () => void }> = ({ name, make, onClose }) => {
  /** The sample, and the files opened from inside it. */
  const [files, setFiles] = useState<readonly OpenFile[]>([]);
  const [trouble, setTrouble] = useState<{ error: ReaderError; request: OpenRequest } | null>(null);
  const [stepped, setStepped] = useState(false);
  const touch = useCoarsePointer();
  const stop = useRef(new AbortController());

  const open = useCallback(async (request: OpenRequest, blob?: () => Promise<Blob>) => {
    stop.current.abort();
    const { signal } = (stop.current = new AbortController());
    setTrouble(null);
    try {
      const file = await readyFile(blob ? { ...request, blob: await blob() } : request, { signal, progress: nothing });
      if (signal.aborted) return;
      setStepped(false);
      setFiles((all) => [...all, file]);
    } catch (error) {
      if (!signal.aborted) setTrouble({ error: error instanceof ReaderError ? error : new ReaderError('failed'), request });
    }
  }, []);

  const first = useCallback(() => void open({ name, source: { from: 'bytes' } }, make), [name, make, open]);
  useEffect(() => {
    first();
    return () => stop.current.abort();
  }, [first]);

  const back = (): void => {
    setTrouble(null);
    setStepped(true);
    setFiles((all) => (trouble ? all : all.slice(0, -1)));
  };
  const file = files[files.length - 1];
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (file) box.current?.querySelector<HTMLElement>('[data-reader-root]')?.focus({ preventScroll: true });
  }, [file]);
  // The sample may stand in a dialog, which would take Esc for itself: here it closes what is open in the reader first.
  const escape = useRef<() => boolean>(() => false);
  useOverlayLayer(true, onClose, { joinSheets: false, onEscapeKeyDown: (e) => void (file && !trouble && escape.current() && e.preventDefault()) });
  const again = trouble ? () => (files.length ? void open(trouble.request) : first()) : nothing;

  if (!file || trouble) {
    return (
      <div ref={box} className="flex min-h-0 flex-1 flex-col">
        <PlainBar name={trouble?.request.name || name} {...(files.length ? { onBack: back } : {})} onClose={onClose} />
        {trouble ? <TroublePage error={trouble.error} request={trouble.request} onAgain={again} onClose={onClose} /> : <OpeningPage done={null} />}
      </div>
    );
  }
  return (
    <div ref={box} className="flex min-h-0 flex-1 flex-col">
      <ReaderShell
        key={`${files.length}:${file.key}`}
        sample
        file={file}
        request={file.request}
        cover={false}
        fullOn={false}
        canFull={false}
        onFull={nothing}
        chatBeside
        returning={stepped}
        touch={touch}
        {...(files.length > 1 ? { onBack: back } : {})}
        onClose={onClose}
        onOpen={(request) => void open(request)}
        escapeRef={escape}
      />
    </div>
  );
};
