// Apps made with Code Studio, which is closed, still live in old chats. They no longer run, but the code is the person's:
// each file can be read here, and all of them kept with one press.
import React, { useMemo } from 'react';
import type { LegacyCodeStudioArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { WIDGET_BODY, WIDGET_CAPTION, WIDGET_LEAD, WIDGET_MEASURE, WRAP_TEXT } from '../studioDesign';
import { readBundle, sizeOf } from './data/bundleModel';
import { FileRows, KeepAll } from './data/FileRows';
import { GlanceMeta, Surface, SurfaceBody, SurfaceTitle, useCompact } from './kit';

const cleanPath = (p: string): string => p.replace(/^\/+/, '').replace(/\.\.(\/|\\)/g, '') || 'file.txt';

export const LegacyCodeStudioCard: React.FC<{ data: LegacyCodeStudioArtifact }> = ({ data }) => {
  const compact = useCompact();
  const files = useMemo(
    () => readBundle({ title: data?.title ?? '', files: (Array.isArray(data?.files) ? data.files : []).filter((f) => typeof f?.path === 'string').map((f) => ({ name: cleanPath(f.path), content: f.content })) }),
    [data]
  );
  const title = data?.title || 'An app';
  const size = sizeOf(files);
  const said = 'It was made with Code Studio, which is closed, so it no longer runs here.';
  const keep = files.length ? <KeepAll files={files} title={data?.title} /> : null;

  if (compact) {
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <p className={cn(WIDGET_LEAD, WIDGET_MEASURE, WRAP_TEXT)}><span className="font-semibold">{title}</span>{files.length ? '. It no longer runs here, but its code is yours to keep.' : '. It no longer runs here, and its code was not saved with this chat.'}</p>
          {keep ? <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">{keep}<span className={WIDGET_CAPTION}>{size}</span></div> : null}
        </SurfaceBody>
      </Surface>
    );
  }
  return (
    <Surface tone="plain">
      <SurfaceBody className="pt-[var(--widget-pad)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 basis-56">
            <SurfaceTitle>{title}</SurfaceTitle>
            {data?.description ? <p className={cn(WIDGET_BODY, WIDGET_MEASURE, WRAP_TEXT, 'mt-0.5')}>{data.description}</p> : null}
            <GlanceMeta items={[size]} />
          </div>
          {keep}
        </div>
        <p className={cn(WIDGET_BODY, WIDGET_MEASURE, 'mt-2')}>{said} {files.length ? 'The code is all here, and yours to keep.' : 'Its code was not saved with this chat.'}</p>
        {files.length ? <FileRows files={files} className="mt-3" /> : null}
      </SurfaceBody>
    </Surface>
  );
};
