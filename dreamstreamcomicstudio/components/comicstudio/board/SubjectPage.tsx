// One character (or one place): their picture large, and everything known about them beside it, edited in place.
//
// The picture leads because it is what every page is drawn from. The facts are one short line each, and only the ones that
// are filled in: the rest wait as "Add" words, so an unfinished character is not a form of empty boxes. Every field feeds
// the sheet and the page prompts as written; every change is an undoable op, and nothing is redrawn until it is asked for.

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, Sparkles, Trash2, TriangleAlert } from 'lucide-react';
import { CAST_KINDS, castKindOf, castNoun, type AssetRef, type CastKind, type Character, type CharacterLook, type ComicDoc, type Place } from '../../../shared/comic/doc';
import { effectiveRating } from '../../../shared/comic/safety';
import { cardLintOn, lintLook, type LookFinding } from '../../../shared/comic/world/lookLint';
import { FOCUS_RING, TONE_CHIP, WRAP_TEXT } from '../../chat/studioDesign';
import { IconButton } from '../../ds/IconButton';
import { feel } from '../mobile/feedback';
import { capturePointer } from '../mobile/touch/pointerPolicy';
import { RefStrip } from '../refs/RefStrip';
import { sheetHint } from '../refs/refsModel';
import type { StudioController } from '../types';
import { useStudioPrices } from '../usage/useStudioPrices';
import { BoardHead, BoardSplit, Fact, FactList, PageThumbs, artTint, pageRanges } from './boardLayout';
import { CLEAR, estimateOne, hasImage, isBusy, jobModel, renderModelNickname, sheetVisualStatus, studioByok } from './boardModel';
import { castSwipeStep, characterCardId } from './CharacterDetail';
import { useCostFormat } from './costFormat';
import { FrameBadge, ImageFrame, VIEW_MAX_W, VersionsButton, frameSources } from './ImageFrame';
import { Picture } from './Picture';
import { ConfirmStrip, GhostButton, InlineField, PrimaryButton, RenderOverlay, Segmented, cx, useClickGuard } from './ui';

type LookKey = Exclude<keyof CharacterLook, 'summary'>;

const LOOK_FIELDS: { key: LookKey; label: string; placeholder: string; nonHuman?: boolean }[] = [
  { key: 'species', label: 'Species', placeholder: 'mallard duckling', nonHuman: true },
  { key: 'age', label: 'Age', placeholder: '19' },
  { key: 'gender', label: 'Gender', placeholder: 'woman' },
  { key: 'build', label: 'Build', placeholder: 'wiry, 5′4″' },
  { key: 'face', label: 'Face', placeholder: 'sharp jaw, freckles' },
  { key: 'hair', label: 'Hair', placeholder: 'long black braid' },
  { key: 'eyes', label: 'Eyes', placeholder: 'dark brown, hooded' },
  { key: 'skin', label: 'Skin', placeholder: 'warm brown' },
  { key: 'outfit', label: 'Outfit', placeholder: 'mustard kurta, jeans' },
  { key: 'palette', label: 'Colors', placeholder: 'mustard, indigo' },
  { key: 'props', label: 'Props', placeholder: 'canvas satchel' },
  { key: 'markings', label: 'Markings', placeholder: 'white blaze on the chest', nonHuman: true },
  { key: 'marks', label: 'Distinguishing marks', placeholder: 'scar over left eyebrow' }
];

export const KIND_TEXT: Record<CastKind, string> = {
  person: 'Person',
  animal: 'Animal',
  creature: 'Creature',
  robot: 'Robot',
  toy: 'Toy',
  vehicle: 'Vehicle',
  object: 'Object'
};

/** Largest group drawn as one identity (the server's cap; castNoun spells out two to twelve). */
export const CAST_GROUP_MAX = 12;

const LIKENESS: { value: NonNullable<Character['likeness']>; label: string }[] = [
  { value: 'auto', label: 'Their drawn picture, and the main photo if there is room' },
  { value: 'sheet_only', label: 'Their drawn picture only' },
  { value: 'sheet_and_photo', label: 'Their drawn picture and the main photo, always' }
];

