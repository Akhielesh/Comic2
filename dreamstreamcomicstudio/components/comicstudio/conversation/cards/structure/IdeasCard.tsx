// "ideas" card: what the Director would change (docs/features/comic-studio-v4.md § What the Director would change), each
// with its reason, the pages before and after, Apply and Not now. Up to three; a young creator sees one.
//
//   Apply     free on pages with no drawing, with Undo right there. A drawn page shows its price on the button. An idea
//             that needs new words is sent to the Director as a message.
//   Not now   free. It stays away until those pages change.

import React, { useState } from 'react';
import { Undo2 } from 'lucide-react';
import type { ComicDoc } from '../../../../../shared/comic/doc';
import type { DocOp } from '../../../../../shared/comic/ops';
import { inverseOps } from '../../../../../shared/comic/undo';
import { aspectValue } from '../../../../../shared/comic/composition/family';
import { ideaNoteHash, ideaNoteKey, type IdeaRow, type IdeasCard as IdeasData } from '../../../../../shared/comic/structure/card';
import { stampsHold } from '../../../../../shared/comic/structure/stamp';
import { cn } from '../../../../../lib/utils';
import { MUTED, WRAP_TEXT } from '../../../../chat/studioDesign';
import type { CardProps } from '../../../extensions';
import type { StudioController } from '../../../types';
import { CardShell, GhostButton, PrimaryButton } from '../../ui';
import { changeThenDraw, DRAW_WORDS, useEdits } from './edits';
import { PageStage, STAGE_ART_WIDTH } from './PageStage';

type Done = 'applied' | 'asked' | 'set_aside';

const Idea: React.FC<{ idea: IdeaRow; studio: StudioController; doc: ComicDoc }> = ({ idea, studio, doc }) => {
  const [done, setDone] = useState<Done | null>(null);
  const [back, setBack] = useState<DocOp[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const fresh = stampsHold(doc, idea.stamps);
  const { plan, usd, price, spoken } = useEdits(studio, doc, !done && fresh ? idea.edits : undefined);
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
      const undo = inverseOps(doc, plan.ops);
      const out = await changeThenDraw(studio, doc, plan.ops, plan.draw, usd, idea.title);
      setNote(DRAW_WORDS[out]);
      if (out !== 'done' && out !== 'gated') return;
      setDone('applied');
      if (!plan.draw.length) setBack(undo);
    });
  const undo = () =>
    run(async () => {
      let saved = true;
      await studio.patch(back!, { label: idea.title, onFailed: () => (saved = false) });
      if (!saved) return setNote('That didn’t save. Try again.');
      setBack(null);
      setDone(null);
    });
  const notNow = () =>
    run(async () => {
      await studio.act({ type: 'note_quiet', key: ideaNoteKey(idea), hash: ideaNoteHash(idea), how: 'snooze' });
      setDone('set_aside');
    });
  const over = done || setAside || !can;
  const status = note || (done === 'applied' ? (back ? 'Done. Free, nothing was drawn.' : 'Done.') : done === 'asked' ? 'Asked. The Director is on it.' : setAside ? 'Set aside. It comes back only if these pages change.' : can ? '' : 'These pages have changed since.');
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
            <PrimaryButton size="sm" busy={busy} disabled={busy || studio.busy} onClick={() => void apply()} aria-label={`Approve, ${spoken}: ${idea.title}`} data-testid="idea-apply">
              Approve · {price}
            </PrimaryButton>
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
        {done === 'applied' && back && (
          <GhostButton size="sm" disabled={busy} onClick={() => void undo()} data-testid="idea-undo">
            <Undo2 className="h-3.5 w-3.5" aria-hidden /> Undo
          </GhostButton>
        )}
        <p role="status" className={cn('m-0 min-w-0 text-[12.5px] leading-snug', MUTED, WRAP_TEXT)}>
          {status || (price ? 'Draws the page again. The drawing you have stays in Versions.' : idea.edits ? 'Free' : 'The Director rewrites it')}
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
