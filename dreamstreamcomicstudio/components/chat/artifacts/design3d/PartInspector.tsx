import React, { useMemo } from 'react';
import { Diff, Eye, EyeOff, Focus, MessageSquare, PencilLine, ScanEye, X } from 'lucide-react';
import { kindWords, materialOf, partColor, type DesignFace, type DesignPart } from '../../../../shared/design3d/spec';
import { massWords, tidyNumber, type SolvedDesign, type SolvedPart } from '../../../../shared/design3d/solve';
import type { CheckLevel } from '../../../../shared/design3d/engines';
import { cn } from '../../../../lib/utils';
import { Button, IconButton } from '../../../ds';
import { CHIP, CHIP_VARIANT, RADIUS_CONTROL, RISE_IN } from '../../studioDesign';
import { lengthWords, massOfAll, massShare, placeOf, shareWords } from './uiModel';
import { LEVEL_WORD, LevelIcon } from './uiLevels';
import { SMALL_ACTION } from './uiRecipes';

// One part, read closely: what it is and what it does, its own sizes by axis, what it is made of and weighs,
// its share of the whole, what it sits on and what sits on it, and what is known about the real part. From
// here the person asks about it or changes it (both fill the chat's message box), zooms to it, shows it alone
// with what is attached to it, or hides it.

export const compose = (text: string) => window.dispatchEvent(new CustomEvent('dreamstream:compose', { detail: { text } }));

/** What a part says about itself, in words. */
const specLines = (p: DesignPart): string[] => {
  const s = p.specs;
  if (!s) return [];
  const out: string[] = [];
  if (s.capacityMah || s.capacityWh) out.push(`Stores ${s.capacityMah ? `${tidyNumber(s.capacityMah)} mAh` : `${tidyNumber(s.capacityWh ?? 0)} Wh`}${s.voltage ? ` at ${tidyNumber(s.voltage)} V` : ''}`);
  else if (s.voltage) out.push(`Runs on ${tidyNumber(s.voltage)} V`);
  if (s.maxCurrentA) out.push(`Gives up to ${tidyNumber(s.maxCurrentA)} A`);
  if (s.powerW) out.push(`Draws ${tidyNumber(s.powerW)} W at full use`);
  else if (s.currentA) out.push(`Draws ${tidyNumber(s.currentA)} A at full use`);
  if (s.duty !== undefined) out.push(`Runs at ${tidyNumber(s.duty * 100)}% of full use normally`);
  if (s.thrustG) out.push(`Pushes up to ${massWords(s.thrustG)}`);
  if (s.heatW) out.push(`Gives off ${tidyNumber(s.heatW)} W of heat`);
  if (s.maxTempC !== undefined) out.push(`Good to ${tidyNumber(s.maxTempC)} °C`);
  if (s.sealed) out.push('Keeps water out');
  return out;
};

const FACE_WORDS: Record<DesignFace, string> = { top: 'On top of', bottom: 'Under', left: 'On the left of', right: 'On the right of', front: 'On the front of', back: 'On the back of' };

const KEY = 'text-[11px] leading-4 text-[var(--ds-muted)]';
const VALUE = 'text-[12px] leading-5 tabular-nums text-[var(--ds-ink)] [overflow-wrap:anywhere]';

const Fact: React.FC<{ label: string; wide?: boolean; children: React.ReactNode }> = ({ label, wide, children }) => (
  <div className={cn('min-w-0', wide && 'col-span-2')}>
    <dt className={KEY}>{label}</dt>
    <dd className={VALUE}>{children}</dd>
  </div>
);

interface PartInspectorProps {
  solved: SolvedDesign;
  solvedPart: SolvedPart;
  /** The design's title, for the words put in the message box. */
  title: string;
  hidden: boolean;
  isolated: boolean;
  /** The live 3D view is there to zoom. */
  canFrame: boolean;
  /** The worst level a check gave this part, when one names it. */
  level?: CheckLevel;
  changed: boolean;
  onHide: () => void;
  onFrame: () => void;
  onIsolate: () => void;
  onClose: () => void;
  onPick: (id: string) => void;
}