/**
 * An extra is described in words until it has a sheet, and a ready sheet is attached on every page it appears on, except
 * an Object's: the page prompt never spends a reference on an extra object (prompts.ts castReferences).
 */
export const extraNote = (kind: CastKind): string =>
  kind === 'object'
    ? 'Extra objects are described in words on pages, never with a picture. Make it Support to use one.'
    : 'Extras are described in words until they have a picture. Once drawn, it is used on every page they are on.';

/**
 * What a change to their looks does (jobs.ts applyPatch, shared/comic/pictureFreshness.ts): the next redraw of their pages
 * draws a lead's or support's picture first. An extra's picture waits for its own button, and the artist's own drawing is
 * never drawn over.
 */
export const changeNote = (c: Pick<Character, 'tier' | 'artSource'>): string =>
  c.tier === 'extra' || c.artSource === 'artwork'
    ? 'Change how they look, and their pages need drawing again. Nothing is drawn until you ask.'
    : 'Change how they look, and the next redraw draws their picture first, then their pages. You see one price before anything is drawn.';

/**
 * The cast details a person can change (kind, group size, photo likeness) as `character` patches. Choosing the default
 * clears the key (null), so the comic and every page's spec hash read as if it had never been set; choosing what is
 * already there sends nothing.
 */
export const castDetailPatch = (c: Character, field: 'kind' | 'count' | 'likeness', raw: string): Partial<Character> | null => {
  if (field === 'kind') {
    const kind = (CAST_KINDS as readonly string[]).includes(raw) ? (raw as CastKind) : null;
    if (!kind || kind === castKindOf(c)) return null;
    return { kind: kind === 'person' ? CLEAR : kind };
  }
  if (field === 'count') {
    const n = Math.floor(Number(raw));
    if (!Number.isFinite(n) || n < 1 || n > CAST_GROUP_MAX) return null;
    const current = typeof c.count === 'number' && c.count > 1 ? Math.floor(c.count) : 1;
    if (n === current) return null;
    return { count: n === 1 ? CLEAR : n };
  }
  const likeness = LIKENESS.find((l) => l.value === raw)?.value;
  if (!likeness || likeness === (c.likeness ?? 'auto')) return null;
  return { likeness: likeness === 'auto' ? CLEAR : likeness };
};

const FactSelect = <T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) => {
  const id = useId();
  return (
    <>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className={cx('-ml-px h-8 w-full min-w-0 truncate rounded-lg border border-transparent bg-transparent px-1.5 text-[13.5px] text-[var(--ds-ink)] hover:border-[var(--ds-hairline)] coarse:h-11 coarse:text-base', FOCUS_RING)}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </>
  );
};

/**
 * The free card check (shared/comic/world/lookLint.ts): where a card contradicts itself, or says something that will
 * change. A warning only: nothing is changed, blocked or spent. Shown while CARD_LINT_STAGE lets this viewer see it.
 */
export const CardCheck: React.FC<{ findings: LookFinding[]; name: string }> = ({ findings, name }) =>
  findings.length ? (
    <div role="note" aria-label={`Card check for ${name}`} data-testid="card-check" className={`min-w-0 rounded-xl border px-3 py-2 ${TONE_CHIP.warning}`}>
      <p className="flex items-center gap-1.5 text-[12px] font-semibold leading-snug">
        <TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden />
        Card check
      </p>
      <ul className="mt-0.5 space-y-0.5">
        {findings.map((f) => (
          <li key={`${f.rule}:${f.field}`} data-rule={f.rule} className={`${WRAP_TEXT} text-[12.5px] leading-snug text-[var(--ds-ink)]`}>
            {f.text}
          </li>
        ))}
      </ul>
    </div>
  ) : null;

