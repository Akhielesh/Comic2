import React, { useState } from 'react';
import { Check, Copy, Download, ExternalLink } from 'lucide-react';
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

/** Copies the line that names a picture's author and licence, for wherever the picture is used. */
export const CopyCredit: React.FC<{ credit: string }> = ({ credit }) => {
  const [said, setSaid] = useState<{ for: string; words: string } | null>(null);
  // The viewer moves on to another picture under the same button.
  const words = said?.for === credit ? said.words : 'Copy credit';
  const copy = () => {
    const say = (w: string) => setSaid({ for: credit, words: w });
    if (!navigator.clipboard?.writeText) return say('Copying is not allowed here');
    navigator.clipboard.writeText(credit).then(() => say('Credit copied'), () => say('Copying is not allowed here'));
  };
  const Icon = words === 'Credit copied' ? Check : Copy;
  return (
    <button type="button" onClick={copy} title={credit} className={`${buttonClasses({ variant: 'ghost', size: 'sm' })} ${DENSITY.coarse}`}>
      <Icon aria-hidden="true" />
      <span aria-live="polite">{words}</span>
    </button>
  );
};
