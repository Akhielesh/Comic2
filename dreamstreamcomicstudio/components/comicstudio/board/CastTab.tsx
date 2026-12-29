// Cast: a wall of the people, animals and things in the comic, then its places. Pictures first; each card is one name and
// two quiet lines (who they are, which pages they are on) and opens that character's own page, where every fact is edited
// (SubjectPage.tsx). A card says something about its drawing only when there is something to say: not drawn, drawing,
// failed, out of date.

import React, { useLayoutEffect, useRef } from 'react';
import { Bot, Box, Car, Ghost, PawPrint, Plus, Sparkles, ToyBrick, User } from 'lucide-react';
import { castKindOf, isCompanion, newId, type CastKind, type Character, type ComicDoc, type Place } from '../../../shared/comic/doc';
import { effectiveRating, safetyStatusOf, type ContentRating } from '../../../shared/comic/safety';
import { ART_PLACEHOLDER } from '../../chat/studioDesign';
import { useBackLayer } from '../mobile/backStack';
import type { StudioController } from '../types';
import { sheetHint } from '../refs/refsModel';
import { useStudioPrices } from '../usage/useStudioPrices';
import { BoardHead, BoardPage, PictureCard, PictureWall, artTint } from './boardLayout';
import { estimateOne, hasImage, initials, isBusy, jobModel, plural, renderModelNickname, sheetVisualStatus, studioByok } from './boardModel';
import { characterCardId } from './CharacterDetail';
import { useCostFormat, type CostFormat } from './costFormat';
import { EmptyIllustration, FrameBadge, ImageFrame, frameSources } from './ImageFrame';
import { closeSubject, openSubject, useOpenSubject, type BoardSubject } from './openSubject';
import { CharacterPage, KIND_TEXT, PlacePage, pagesLine, pagesWith, placeCardId } from './SubjectPage';
import { EmptyHint, GhostButton, RenderOverlay, StatusChip, cx, drawButtonFor, useClickGuard } from './ui';

const SHEET_ASPECT = '3 / 2';
/** The narrowest a sheet still reads as a person. */
const SHEET_MIN_PX = 290;
const PLACE_MIN_PX = 230;

const TIER_TEXT: Record<Character['tier'], string> = { lead: 'Lead', support: 'Support', extra: 'Extra' };

const KIND_ICON: Record<CastKind, React.ComponentType<{ className?: string }>> = { person: User, animal: PawPrint, creature: Ghost, robot: Bot, toy: ToyBrick, vehicle: Car, object: Box };

/** Someone not drawn yet: their initials on the comic's own colour, never a stand-in picture. */
const Undrawn: React.FC<{ name: string; kind: CastKind; note?: string }> = ({ name, kind, note }) => {
  const Icon = KIND_ICON[kind];
  return (
    <div className={cx('flex h-full flex-col items-center justify-center gap-2 p-4 text-center', ART_PLACEHOLDER)}>
      <span aria-hidden className="text-[34px] font-semibold leading-none tracking-tight text-[var(--ds-ink)] opacity-70 [&_svg]:h-9 [&_svg]:w-9">
        {kind === 'person' ? initials(name) : <Icon />}
      </span>
      {note && <span className="max-w-[32ch] text-[12px] leading-snug text-[var(--ds-muted)]">{note}</span>}
    </div>
  );
};

/** What they are, when it is not simply one person: "Animal companion · Tawny owl · group of 3". */
export const CastKindLine: React.FC<{ character: Character }> = ({ character: c }) => {
  const kind = castKindOf(c);
  const count = typeof c.count === 'number' && c.count > 1 ? Math.floor(c.count) : 1;
  if (kind === 'person' && count === 1) return null;
  const text = [`${KIND_TEXT[kind]}${isCompanion(c) ? ' companion' : ''}`, c.look.species, count > 1 ? `group of ${count}` : ''].filter(Boolean).join(' · ');
  return (
    <p className="truncate" title={text} data-testid="cast-kind">
      {text}
    </p>
  );
};

interface CardProps {
  studio: StudioController;
  doc: ComicDoc;
  byok: boolean;
  cost: CostFormat;
  rating: ContentRating;
  open(subject: BoardSubject): void;
}

