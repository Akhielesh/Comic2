// Files made for someone to keep (docs/design/widgets.md). In a glance: what is in the set, and one press to keep all of
// it. In full: each file with how much is in it, opened here before it is saved: words as words, rows as a table.
import React, { useMemo } from 'react';
import type { ResourceBundleArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { WIDGET_BODY, WIDGET_CAPTION, WIDGET_LEAD, WIDGET_MEASURE, WRAP_TEXT } from '../studioDesign';
import { readBundle, sizeOf, tellBundle } from './data/bundleModel';
import { FileRows, KeepAll } from './data/FileRows';
import { GlanceMeta, Surface, SurfaceBody, SurfaceTitle, useCompact } from './kit';

export const ResourceBundle: React.FC<{ data: ResourceBundleArtifact }> = ({ data }) => {
  const compact = useCompact();
  const files = useMemo(() => readBundle(data), [data]);
  const size = sizeOf(files);
  const button = files.length ? <KeepAll files={files} title={data.title} /> : null;

  if (compact) {
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <p className={cn(WIDGET_LEAD, WIDGET_MEASURE, WRAP_TEXT)}>{tellBundle(files)}</p>
          {button ? <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">{button}<span className={WIDGET_CAPTION}>{size}{files.length > 1 ? ' in one zip file' : ''}</span></div> : null}
        </SurfaceBody>
      </Surface>
    );
  }
  return (
    <Surface tone="plain">
      <SurfaceBody className="pt-[var(--widget-pad)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 basis-56">
            <SurfaceTitle>{data.title || 'Files to keep'}</SurfaceTitle>
            {data.description ? <p className={cn(WIDGET_BODY, WIDGET_MEASURE, WRAP_TEXT, 'mt-0.5')}>{data.description}</p> : null}
            <GlanceMeta items={[size, files.length > 1 && 'Saved together as one zip file']} />
          </div>
          {button}
        </div>
        {files.length ? <FileRows files={files} own className="mt-3" /> : <p className={cn(WIDGET_BODY, 'mt-2')}>There are no files in this set.</p>}
      </SurfaceBody>
    </Surface>
  );
};
