// "Make this a comic" (dr-chatlink): the idea card start_comic_idea returns. The title, the logline, format and look as
// quiet chips, the cast, and Open in Comic Studio, which fills in New comic (comicIdeaDraft's sessionStorage, never the
// URL) and opens it. Nothing is created, planned or drawn until the person sends it there; the card says so.
//
// Ink and paper only: no colour, no spark (it starts nothing that spends). Open is full width on phones.
//  • detailed: everything above.
//  • compact: the title, the logline on one line and Open.

import React, { useState } from 'react';
import { ArrowUpRight, Users } from 'lucide-react';
import type { ComicIdeaArtifact } from '../../../apiTypes';
import { Button } from '../../ds/Button';
import { CHIP, CHIP_VARIANT, MUTED } from '../studioDesign';
import { cn } from '../../../lib/utils';
import { Surface, SurfaceSubtitle, SurfaceTitle, useCompact } from './kit';
import { comicIdeaSeedText, requestComicFromChat } from '../../../services/chatComicLink';

const NOT_HERE = 'Comic Studio opens this from your own chat, signed in.';

export const ComicIdeaCard: React.FC<{ data: ComicIdeaArtifact }> = ({ data }) => {
  const compact = useCompact();
  const [note, setNote] = useState<string | null>(null);
  const title = (data?.title || '').trim() || 'Comic idea';
  const logline = (data?.logline || '').trim();
  const cast = Array.isArray(data?.cast) ? data.cast.filter((c) => c && typeof c.name === 'string' && c.name.trim()).slice(0, 8) : [];
  const chips = [data?.format, data?.pages ? `${data.pages} page${data.pages === 1 ? '' : 's'}` : '', data?.look].filter((c): c is string => typeof c === 'string' && !!c.trim());
  const open = () => {
    const handled = requestComicFromChat({ kind: 'idea', name: title, idea: comicIdeaSeedText({ ...data, title, logline }) });
    setNote(handled ? null : NOT_HERE);
  };
  const action = (
    <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
      <p className={cn('m-0 text-[12px] leading-5', MUTED)}>{note ?? 'Nothing is made until you send it in Comic Studio.'}</p>
      <Button onClick={open} className="w-full sm:w-auto coarse:min-h-11" aria-label={`Open “${title}” in Comic Studio`}>
        Open in Comic Studio <ArrowUpRight className="h-4 w-4" aria-hidden />
      </Button>
    </div>
  );
  if (compact) {
    return (
      <Surface header={<SurfaceTitle>{title}</SurfaceTitle>}>
        <div className="space-y-2 px-3 pb-3">
          {logline && <p className="m-0 truncate text-[13px] text-[var(--ds-ink)]">{logline}</p>}
          {action}
        </div>
      </Surface>
    );
  }
  return (
    <Surface header={<><SurfaceTitle>{title}</SurfaceTitle><SurfaceSubtitle>A comic idea</SurfaceSubtitle></>}>
      <div className="space-y-3 px-3 pb-3">
        {logline && <p className="m-0 text-[14px] leading-6 text-[var(--ds-ink)]">{logline}</p>}
        {chips.length > 0 && (
          <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label="Format and look">
            {chips.map((c) => (
              <li key={c} className={cn(CHIP, CHIP_VARIANT.filled)}>{c}</li>
            ))}
          </ul>
        )}
        {cast.length > 0 && (
          <div>
            <p className={cn('m-0 mb-1 flex items-center gap-1.5 text-[12px] font-medium', MUTED)}>
              <Users className="h-3.5 w-3.5" aria-hidden /> Cast
            </p>
            <ul className="m-0 list-none space-y-0.5 p-0 text-[13px] text-[var(--ds-ink)]">
              {cast.map((c) => (
                <li key={c.name} className="min-w-0 truncate">
                  <span className="font-medium">{c.name}</span>
                  {c.role ? <span className={MUTED}> · {c.role}</span> : null}
                </li>
              ))}
            </ul>
          </div>
        )}
        {action}
      </div>
    </Surface>
  );
};