export const CharacterCard: React.FC<CardProps & { character: Character }> = ({ studio, doc, character: c, byok, cost, rating, open }) => {
  const prices = useStudioPrices(studio);
  const { busyKey, fire } = useClickGuard();
  const kind = castKindOf(c);
  const status = sheetVisualStatus(c.sheet);
  const drawn = hasImage(c.sheet);
  const src = frameSources(studio.urlFor, c.sheet.asset);
  const busy = isBusy(c.sheet);
  const price = estimateOne(doc, 'sheet', byok, 1, prices).usd;
  const priceId = `price-card-${c.id}`;
  const artwork = c.artSource === 'artwork';
  const renderSheet = () => fire('sheet', () => studio.act({ type: 'render_sheets', characterIds: [c.id], force: true, quotedUsd: price }));
  const olderPhotos = !artwork && !!sheetHint(doc, { kind: 'character', id: c.id }, byok, undefined, prices)?.changed;
  const verdict = c.sheet.asset ? safetyStatusOf(c.sheet.asset.safety, rating) : 'pass';
  return (
    <PictureCard
      id={characterCardId(c.id)}
      label={c.name}
      data-testid="character-card"
      data-kind={kind}
      title={c.name}
      openLabel={`Open ${c.name}`}
      onOpen={() => open({ kind: 'character', id: c.id })}
      wholeCard={verdict !== 'over_rating' && verdict !== 'blocked'}
      mark={status !== 'ready' && status !== 'planned' ? <StatusChip status={status} /> : undefined}
      lines={
        <>
          <p className="line-clamp-2">
            {TIER_TEXT[c.tier]}
            {c.role && (
              <>
                {' · '}
                <span data-user-content>{c.role}</span>
              </>
            )}
          </p>
          <CastKindLine character={c} />
          <p>{pagesLine(pagesWith(doc, (panel) => panel.castIds.includes(c.id)))}</p>
        </>
      }
      picture={
        <div style={artTint(doc.style.palette, c.id)}>
          <ImageFrame
            url={src.url}
            heavy={src.heavy}
            aspect={SHEET_ASPECT}
            alt={`${c.name} model sheet`}
            render={c.sheet}
            tone="paper"
            safety={{ rating, onCheckAgain: () => void studio.act({ type: 'safety_recheck', target: { kind: 'sheet', id: c.id } }), onChangeRating: () => studio.setTab('story') }}
            badges={olderPhotos ? <FrameBadge title="Drawn before your newest photos. It still works.">From older photos</FrameBadge> : undefined}
            placeholder={<Undrawn name={c.name} kind={kind} note={c.tier === 'extra' ? 'Described in words' : undefined} />}
            overlay={
              <RenderOverlay
                status={status}
                since={c.sheet.updatedAt}
                render={c.sheet}
                label={`${c.name} sheet`}
                model={renderModelNickname(doc, busy ? undefined : c.sheet, 'sheet')}
                typicalSec={jobModel(doc, 'sheet').latencySec}
                error={c.sheet.error}
                onRetry={renderSheet}
                overImage={drawn && !!src.url}
                staleLabel="The look changed"
                still
                compact
              />
            }
          />
        </div>
      }
      action={
        !drawn && !busy && status !== 'failed' && c.tier !== 'extra' && !artwork ? (
          <>
            <GhostButton size="xs" busy={busyKey === 'sheet'} onClick={renderSheet} aria-label={`Draw sheet for ${c.name}`} aria-describedby={priceId}>
              <Sparkles className="h-3 w-3" aria-hidden /> Draw sheet
            </GhostButton>
            <span id={priceId} className="text-[11.5px] tabular-nums text-[var(--ds-muted)]">
              {cost.quote(price)}
            </span>
          </>
        ) : undefined
      }
    />
  );
};

