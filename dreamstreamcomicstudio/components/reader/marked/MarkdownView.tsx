// A Markdown file, set like a document. Pictures it only points at are not fetched by opening it: a line under the page
// says where they are and gets them when it is pressed.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '../../../lib/utils';
import type { ReaderPosition, ReaderViewProps } from '../../../services/reader/types';
import { WRAP_TEXT } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { IconButton } from '../../ds/IconButton';
import { Icon } from '../../icons';
import { FlowView } from '../flow/FlowView';
import { FOOT_LINE } from '../foot';
import { MarkdownDoc } from './markdownDoc';
import { loadWebPictures, sitesOf } from './webPictures';

export interface MarkdownFile {
  readonly plain: MarkdownDoc;
  /** The same with its pictures, once they are there. */
  now: MarkdownDoc;
}

export const MarkdownView: React.FC<ReaderViewProps<MarkdownFile>> = (props) => {
  const { doc } = props;
  const [flow, setFlow] = useState(doc.now);
  const [asked, setAsked] = useState<number | null>(null);
  const [closed, setClosed] = useState(false);
  const [say, setSay] = useState('');
  const stop = useRef<AbortController | null>(null);
  const here = useRef<ReaderPosition | null>(null);
  useEffect(() => () => stop.current?.abort(), []);

  const { onMove } = props;
  const moved = useCallback((position: ReaderPosition) => {
    here.current = position;
    onMove(position);
  }, [onMove]);
  const web = flow.file.web;
  const count = web.size;
  const load = async (): Promise<void> => {
    stop.current?.abort();
    const own = (stop.current = new AbortController());
    setAsked(0);
    setSay('');
    const loaded = await loadWebPictures(web, own.signal, setAsked).catch(() => null);
    if (!loaded || own.signal.aborted) return;
    setAsked(null);
    const failed = [...loaded.values()].filter((p) => !p).length;
    if (failed === count) return setSay(count === 1 ? 'The picture did not load. It may be gone, or the site keeps it to itself.' : 'The pictures did not load. They may be gone, or the site keeps them to itself.');
    // The old one is let go of when the file is closed: the page may still be drawing from it.
    doc.now = new MarkdownDoc(flow.file, loaded);
    setFlow(doc.now);
    if (failed) setSay(`${failed} of ${count} pictures did not load.`);
  };
  const waiting = count > 0 && !flow.loaded;

  return (
    <div className="absolute inset-0 flex flex-col">
      <div className="relative min-h-0 flex-1">
        <FlowView key={flow.loaded ? 'pictures' : 'words'} {...props} doc={flow} onMove={moved} start={here.current?.place ?? props.start} />
      </div>
      {!closed && (waiting || say) ? (
        <div data-reader-foot="" className={cn(FOOT_LINE, 'gap-2 py-1.5 pe-2')}>
          <Icon name="image" className="size-4 shrink-0" />
          <span role="status" className={cn('min-w-0 flex-1', WRAP_TEXT)}>{asked !== null ? `Loading ${asked} of ${count}` : say || (count === 1 ? `1 picture is on the web, at ${sitesOf(web)}.` : `${count.toLocaleString()} pictures are on the web, at ${sitesOf(web)}.`)}</span>
          {asked !== null ? (
            <Button size="sm" variant="ghost" onClick={() => { stop.current?.abort(); setAsked(null); }}>Stop</Button>
          ) : (
            <>
              {waiting ? <Button size="sm" variant="outline" onClick={() => void load()}>{say ? 'Try again' : count === 1 ? 'Show it' : 'Show them'}</Button> : null}
              <IconButton size="sm" label="Close" onClick={() => setClosed(true)}><Icon name="close" className="size-3.5" /></IconButton>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
};
