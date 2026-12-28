import React from 'react';
import { Download, ExternalLink } from 'lucide-react';
import { buttonClasses } from '../ds/Button';
import { DENSITY } from './studioDesign';
import { safeHref } from './artifacts/kit/format';

const EXTENSION: Record<string, string> = { jpeg: 'jpg', 'svg+xml': 'svg' };

/** A made picture is saved; one on another site opens on its own, because a page may not save another site's file. */
export const PictureActions: React.FC<{ src: string; name: string }> = ({ src, name }) => {
  const look = `${buttonClasses({ variant: 'ghost', size: 'icon' })} size-8 ${DENSITY.coarseSquare}`;
  const kind = /^data:image\/([\w.+-]+)/i.exec(src)?.[1];
  if (kind || src.startsWith('blob:') || /^\/(?!\/)/.test(src)) {
    const file = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'picture';
    return (
      <a href={src} download={kind ? `${file}.${EXTENSION[kind] ?? kind}` : true} aria-label="Save picture" title="Save picture" className={look}>
        <Download aria-hidden="true" />
      </a>
    );
  }
  const href = safeHref(src);
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" aria-label="Open the full picture in a new tab" title="Open the full picture" className={look}>
      <ExternalLink aria-hidden="true" />
    </a>
  ) : null;
};
