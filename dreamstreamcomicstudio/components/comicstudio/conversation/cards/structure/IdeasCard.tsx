// "ideas" card: what the Director would change (docs/features/comic-studio-v4.md § What the Director would change), each
// with its reason, the pages before and after, Apply and Not now. Up to three; a young creator sees one. Ideas are
// optional, so every button here is a quiet one: the strong Approve belongs to the one thing the chat is waiting for.
//
//   Apply     free on pages with no drawing, with Undo right there. A drawn page shows its price on the button. An idea
//             that needs new words is sent to the Director as a message. Undo stays while it takes back the idea and
//             nothing the person did since.
//   Not now   free. It stays away until those pages change.

import React, { useState } from 'react';
import { Undo2 } from 'lucide-react';
import type { ComicDoc } from '../../../../../shared/comic/doc';
import { aspectValue } from '../../../../../shared/comic/composition/family';
import { ideaNoteHash, ideaNoteKey, type IdeaRow, type IdeasCard as IdeasData } from '../../../../../shared/comic/structure/card';
import { stampsHold } from '../../../../../shared/comic/structure/stamp';
import { cn } from '../../../../../lib/utils';
import { MUTED, WRAP_TEXT } from '../../../../chat/studioDesign';
import type { CardProps } from '../../../extensions';
import type { StudioController } from '../../../types';
import { CardShell, GhostButton } from '../../ui';
import { changeThenDraw, drawAnswered, UNDO_WORDS, useEdits, useMadeChange } from './edits';
import { PageStage, STAGE_ART_WIDTH } from './PageStage';

type Done = 'applied' | 'asked' | 'set_aside';

const Idea: React.FC<{ idea: IdeaRow; studio: StudioController; doc: ComicDoc }> = ({ idea, studio, doc }) => {
  const [done, setDone] = useState<Done | null>(null);
  const change = useMadeChange(studio, doc, () => setDone((d) => (d === 'applied' ? null : d)));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const fresh = stampsHold(doc, idea.stamps);
  const { plan, usd, price, spoken, latest } = useEdits(studio, doc, !done && fresh ? idea.edits : undefined);
  const setAside = done === 'set_aside' || doc.settings.notes?.snoozed?.[ideaNoteKey(idea)] === ideaNoteHash(idea);
  const can = fresh && (idea.edits ? plan?.ok === true : !!idea.say);
  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setNote('');
    try {
      await work();
    } catch {
      setNote('That didn’t go through. Try again in a moment.');
    } finally {
      setBusy(false);
    }
  };
  const apply = () =>
    run(async () => {
      if (!idea.edits) {
        const sent = await studio.send(idea.say!);
        if (sent === 'refused') setNote('That didn’t send. Try again in a moment.');
        else setDone('asked');
        return;
      }
      if (!plan || plan.ok === false) return;
      const out = await changeThenDraw(studio, doc, plan.ops, plan.draw, usd, idea.title, latest);
      setNote(out.words);
      if (!drawAnswered(out.end)) return;
      setDone('applied');
      if (!plan.draw.length) change.made({ before: doc, ops: plan.ops });
    });
  const undo = () =>
    run(async () => {
      if (!(await change.undo(idea.title))) setNote('That didn’t save. Try again.');
    });
  const notNow = () =>
    run(async () => {
      await studio.act({ type: 'note_quiet', key: ideaNoteKey(idea), hash: ideaNoteHash(idea), how: 'snooze' });
      setDone('set_aside');
    });
  const over = done || setAside || !can;
  const status = note || (done === 'applied' ? (change.state === 'live' ? 'Done. Free, nothing was drawn.' : change.state ? UNDO_WORDS[change.state] : 'Done.') : done === 'asked' ? 'Asked. The Director is on it.' : setAside ? 'Set aside. It comes back only if these pages change.' : can ? '' : 'These pages have changed since.');
  return (
    <li className="flex min-w-0 flex-col gap-2 border-t border-[var(--ds-hairline-soft)] pt-3 first:border-t-0 first:pt-0" data-testid="idea" data-idea={idea.id}>
      <p className={cn('m-0 text-[13.5px] font-semibold leading-snug text-[var(--ds-ink)]', WRAP_TEXT)}>{idea.title}</p>
      <p className={cn('m-0 text-[13px] leading-snug', MUTED, WRAP_TEXT)}>{idea.why}</p>
      {idea.after && !setAside && (
        <PageStage
          before={idea.before ?? []}
          after={idea.after}
          aspect={aspectValue(doc.format.pageAspect)}
          artOf={(pageId) => {
            const asset = fresh ? doc.pages.find((p) => p.id === pageId)?.render.asset : undefined;
            return asset?.path ? studio.urlFor(asset, { width: STAGE_ART_WIDTH }) : undefined;
          }}
          className="max-w-[22rem]"
        />
      )}
      <div className="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1 coarse:min-h-11">
        {!over &&
          (price ? (
            <GhostButton size="sm" busy={busy} disabled={busy || studio.busy} onClick={() => void apply()} aria-label={`Apply, ${spoken}: ${idea.title}`} data-testid="idea-apply">
              Apply · {price}
            </GhostButton>
          ) : (
            <GhostButton size="sm" busy={busy} disabled={busy} onClick={() => void apply()} aria-label={`Apply: ${idea.title}`} data-testid="idea-apply">
              Apply
            </GhostButton>
          ))}
        {!over && (
          <GhostButton size="sm" disabled={busy} onClick={() => void notNow()} aria-label={`Not now: ${idea.title}`} data-testid="idea-not-now">
            Not now
          </GhostButton>
        )}
        {done === 'applied' && change.state === 'live' && (
          <GhostButton size="sm" disabled={busy} onClick={() => void undo()} data-testid="idea-undo">
            <Undo2 className="h-3.5 w-3.5" aria-hidden /> Undo
          </GhostButton>
        )}
        <p role="status" className={cn('m-0 min-w-0 text-[12.5px] leading-snug', MUTED, WRAP_TEXT)}>
          {status || (price ? `Draws the page again for ${price}. The drawing you have stays in Versions.` : idea.edits ? 'Free' : 'The Director rewrites it')}
        </p>
      </div>
    </li>
  );
};

export const IdeasCard: React.FC<Pick<CardProps<IdeasData>, 'card' | 'studio'>> = ({ card, studio }) => {
  const doc = studio.doc;
  if (!doc) return null;
  return (
    <CardShell aria-label="What the Director would change" className="flex min-w-0 max-w-full flex-col gap-3">
      <p className={cn('m-0 text-[14px] font-semibold leading-snug text-[var(--ds-ink)]', WRAP_TEXT)}>{card.ideas.length === 1 ? 'One thing I’d change' : 'What I’d change'}</p>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {card.ideas.map((idea) => (
          <Idea key={idea.id} idea={idea} studio={studio} doc={doc} />
        ))}
      </ul>
    </CardShell>
  );
};

export default IdeasCard;
