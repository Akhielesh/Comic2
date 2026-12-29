import React, { useMemo } from 'react';
import { ExternalLink } from 'lucide-react';
import { buttonClasses } from '../ds/Button';
import { Lightbox, type LightboxItem } from '../ds/Lightbox';
import { PictureActions } from './PictureActions';
import { DENSITY } from './studioDesign';
import { safeHref } from './artifacts/kit/format';

export interface MediaPanelData {
  kind: 'image' | 'pdf' | 'video';
  url: string;
  title?: string;
  /** Original page URL (for "open original") when `url` is an embed/player URL. */
  sourceUrl?: string;
}

const Bar: React.FC<{ title?: string; children?: React.ReactNode }> = ({ title, children }) => (
  <div className="flex shrink-0 items-center gap-2 border-b border-[var(--ds-hairline)] bg-[var(--ds-raised)] px-3 py-1.5">
    <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--ds-ink)]">{title}</span>
    {children}
  </div>
);

const nothing = () => undefined;

/** The side panel's viewer: a picture to look closer at, a document, or a video that plays in place. */
export const MediaPanel: React.FC<{ data: MediaPanelData }> = ({ data }) => {
  const { url, title } = data;
  const items = useMemo<LightboxItem[]>(() => [{ key: url, src: url, alt: title || 'Picture' }], [url, title]);

  if (data.kind === 'pdf') {
    return (
      <div className="flex h-full w-full flex-col">
        {/* Some phones cannot draw a document inside a page: the way to open it is always here. */}
        <Bar title={title}>
          <a href={url} download={title || 'document.pdf'} className={buttonClasses({ variant: 'outline', size: 'sm' })}>
            Save
          </a>
        </Bar>
        <iframe title={title || 'PDF'} src={url} className="w-full flex-1 border-0 bg-[var(--ds-raised)]" />
      </div>
    );
  }

  if (data.kind === 'video') {
    const original = safeHref(data.sourceUrl || url);
    return (
      <div className="flex h-full w-full flex-col bg-black">
        <Bar title={title}>
          {original ? (
            <a href={original} target="_blank" rel="noopener noreferrer" aria-label="Open original" title="Open original" className={`${buttonClasses({ variant: 'ghost', size: 'icon' })} ${DENSITY.coarseSquare}`}>
              <ExternalLink aria-hidden="true" />
            </a>
          ) : null}
        </Bar>
        <iframe
          title={title || 'Video'}
          src={url}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          allowFullScreen
          className="w-full flex-1 border-0"
        />
      </div>
    );
  }

  return (
    <Lightbox
      key={url}
      items={items}
      index={0}
      onIndexChange={nothing}
      label={title || 'Picture'}
      immersive
      referrerPolicy="no-referrer"
      actions={() => <PictureActions src={url} name={title || 'Picture'} />}
      className="bg-[var(--ds-raised)]"
    />
  );
};