/** Which pages someone or somewhere is on. */
export const pagesWith = (doc: ComicDoc, on: (panel: ComicDoc['pages'][number]['panels'][number]) => boolean) => doc.pages.filter((p) => p.panels.some(on));

/** "Pages 1, 2, 4–6", or that there are none yet. */
export const pagesLine = (pages: ComicDoc['pages']): string => (pages.length ? `${pages.length === 1 ? 'Page' : 'Pages'} ${pageRanges(pages.map((p) => p.n))}` : 'Not on a page yet');

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ── The frame both pages share ───────────────────────────────────────────────

export interface SubjectNav {
  index: number;
  total: number;
  onStep(dir: -1 | 1): void;
  onBack(): void;
}

const SubjectTop: React.FC<SubjectNav & { noun: string }> = ({ index, total, onStep, onBack, noun }) => {
  const prev = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  // Reaching an end disables the arrow just pressed: its focus moves to the other one, not to the page.
  const step = (dir: -1 | 1) => {
    const pressed = (dir < 0 ? prev : next).current;
    const had = !!pressed && document.activeElement === pressed;
    onStep(dir);
    if (had && (index + dir <= 0 || index + dir >= total - 1)) (dir < 0 ? next : prev).current?.focus();
  };
  return (
    <div className="flex min-w-0 items-center justify-between gap-2">
      <GhostButton size="sm" onClick={onBack} data-subject-back className="-ml-1 border-transparent bg-transparent pl-1.5">
        <ChevronLeft className="h-4 w-4" aria-hidden /> Cast
      </GhostButton>
      {total > 1 && (
        <div role="group" aria-label={`Other ${noun}s`} className="flex items-center gap-1">
          <IconButton ref={prev} label={`Previous ${noun}`} disabled={index <= 0} onClick={() => step(-1)}>
            <ChevronLeft className="h-4 w-4" />
          </IconButton>
          <span role="status" className="min-w-[3.5rem] text-center text-[12.5px] tabular-nums text-[var(--ds-muted)]">
            {index + 1} of {total}
          </span>
          <IconButton ref={next} label={`Next ${noun}`} disabled={index >= total - 1} onClick={() => step(1)}>
            <ChevronRight className="h-4 w-4" />
          </IconButton>
        </div>
      )}
    </div>
  );
};

/** How wide a picture gets when it may be at most two thirds of the window tall. */
const portraitWidth = (ratio: number): string => `calc(66dvh * ${ratio.toFixed(4)})`;

/** The picture at its own shape, as large as the column allows and never taller than most of the window. */
const Portrait: React.FC<{ ratio: number; swipe?: (dir: -1 | 1) => void; children: React.ReactNode }> = ({ ratio, swipe, children }) => {
  const start = useRef<{ x: number; y: number; pointer: number } | null>(null);
  return (
    <div
      className={cx('min-w-0', swipe && '[touch-action:pan-y_pinch-zoom]')}
      style={{ maxWidth: portraitWidth(ratio) }}
      onPointerDown={(e) => {
        if (!swipe || e.pointerType === 'mouse' || !e.isPrimary || (e.target as Element).closest('button')) return;
        start.current = { x: e.clientX, y: e.clientY, pointer: e.pointerId };
        capturePointer(e.currentTarget, e.pointerId);
      }}
      onPointerUp={(e) => {
        const from = start.current;
        start.current = null;
        if (!from || from.pointer !== e.pointerId) return;
        const dir = castSwipeStep(e.clientX - from.x, e.clientY - from.y);
        if (dir) swipe?.(dir);
      }}
      onPointerCancel={() => {
        start.current = null;
      }}
    >
      {children}
    </div>
  );
};