export const PlaceCard: React.FC<CardProps & { place: Place }> = ({ studio, doc, place: p, byok, cost, rating, open }) => {
  const prices = useStudioPrices(studio);
  const { busyKey, fire } = useClickGuard();
  const drawn = hasImage(p.sheet);
  const busy = isBusy(p.sheet);
  const status = sheetVisualStatus(p.sheet);
  const src = frameSources(studio.urlFor, p.sheet.asset);
  const price = estimateOne(doc, 'place', byok, 1, prices).usd;
  const priceId = `price-place-card-${p.id}`;
  const renderSheet = () => fire('sheet', () => studio.act({ type: 'render_sheets', characterIds: [p.id], force: true, quotedUsd: price }));
  const verdict = p.sheet.asset ? safetyStatusOf(p.sheet.asset.safety, rating) : 'pass';
  return (
    <PictureCard
      id={placeCardId(p.id)}
      label={p.name}
      data-testid="place-card"
      title={p.name}
      openLabel={`Open ${p.name}`}
      onOpen={() => open({ kind: 'place', id: p.id })}
      wholeCard={verdict !== 'over_rating' && verdict !== 'blocked'}
      mark={status !== 'ready' && status !== 'planned' ? <StatusChip status={status} /> : undefined}
      lines={<p>{pagesLine(pagesWith(doc, (panel) => panel.placeId === p.id))}</p>}
      picture={
        <div style={artTint(doc.style.palette, p.id)}>
          <ImageFrame
            url={src.url}
            heavy={src.heavy}
            aspect={SHEET_ASPECT}
            alt={`${p.name} location sheet`}
            render={p.sheet}
            safety={{ rating, onCheckAgain: () => void studio.act({ type: 'safety_recheck', target: { kind: 'place', id: p.id } }), onChangeRating: () => studio.setTab('story') }}
            placeholder={
              <div className={cx('grid h-full place-items-center p-4 text-center', ART_PLACEHOLDER)}>
                <p className="line-clamp-4 max-w-[36ch] text-[12.5px] leading-relaxed text-[var(--ds-muted)]" data-user-content={p.look ? true : undefined}>
                  {p.look || 'Not drawn. Pages set here follow its words.'}
                </p>
              </div>
            }
            overlay={
              <RenderOverlay
                status={status}
                since={p.sheet.updatedAt}
                render={p.sheet}
                label={`${p.name} sheet`}
                model={jobModel(doc, 'place').nickname}
                error={p.sheet.error}
                onRetry={renderSheet}
                overImage={drawn && !!src.url}
                staleLabel="The look changed"
                still
                compact
              />
            }
          />
        </div>
      }
      action={
        !drawn && !busy && status !== 'failed' ? (
          <>
            <GhostButton size="xs" busy={busyKey === 'sheet'} onClick={renderSheet} aria-label={`Draw it: ${p.name}`} aria-describedby={priceId}>
              <Sparkles className="h-3 w-3" aria-hidden /> Draw it
            </GhostButton>
            <span id={priceId} className="text-[11.5px] tabular-nums text-[var(--ds-muted)]">
              {cost.quote(price)}
            </span>
          </>
        ) : undefined
      }
    />
  );
};

const TIER_ORDER = { lead: 0, support: 1, extra: 2 } as const;

/** The board's scroller (BoardPane): a page opens at its top, and going back returns to where the wall was. */
const scroller = (): HTMLElement | null => document.getElementById('board-panel');

