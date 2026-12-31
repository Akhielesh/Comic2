// A small tool made for one person (docs/design/widgets.md). It starts with a press, right in the answer, in a closed
// frame that cannot see the chat; its code can be read, copied and kept, and a change is asked for in words.
import React, { lazy, Suspense, useId, useMemo, useState } from 'react';
import type { ReactComponentArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { ErrorBoundary } from '../../ds/ErrorBoundary';
import { IconButton } from '../../ds/IconButton';
import { Icon } from '../../icons';
import { RADIUS_CONTROL, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LEAD, WIDGET_MEASURE, WRAP_TEXT } from '../studioDesign';
import { readBundle } from './data/bundleModel';
import { FileRows } from './data/FileRows';
import { fileStem } from './data/saveData';
import { Surface, SurfaceBody, SurfaceTitle, useCompact, useWidgetView } from './kit';
import { composeInChat } from './liveWords';

// Loaded only when somebody starts one: the tool that runs it is large, and nothing should run unasked.
const LiveComponentSandbox = lazy(() => import('./LiveComponentSandbox'));

const LOW = 160;
const HIGH = 720;

export const LiveComponentCard: React.FC<{ data: ReactComponentArtifact }> = ({ data }) => {
  const compact = useCompact();
  const [running, setRunning] = useWidgetView<boolean>('running', false);
  const [run, setRun] = useState(0);
  const natural = Math.max(LOW, Math.min(HIGH, data.height ?? 320));
  const [height, setHeight] = useWidgetView<number>('height', natural);
  const frame = useId();
  const code = typeof data.code === 'string' && data.code.trim() ? data.code : '';
  const files = useMemo(() => (code ? readBundle({ title: '', files: [{ name: `${fileStem(data.title, 'app')}.tsx`, label: 'How it is made', content: code }] }) : []), [code, data.title]);
  const title = data.title || 'A small tool';

  if (!code) {
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <p className={cn(WIDGET_LEAD, WIDGET_MEASURE, WRAP_TEXT)}>{`${title} came without its code, so there is nothing to start.`}</p>
          <Button size="sm" variant="ghost" className="-ms-2.5 mt-1" onClick={() => composeInChat(`Make "${title}" again.`)}><Icon name="refresh" size={16} />Ask for it again</Button>
        </SurfaceBody>
      </Surface>
    );
  }

  const start = <Button size="sm" variant={running ? 'ghost' : 'secondary'} aria-expanded={running} aria-controls={frame} onClick={() => setRunning(!running)}><Icon name={running ? 'close' : 'play'} size={16} />{running ? 'Close' : 'Start'}</Button>;
  const waiting = <div role="status" className={cn('flex items-center justify-center gap-2 bg-[var(--ds-well)]', RADIUS_CONTROL, WIDGET_LABEL)} style={{ height }}><Icon name="hourglass" size={20} motion="working" />Getting it ready</div>;
  const broken = (
    <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
      <p className={cn(WIDGET_BODY, WRAP_TEXT)}>It could not be started. Check the connection, then try again.</p>
      <Button size="sm" variant="secondary" onClick={() => setRun(run + 1)}>Try again</Button>
    </div>
  );
  const app = running ? (
    <div id={frame} className="mt-3">
      <ErrorBoundary fallback={broken} resetKeys={[run]}>
        <Suspense fallback={waiting}>
          <div key={run} role="group" aria-label={title} className={cn('overflow-hidden bg-[var(--ds-well)]', RADIUS_CONTROL)}><LiveComponentSandbox code={code} height={height} dependencies={data.dependencies} /></div>
        </Suspense>
      </ErrorBoundary>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3">
        <p className={cn(WIDGET_CAPTION, 'min-w-0 flex-1 basis-48')}>Runs in a closed frame: it cannot see this chat or your account.</p>
        <span className="-me-1.5 flex items-center">
          <IconButton label="Start from the beginning" onClick={() => setRun(run + 1)}><Icon name="refresh" size={16} /></IconButton>
          <IconButton label="Shorter" disabled={height <= LOW} onClick={() => setHeight(Math.max(LOW, height - 120))}><Icon name="minus" size={16} /></IconButton>
          <IconButton label="Taller" disabled={height >= HIGH} onClick={() => setHeight(Math.min(HIGH, height + 120))}><Icon name="plus" size={16} /></IconButton>
        </span>
      </div>
    </div>
  ) : null;

  if (compact) {
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <p className={cn(WIDGET_LEAD, WIDGET_MEASURE, WRAP_TEXT, 'min-w-0 flex-1 basis-52')}><span className="font-semibold">{title}</span>{data.description ? `. ${data.description}` : ''}</p>
            {start}
          </div>
          {app}
        </SurfaceBody>
      </Surface>
    );
  }
  return (
    <Surface tone="plain">
      <SurfaceBody className="pt-[var(--widget-pad)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 basis-52">
            <SurfaceTitle>{title}</SurfaceTitle>
            {data.description ? <p className={cn(WIDGET_BODY, WIDGET_MEASURE, WRAP_TEXT, 'mt-0.5')}>{data.description}</p> : null}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {start}
            <Button size="sm" variant="ghost" onClick={() => composeInChat(`Change "${title}": `)}><Icon name="pencil" size={16} />Ask for a change</Button>
          </div>
        </div>
        {app}
        {running ? null : <p className={cn(WIDGET_CAPTION, 'mt-1')}>It starts right here, in a closed frame that cannot see this chat or your account.</p>}
        <FileRows files={files} className="mt-3" />
      </SurfaceBody>
    </Surface>
  );
};