/** The sheet and the person's own photos: one click shows any of them large. */
const Sources: React.FC<{ studio: StudioController; choices: { label: string; asset: AssetRef }[]; shown: string | undefined; onPick(path: string): void }> = ({ studio, choices, shown, onPick }) =>
  choices.length > 1 ? (
    <div role="group" aria-label="Show large" className="flex min-w-0 flex-wrap gap-2">
      {choices.map(({ label, asset }) => (
        <button
          key={asset.path}
          type="button"
          aria-pressed={asset.path === shown}
          aria-label={label}
          title={label}
          onClick={() => onPick(asset.path)}
          className={cx(
            'relative h-14 w-14 shrink-0 overflow-hidden rounded-lg border bg-[var(--ds-well)]',
            FOCUS_RING,
            asset.path === shown ? 'border-[var(--ds-accent)] ring-1 ring-[var(--ds-accent)]' : 'border-[var(--ds-hairline)] can-hover:hover:border-[var(--ds-muted)]'
          )}
        >
          <Picture asset={asset} urlFor={studio.urlFor} alt="" fit="cover" canRetry={false} />
        </button>
      ))}
    </div>
  ) : null;

const ratioOf = (asset: AssetRef | undefined): number => (asset?.w && asset?.h ? asset.w / asset.h : 1.5);

// ── A character ──────────────────────────────────────────────────────────────

const TIERS = [
  { value: 'lead' as const, label: 'Lead', title: 'Gets a picture of their own, and comes first when a page has room for few' },
  { value: 'support' as const, label: 'Support', title: 'Gets a picture of their own' },
  { value: 'extra' as const, label: 'Extra', title: 'Described in words' }
];