export const CastTab: React.FC<{ studio: StudioController; doc: ComicDoc }> = ({ studio, doc }) => {
  // Who pays is the server's answer (caps.byok): every draw button binds the price it shows.
  const byok = studioByok(studio, doc);
  const cost = useCostFormat(studio.caps);
  const prices = useStudioPrices(studio);
  const rating = effectiveRating(doc, studio.caps?.ratingCeiling).rating;
  const { busyKey, fire } = useClickGuard(3000);
  const cast = [...doc.cast].sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier]);

  const subject = useOpenSubject();
  const list: { id: string }[] = subject?.kind === 'place' ? doc.places : cast;
  const index = subject ? list.findIndex((x) => x.id === subject.id) : -1;
  const shown: BoardSubject | null = subject && index >= 0 ? subject : null;
  useBackLayer(!!shown, closeSubject, 'cast-subject', 'route');

  const wallTop = useRef(0);
  const open = (next: BoardSubject) => {
    wallTop.current = scroller()?.scrollTop ?? 0;
    openSubject(next);
  };
  const last = useRef<BoardSubject | null>(null);
  const shownKey = shown ? `${shown.kind}:${shown.id}` : '';
  useLayoutEffect(() => {
    const panel = scroller();
    const before = last.current;
    last.current = shown;
    if (shown) {
      if (panel) panel.scrollTop = 0;
      // Only when the person was here: a page opened from the chat leaves their focus where it is.
      const active = document.activeElement;
      if (!before && (!active || active === document.body)) panel?.querySelector<HTMLElement>('[data-subject-back]')?.focus({ preventScroll: true });
    } else if (before) {
      if (panel) panel.scrollTop = wallTop.current;
      document
        .getElementById(before.kind === 'place' ? placeCardId(before.id) : characterCardId(before.id))
        ?.querySelector<HTMLElement>('button')
        ?.focus({ preventScroll: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by which one is open
  }, [shownKey]);

  if (shown) {
    const nav = {
      index,
      total: list.length,
      onBack: closeSubject,
      onStep: (dir: -1 | 1) => {
        const next = list[index + dir];
        if (next) openSubject({ kind: shown.kind, id: next.id });
      }
    };
    const character = shown.kind === 'character' ? doc.cast.find((c) => c.id === shown.id) : undefined;
    const place = shown.kind === 'place' ? doc.places.find((p) => p.id === shown.id) : undefined;
    return (
      <BoardPage label="Cast">
        {character && <CharacterPage studio={studio} doc={doc} character={character} {...nav} />}
        {place && <PlacePage studio={studio} doc={doc} place={place} {...nav} />}
      </BoardPage>
    );
  }

  const missing = doc.cast.filter((c) => c.tier !== 'extra' && c.sheet.status !== 'ready' && !isBusy(c.sheet));
  const missingPrice = estimateOne(doc, 'sheet', byok, missing.length, prices).usd;
  // A ghost while an approval is open: its Approve is the screen's one primary action.
  const DrawAll = drawButtonFor(doc);
  const addCharacter = () => {
    const id = newId('ch');
    void studio.patch([{ op: 'character', id, patch: { name: `New character ${doc.cast.length + 1}`, tier: 'support', look: { summary: '' } } }]);
    open({ kind: 'character', id });
  };
  const addPlace = () => {
    const id = newId('pl');
    void studio.patch([{ op: 'place', id, patch: { name: `New place ${doc.places.length + 1}`, look: '' } }]);
    open({ kind: 'place', id });
  };
  const card = { studio, doc, byok, cost, rating, open };

  return (
    <BoardPage label="Cast" className="space-y-9">
      <section aria-labelledby="cast-title" className="space-y-4">
        <BoardHead id="cast-title" title="Cast" note={doc.cast.length ? String(doc.cast.length) : undefined}>
          {missing.length > 1 && (
            <>
              <span id="cast-missing-price" className="text-[12px] tabular-nums text-[var(--ds-muted)]">
                {cost.quote(missingPrice)}
              </span>
              <DrawAll
                size="sm"
                busy={busyKey === 'all'}
                aria-describedby="cast-missing-price"
                title={missing.map((c) => c.name).join(', ')}
                onClick={() => fire('all', () => studio.act({ type: 'render_sheets', characterIds: missing.map((c) => c.id), quotedUsd: missingPrice }))}
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden /> Draw {plural(missing.length, 'sheet')}
              </DrawAll>
            </>
          )}
          <GhostButton size="sm" onClick={addCharacter} aria-label="Add a character">
            <Plus className="h-3.5 w-3.5" aria-hidden /> Add
          </GhostButton>
        </BoardHead>
        {cast.length ? (
          <PictureWall min={SHEET_MIN_PX} balance>
            {cast.map((c) => (
              <CharacterCard key={c.id} character={c} {...card} />
            ))}
          </PictureWall>
        ) : (
          <EmptyHint icon={<EmptyIllustration variant="cast" />} title="No characters yet">
            Tell the chat who is in it: people, pets, robots, a flock of ducklings. You can add photos of real people too. Each one gets a sheet that keeps
            them the same on every page.
          </EmptyHint>
        )}
      </section>

      {(doc.places.length > 0 || doc.cast.length > 0) && (
        <section aria-labelledby="places-title" className="space-y-4">
          <BoardHead id="places-title" title="Places" note={doc.places.length ? String(doc.places.length) : 'A place you come back to looks the same each time once it is here.'}>
            <GhostButton size="sm" onClick={addPlace} aria-label="Add a place">
              <Plus className="h-3.5 w-3.5" aria-hidden /> Add
            </GhostButton>
          </BoardHead>
          {doc.places.length > 0 && (
            <PictureWall min={PLACE_MIN_PX} balance>
              {doc.places.map((p) => (
                <PlaceCard key={p.id} place={p} {...card} />
              ))}
            </PictureWall>
          )}
        </section>
      )}
    </BoardPage>
  );
};