export const PartInspector: React.FC<PartInspectorProps> = ({ solved, solvedPart, title, hidden, isolated, canFrame, level, changed, onHide, onFrame, onIsolate, onClose, onPick }) => {
  const p = solvedPart.part;
  const count = solvedPart.instances.length;
  const share = massShare(solved, solvedPart);
  const { whole, on, carries } = useMemo(() => placeOf(solved, solvedPart), [solved, solvedPart]);
  const specs = specLines(p);
  const given = p.specs?.massG !== undefined;
  return (
    // Keyed by part, so the details of a newly picked part rise in.
    <section key={p.id} aria-label={`Part: ${p.name}`} className={cn('min-w-0 border border-[var(--ds-hairline)] bg-[var(--ds-well)] p-3', RADIUS_CONTROL, RISE_IN)}>
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span aria-hidden className="size-3 shrink-0 rounded-full border border-[var(--ds-hairline)]" style={{ background: partColor(p) }} />
          <h4 className="min-w-0 text-[13px] font-semibold leading-5 text-[var(--ds-ink)] [overflow-wrap:anywhere]">{p.name}</h4>
          {count > 1 && <span className={cn(CHIP, CHIP_VARIANT.outline, 'tabular-nums')}>{count} of them</span>}
          {changed && (
            <span className={cn(CHIP, CHIP_VARIANT.filled)}>
              <Diff className="size-3" aria-hidden /> Changed in this version
            </span>
          )}
          {level && level !== 'ok' && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium leading-4 text-[var(--ds-ink)]">
              <LevelIcon level={level} className="size-3.5" /> A check says: {LEVEL_WORD[level].toLowerCase()}
            </span>
          )}
        </div>
        <IconButton label="Close part details" size="sm" onClick={onClose}>
          <X className="size-4" />
        </IconButton>
      </div>
      {p.note && <p className="mt-1.5 text-[12px] leading-5 text-[var(--ds-ink)] [overflow-wrap:anywhere]">{p.note}</p>}

      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5">
        <Fact label="Shape">{kindWords(p.kind)}</Fact>
        <Fact label="Material">{materialOf(p).label}</Fact>
        <div className="col-span-2 min-w-0">
          <dt className={KEY}>Its own size, by axis</dt>
          <dd className={cn(VALUE, 'flex flex-wrap gap-x-3')}>
            {(['X', 'Y', 'Z'] as const).map((axis, i) => (
              <span key={axis}>
                <span aria-hidden className="mr-1 text-[11px] font-medium">
                  {axis}
                </span>
                <span className="sr-only">{axis}: </span>
                {/* A figure and its unit stay on one line. */}
                {lengthWords(solvedPart.size[i]).replace(' ', '\u00a0')}
              </span>
            ))}
          </dd>
        </div>
        <Fact label={count > 1 ? 'Mass, each' : 'Mass'}>
          {given ? massWords(solvedPart.mass) : `about ${massWords(solvedPart.mass)}`}
          <span className="block text-[11px] leading-4 text-[var(--ds-muted)]">{given ? 'the figure given for it' : 'an estimate from its shape and material'}</span>
        </Fact>
        <Fact label={count > 1 ? `Share of the design, all ${count}` : 'Share of the design'}>
          {count > 1 && <>{massWords(massOfAll(solvedPart))}, </>}
          {shareWords(share)}
          <span aria-hidden className="mt-1 block h-1 overflow-hidden rounded-full d3-track">
            <span className="block h-full rounded-full bg-[var(--ds-ink)]" style={{ width: `${(share * 100).toFixed(2)}%` }} />
          </span>
        </Fact>
        {whole && (
          <div className="col-span-2 min-w-0">
            <dt className={KEY}>Part of</dt>
            <dd className={VALUE}>
              {whole.name}
              <span className="block text-[11px] leading-4 text-[var(--ds-muted)]">
                {whole.parts.length} parts, {massWords(whole.mass)} together
              </span>
            </dd>
          </div>
        )}
        <div className="col-span-2 min-w-0">
          <dt className={KEY}>{whole ? 'The whole of it sits on' : 'Sits on'}</dt>
          <dd className={cn(VALUE, 'mt-0.5 flex flex-wrap items-center gap-1.5')}>
            {on ? (
              <>
                <span>{!whole && p.attach?.to === on.part ? FACE_WORDS[p.attach.face] : whole ? 'Mounted on' : 'Part of'}</span>
                <Button size="sm" variant="outline" className={SMALL_ACTION} onClick={() => onPick(on.part)}>
                  {on.name}
                </Button>
              </>
            ) : (
              'Nothing: it is placed on its own'
            )}
          </dd>
        </div>
        <div className="col-span-2 min-w-0">
          <dt className={KEY}>What sits on it</dt>
          <dd className={cn(VALUE, 'mt-0.5 flex flex-wrap items-center gap-1.5')}>
            {carries.length
              ? carries.map((c) => (
                  <Button key={c.part} size="sm" variant="outline" className={SMALL_ACTION} onClick={() => onPick(c.part)}>
                    {c.name}
                  </Button>
                ))
              : 'Nothing'}
          </dd>
        </div>
        {specs.length > 0 && (
          <div className="col-span-2 min-w-0">
            <dt className={KEY}>The real part</dt>
            <dd className={VALUE}>
              <ul className="list-disc pl-4">
                {specs.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </dd>
          </div>
        )}
      </dl>

      <div className="mt-2.5 flex flex-wrap gap-1.5">
        <Button size="sm" variant="secondary" className={SMALL_ACTION} onClick={() => compose(`About the ${p.name} in my 3D design "${title}": `)}>
          <MessageSquare aria-hidden /> Ask about it
        </Button>
        <Button size="sm" variant="secondary" className={SMALL_ACTION} onClick={() => compose(`In my 3D design "${title}", change the ${p.name}: `)}>
          <PencilLine aria-hidden /> Change it
        </Button>
        {canFrame && (
          <Button size="sm" variant="ghost" className={SMALL_ACTION} onClick={onFrame}>
            <Focus aria-hidden /> Zoom to it
          </Button>
        )}
        <Button size="sm" variant="ghost" className={SMALL_ACTION} aria-pressed={isolated} onClick={onIsolate} title={whole ? `Show only the ${whole.name} and what is attached to it` : 'Show only this part and what is attached to it'}>
          <ScanEye aria-hidden /> {isolated ? 'Show the rest' : 'Isolate'}
        </Button>
        <Button size="sm" variant="ghost" className={SMALL_ACTION} onClick={onHide}>
          {hidden ? <Eye aria-hidden /> : <EyeOff aria-hidden />} {hidden ? 'Show it' : 'Hide it'}
        </Button>
      </div>
    </section>
  );
};