export const CharacterPage: React.FC<{ studio: StudioController; doc: ComicDoc; character: Character } & SubjectNav> = ({ studio, doc, character: c, ...nav }) => {
  const byok = studioByok(studio, doc);
  const cost = useCostFormat(studio.caps);
  const prices = useStudioPrices(studio);
  const rating = effectiveRating(doc, studio.caps?.ratingCeiling).rating;
  const { busyKey, fire } = useClickGuard();
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  const [adding, setAdding] = useState<LookKey[]>([]);
  useEffect(() => {
    setShown(null);
    setAdding([]);
    setConfirmRemove(false);
  }, [c.id]);

  const kind = castKindOf(c);
  const status = sheetVisualStatus(c.sheet);
  const drawn = hasImage(c.sheet);
  const busy = isBusy(c.sheet);
  const price = estimateOne(doc, 'sheet', byok, 1, prices).usd;
  const priceId = `price-sheet-${c.id}`;
  const artwork = c.artSource === 'artwork';
  const renderSheet = () => fire('sheet', () => studio.act({ type: 'render_sheets', characterIds: [c.id], force: true, quotedUsd: price }));
  const set = (patch: Partial<Character>) => void studio.patch([{ op: 'character', id: c.id, patch }]);
  const setLook = (key: keyof CharacterLook, value: string) => set({ look: { [key]: value } as unknown as CharacterLook });
  const setDetail = (field: 'kind' | 'count' | 'likeness', value: string) => {
    const patch = castDetailPatch(c, field, value);
    if (patch) set(patch);
  };
  const group = typeof c.count === 'number' && c.count > 1 ? Math.min(CAST_GROUP_MAX, Math.floor(c.count)) : 1;

  const choices = useMemo(() => {
    const all = [...(c.sheet.asset ? [{ label: 'Drawn picture', asset: c.sheet.asset as AssetRef }] : []), ...c.refs.map((asset, i) => ({ label: `Photo ${i + 1}`, asset: asset as AssetRef }))];
    return all.filter((choice, i) => all.findIndex((other) => other.asset.path === choice.asset.path) === i);
  }, [c.sheet.asset, c.refs]);
  const sheetShown = !shown || shown === c.sheet.asset?.path || !choices.some((x) => x.asset.path === shown);
  const large = sheetShown ? c.sheet.asset : choices.find((x) => x.asset.path === shown)?.asset;
  const src = frameSources(studio.urlFor, large, { maxW: VIEW_MAX_W });

  const pages = pagesWith(doc, (panel) => panel.castIds.includes(c.id));
  const hint = sheetHint(doc, { kind: 'character', id: c.id }, byok, undefined, prices);
  const olderPhotos = !!hint?.changed && !artwork;
  const findings = cardLintOn(studio.caps?.admin) ? lintLook(c) : [];
  const offered = LOOK_FIELDS.filter((f) => !f.nonHuman || kind !== 'person' || !!c.look[f.key]);
  const filled = offered.filter((f) => !!c.look[f.key] || adding.includes(f.key));
  const missing = offered.filter((f) => !filled.includes(f));
  const swipe = (dir: -1 | 1) => {
    if (nav.index + dir < 0 || nav.index + dir >= nav.total) {
      feel('refuse');
      return;
    }
    feel('lift');
    nav.onStep(dir);
  };
  const DrawSheet = drawn || c.tier === 'extra' ? GhostButton : PrimaryButton;

  return (
    <article id={characterCardId(c.id)} aria-label={c.name} data-testid="character-page" className="min-w-0 space-y-4 focus:outline-none">
      <SubjectTop {...nav} noun="character" />
      <BoardSplit
        asideLabel={`About ${c.name}`}
        // The sheet's width whichever picture is shown, so the facts stay where they are while one looks through photos.
        subjectWidth={portraitWidth(ratioOf(c.sheet.asset))}
        below={
          <>
            <section aria-label="Photos" className="min-w-0 space-y-2">
              <BoardHead title="Photos" note={c.refs.length ? undefined : 'Add some to draw a real person, pet or toy.'} />
              <RefStrip studio={studio} owner={{ kind: 'character', id: c.id }} hideSheetHint />
            </section>
            <OnPages studio={studio} doc={doc} pages={pages} />
          </>
        }
        aside={
          <>
            <div className="-mx-2 min-w-0">
              <InlineField label="Name" value={c.name} allowEmpty={false} multiline rows={1} submitOnEnter onCommit={(name) => set({ name })} inputClassName="text-[22px] font-semibold leading-tight tracking-tight" maxLength={80} />
              <InlineField label="Role" value={c.role || ''} placeholder="Role in the story" multiline rows={1} submitOnEnter onCommit={(role) => set({ role })} inputClassName="text-[14px] text-[var(--ds-muted)]" maxLength={200} />
              <div className="mt-2 px-2">
                <Segmented label={`${c.name} tier`} size="xs" value={c.tier} onChange={(tier) => set({ tier })} options={TIERS} />
              </div>
            </div>
            <InlineField
              className="-mx-2"
              label="Look summary"
              multiline
              rows={1}
              value={c.look.summary || ''}
              placeholder="What they look like, in one sentence an artist could draw from"
              onCommit={(v) => setLook('summary', v)}
              inputClassName="text-[15px] leading-relaxed"
            />
            <CardCheck findings={findings} name={c.name} />
            <FactList label="Details">
              {filled.map((f) => (
                <Fact key={f.key} label={f.label}>
                  <InlineField
                    label={f.label}
                    multiline
                    rows={1}
                    submitOnEnter
                    autoFocus={adding[adding.length - 1] === f.key && !c.look[f.key]}
                    value={c.look[f.key] || ''}
                    placeholder={f.placeholder}
                    maxLength={f.nonHuman ? 120 : undefined}
                    onCommit={(v) => setLook(f.key, v)}
                  />
                </Fact>
              ))}
              <Fact label="Personality">
                <InlineField label="Personality" multiline rows={1} value={c.personality || ''} placeholder="How they act" onCommit={(personality) => set({ personality })} />
              </Fact>
              <Fact label="Voice">
                <InlineField label="Voice" multiline rows={1} value={c.voice || ''} placeholder="How they talk" onCommit={(voice) => set({ voice })} />
              </Fact>
              <Fact label="Drawn as">
                <div className="grid grid-cols-2 gap-1" data-testid="cast-details">
                  <FactSelect label="What they are" value={kind} options={CAST_KINDS.map((k) => ({ value: k, label: KIND_TEXT[k] }))} onChange={(v) => setDetail('kind', v)} />
                  <FactSelect
                    label="How many"
                    value={String(group)}
                    options={Array.from({ length: CAST_GROUP_MAX }, (_, i) => ({ value: String(i + 1), label: i ? `A group of ${i + 1}` : 'Just one' }))}
                    onChange={(v) => setDetail('count', v)}
                  />
                </div>
                {group > 1 && <p className="px-2 pb-1 text-[12px] leading-snug text-[var(--ds-muted)]">Drawn as one group: {castNoun(c)}.</p>}
              </Fact>
              {(c.refs.length > 0 || !!c.likeness) && (
                <Fact label="On pages, use">
                  <FactSelect label="Their photo on pages" value={c.likeness ?? 'auto'} options={LIKENESS} onChange={(v) => setDetail('likeness', v)} />
                </Fact>
              )}
            </FactList>
            {missing.length > 0 && (
              <div role="group" aria-label="Add a detail" className="flex min-w-0 flex-wrap items-center gap-1.5 px-0.5">
                {missing.map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setAdding((prev) => [...prev, f.key])}
                    className={cx('tap-target inline-flex h-7 items-center gap-1 rounded-full border border-dashed border-[var(--ds-hairline)] px-2.5 text-[12px] text-[var(--ds-muted)] can-hover:hover:border-solid can-hover:hover:bg-[var(--ds-hover)] can-hover:hover:text-[var(--ds-ink)] coarse:h-11', FOCUS_RING)}
                  >
                    <Plus className="h-3 w-3" aria-hidden /> {f.label}
                  </button>
                ))}
              </div>
            )}
            <p className="px-0.5 text-[12px] leading-snug text-[var(--ds-muted)]">{changeNote(c)}</p>
            {confirmRemove ? (
              <ConfirmStrip
                message={`Remove ${c.name}? They’ll be taken out of every panel they appear in${c.refs.length ? `, and ${c.refs.length === 1 ? 'their reference photo goes' : `their ${c.refs.length} reference photos go`} with them` : ''}.`}
                confirmLabel="Remove"
                onConfirm={() => {
                  setConfirmRemove(false);
                  nav.onBack();
                  void studio.patch([{ op: 'character_remove', id: c.id }], { label: `Remove ${c.name}` });
                }}
                onCancel={() => setConfirmRemove(false)}
                cancelLabel="Keep"
              />
            ) : (
              <GhostButton size="xs" aria-label={`Remove ${c.name}`} onClick={() => setConfirmRemove(true)}>
                <Trash2 className="h-3.5 w-3.5" aria-hidden /> Remove from the cast
              </GhostButton>
            )}
          </>
        }
      >
        <div className="min-w-0 space-y-3">
          <Portrait ratio={ratioOf(large)} swipe={nav.total > 1 ? swipe : undefined}>
            <div style={artTint(doc.style.palette, c.id)}>
              <ImageFrame
                url={src.url}
                heavy={src.heavy}
                asset={sheetShown ? undefined : large}
                render={sheetShown ? c.sheet : undefined}
                aspect={ratioOf(large)}
                alt={sheetShown ? `Picture of ${c.name}` : `${c.name}, ${choices.find((x) => x.asset.path === shown)?.label.toLowerCase()}`}
                tone="paper"
                safety={{ rating, onCheckAgain: sheetShown ? () => void studio.act({ type: 'safety_recheck', target: { kind: 'sheet', id: c.id } }) : undefined, onChangeRating: () => studio.setTab('story') }}
                badges={olderPhotos && sheetShown ? <FrameBadge title="Drawn before your newest photos. It still works.">From older photos</FrameBadge> : undefined}
                placeholder={
                  <div className="grid h-full place-items-center p-6 text-center">
                    <p className="max-w-[34ch] text-[13px] leading-relaxed text-[var(--ds-muted)]">
                      {c.tier === 'extra' ? extraNote(kind) : `No picture yet. It shows ${c.name} from every side, and keeps them the same on every page.`}
                    </p>
                  </div>
                }
                overlay={
                  sheetShown ? (
                    <RenderOverlay
                      status={status}
                      since={c.sheet.updatedAt}
                      render={c.sheet}
                      label={`Picture of ${c.name}`}
                      model={renderModelNickname(doc, busy ? undefined : c.sheet, 'sheet')}
                      typicalSec={jobModel(doc, 'sheet').latencySec}
                      error={c.sheet.error}
                      onRetry={renderSheet}
                      overImage={drawn && !!src.url}
                      staleLabel="The look changed"
                      {...(artwork ? {} : { onRerender: renderSheet })}
                    />
                  ) : undefined
                }
              />
            </div>
          </Portrait>
          <Sources studio={studio} choices={choices} shown={sheetShown ? c.sheet.asset?.path : (shown ?? undefined)} onPick={setShown} />
          {olderPhotos && !busy && (
            <p className="text-[12.5px] leading-snug text-[var(--ds-muted)]" data-testid="older-photos-hint">
              Drawn from older photos. Draw it again to use your new ones.
            </p>
          )}
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
            {artwork ? (
              <span className="text-[12.5px] text-[var(--ds-muted)]">Drawn by the artist, and used exactly as drawn.</span>
            ) : (
              <>
                <DrawSheet size="sm" busy={busyKey === 'sheet'} disabled={busy} onClick={renderSheet} aria-describedby={priceId}>
                  <Sparkles className="h-3.5 w-3.5" aria-hidden /> {drawn ? 'Draw again' : 'Draw the picture'}
                </DrawSheet>
                <span id={priceId} className="text-[12px] tabular-nums text-[var(--ds-muted)]">
                  {cost.quote(price)}
                </span>
              </>
            )}
            <VersionsButton studio={studio} target={{ kind: 'sheet', id: c.id }} label={`Picture of ${c.name}`} className="ml-auto" />
          </div>
        </div>
      </BoardSplit>
    </article>
  );
};

