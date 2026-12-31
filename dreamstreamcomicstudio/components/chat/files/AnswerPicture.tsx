// A picture an answer brings from the web. Where the chat has read words from outside it is loaded when somebody asks for
// it: what a file, a mail or a page says can end up in an answer (pictureRule.ts has the rule and the reason).
import React, { useContext, useState } from 'react';
import { Button } from '../../ds/Button';
import { Icon } from '../../icons';
import { CLIP_TEXT } from '../studioDesign';
import { PictureRuleContext } from './pictureRule';

/** The site it would come from; null for one that asks nobody else. */
const siteOf = (src: string | undefined): string | null => {
  try {
    const at = new URL(src ?? '', window.location.origin);
    return /^https?:$/.test(at.protocol) && at.origin !== window.location.origin ? at.hostname.replace(/^www\./, '') : null;
  } catch {
    return null;
  }
};

export const AnswerPicture: React.FC<{ src?: string; alt?: string; title?: string }> = ({ src, alt = '', title }) => {
  const rule = useContext(PictureRuleContext);
  const [asked, setAsked] = useState<string | null>(null);
  const site = siteOf(src);
  if (!rule.waits || !site || asked === src || (src && rule.found.has(src))) return <img src={src} alt={alt} title={title} />;
  return (
    <Button size="sm" variant="secondary" className="max-w-full" onClick={() => setAsked(src ?? null)}>
      <Icon name="image" className="size-4 shrink-0" />
      <span className={CLIP_TEXT}>{alt ? `Show “${alt}” from ${site}` : `Show the picture from ${site}`}</span>
    </Button>
  );
};
