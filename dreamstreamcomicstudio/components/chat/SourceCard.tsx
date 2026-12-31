// One source in the list under an answer: who, when, its title and its first words. It has no hover panel because the
// words a panel would show are already on it. It used to have none for another reason: the old preview fetched every
// page a pointer passed over. The panel the links in an answer have now (SourceLink.tsx) shows words that came with
// the answer, so resting on a link asks nobody anything; only a link that came without words asks its page, once, after
// its panel is open.
import React, { useRef, useState } from 'react';
import type { ChatCitation } from '../../apiTypes';
import { cn } from '../../lib/utils';
import { safeHref } from './artifacts/kit/format';
import { SOURCE_LINK, SourceReader } from './SourceLink';
import { SourceTile } from './SourcePanel';
import { canReadHere, shortDay, siteOf } from './sourceText';
import { FOCUS_RING, MUTED, RADIUS_CONTROL, TWO_LINE_TEXT, WIDGET_CAPTION } from './studioDesign';

/** The words stay 16 px high beside the site's name; a finger gets 44 px (COARSE_HIT_AREA, for a control placed absolutely). */
const HIT_AREA = "coarse:before:absolute coarse:before:-inset-3.5 coarse:before:content-['']";

export const SourceCard: React.FC<{ source: ChatCitation }> = ({ source }) => {
  const [reading, setReading] = useState(false);
  const readButton = useRef<HTMLButtonElement>(null);
  const href = safeHref(source.url);
  const site = siteOf(source);
  const date = shortDay(source.publishedAt);
  const title = source.title?.trim() || site;
  const readable = canReadHere(source.url);
  return (
    <li className={cn('relative flex min-w-0 gap-3 p-2.5', RADIUS_CONTROL, 'transition-colors duration-[var(--ds-motion-fast)] ease-[var(--ds-ease)]', href && 'hover:bg-[var(--ds-hover)]')}>
      <SourceTile site={site} number={source.n} className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <p className={cn('m-0', WIDGET_CAPTION, '[overflow-wrap:anywhere]', readable && 'pr-20')}>
          {site}{date ? <>{' · '}<time dateTime={source.publishedAt}>{date}</time></> : null}
        </p>
        {href ? (
          // The whole row opens the page: one link, stretched over it.
          <a href={href} target="_blank" rel="noopener noreferrer" className={cn("mt-0.5 text-[length:var(--ds-text-base)] font-medium leading-5 text-[var(--ds-ink)] after:absolute after:inset-0 after:rounded-[inherit] after:content-['']", TWO_LINE_TEXT, FOCUS_RING)}>
            {title}<span className="sr-only select-none"> (opens in a new tab)</span>
          </a>
        ) : <p className={cn('m-0 mt-0.5 text-[length:var(--ds-text-base)] font-medium leading-5', TWO_LINE_TEXT)}>{title}</p>}
        {source.snippet ? <p className={cn('m-0 mt-0.5 text-[length:var(--ds-text-sm)] leading-5', MUTED, TWO_LINE_TEXT)}>{source.snippet}</p> : null}
        {readable ? (
          // After the link in the page, so it lies on top of the stretch; drawn beside the site's name.
          <button ref={readButton} type="button" onClick={() => setReading(true)} className={cn(HIT_AREA, 'absolute right-2.5 top-2.5 text-xs font-medium leading-4 text-[var(--ds-ink)]', SOURCE_LINK)}>
            Read here<span className="sr-only">: {title}</span>
          </button>
        ) : null}
      </div>
      {reading ? (
        <SourceReader
          source={source}
          onClose={() => {
            setReading(false);
            readButton.current?.focus({ preventScroll: true });
          }}
        />
      ) : null}
    </li>
  );
};