const OnPages: React.FC<{ studio: StudioController; doc: ComicDoc; pages: ComicDoc['pages']; large?: boolean }> = ({ studio, doc, pages, large }) => (
  <section aria-label="On these pages" className="min-w-0 space-y-2">
    <BoardHead title={pages.length ? `On ${plural(pages.length, 'page')}` : 'Not on a page yet'} />
    {pages.length > 0 && <PageThumbs doc={doc} pages={pages} studio={studio} min={large ? 'clamp(80px, 10cqw, 130px)' : 76} label="Pages" />}
  </section>
);

// ── A place ──────────────────────────────────────────────────────────────────

/** The id of a place's page or card. */
export const placeCardId = (id: string) => `cast-place-${id}`;

export const PlacePage: React.FC<{ studio: StudioController; doc: ComicDoc; place: Place } & SubjectNav> = ({ studio, doc, place: p, ...nav }) => {
  const byok = studioByok(studio, doc);
  const cost = useCostFormat(studio.caps);
  const prices = useStudioPrices(studio);
  const rating = effectiveRating(doc, studio.caps?.ratingCeiling).rating;
  const { busyKey, fire } = useClickGuard();
  const [confirmRemove, setConfirmRemove] = useState(false);
  useEffect(() => setConfirmRemove(false), [p.id]);
  const status = sheetVisualStatus(p.sheet);
  const drawn = hasImage(p.sheet);
  const busy = isBusy(p.sheet);
  const price = estimateOne(doc, 'place', byok, 1, prices).usd;
  const priceId = `price-place-${p.id}`;
  const src = frameSources(studio.urlFor, p.sheet.asset, { maxW: VIEW_MAX_W });
  const set = (patch: Partial<Place>) => void studio.patch([{ op: 'place', id: p.id, patch }]);
  const renderSheet = () => fire('sheet', () => studio.act({ type: 'render_sheets', characterIds: [p.id], force: true, quotedUsd: price }));
  const pages = pagesWith(doc, (panel) => panel.placeId === p.id);
  return (
    <article id={placeCardId(p.id)} aria-label={p.name} data-testid="place-page" className="min-w-0 space-y-4 focus:outline-none">
      <SubjectTop {...nav} noun="place" />
      <BoardSplit
        asideLabel={`About ${p.name}`}
        subjectWidth={portraitWidth(ratioOf(p.sheet.asset))}
        aside={
          <>
            <div className="-mx-2 min-w-0">
              <InlineField label="Place name" value={p.name} allowEmpty={false} multiline rows={1} submitOnEnter maxLength={80} onCommit={(name) => set({ name })} inputClassName="text-[22px] font-semibold leading-tight tracking-tight" />
              <InlineField label="Look" multiline rows={2} value={p.look} placeholder="Buildings, props, light, colors" onCommit={(look) => set({ look })} inputClassName="text-[15px] leading-relaxed" />
            </div>
            <OnPages studio={studio} doc={doc} pages={pages} large />
            <section aria-label="Photos" className="min-w-0 space-y-2">
              <BoardHead title="Photos" />
              <RefStrip studio={studio} owner={{ kind: 'place', id: p.id }} />
            </section>
            {confirmRemove ? (
              <ConfirmStrip
                message={`Remove ${p.name}? Panels set there will have no location${p.refs.length ? `, and its ${plural(p.refs.length, 'reference photo')} go with it` : ''}.`}
                confirmLabel="Remove"
                onConfirm={() => {
                  setConfirmRemove(false);
                  nav.onBack();
                  void studio.patch([{ op: 'place_remove', id: p.id }], { label: `Remove ${p.name}` });
                }}
                onCancel={() => setConfirmRemove(false)}
                cancelLabel="Keep"
              />
            ) : (
              <GhostButton size="xs" aria-label={`Remove ${p.name}`} onClick={() => setConfirmRemove(true)}>
                <Trash2 className="h-3.5 w-3.5" aria-hidden /> Remove this place
              </GhostButton>
            )}
          </>
        }
      >
        <div className="min-w-0 space-y-3">
          <Portrait ratio={ratioOf(p.sheet.asset)}>
            <div style={artTint(doc.style.palette, p.id)}>
              <ImageFrame
                url={src.url}
                heavy={src.heavy}
                render={p.sheet}
                aspect={ratioOf(p.sheet.asset)}
                alt={`Picture of ${p.name}`}
                safety={{ rating, onCheckAgain: () => void studio.act({ type: 'safety_recheck', target: { kind: 'place', id: p.id } }), onChangeRating: () => studio.setTab('story') }}
                placeholder={
                  <div className="grid h-full place-items-center p-6 text-center">
                    <p className="max-w-[34ch] text-[13px] leading-relaxed text-[var(--ds-muted)]">No picture yet. Draw one to keep this place the same on every page set here.</p>
                  </div>
                }
                overlay={
                  <RenderOverlay
                    status={status}
                    since={p.sheet.updatedAt}
                    render={p.sheet}
                    label={`Picture of ${p.name}`}
                    model={jobModel(doc, 'place').nickname}
                    error={p.sheet.error}
                    onRetry={renderSheet}
                    overImage={drawn && !!src.url}
                    staleLabel="The look changed"
                  />
                }
              />
            </div>
          </Portrait>
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
            <GhostButton size="sm" busy={busyKey === 'sheet'} disabled={busy} onClick={renderSheet} aria-describedby={priceId}>
              <Sparkles className="h-3.5 w-3.5" aria-hidden /> {drawn ? 'Draw again' : 'Draw this place'}
            </GhostButton>
            <span id={priceId} className="text-[12px] tabular-nums text-[var(--ds-muted)]">
              {cost.quote(price)}
            </span>
            <VersionsButton studio={studio} target={{ kind: 'place', id: p.id }} label={`Picture of ${p.name}`} className="ml-auto" />
          </div>
        </div>
      </BoardSplit>
    </article>
  );
};
