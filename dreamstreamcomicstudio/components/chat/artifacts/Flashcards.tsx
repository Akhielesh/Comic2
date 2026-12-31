import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Flashcard, FlashcardsArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { downloadTextFile } from '../../../services/chatUtils';
import { speak, useHasVoice, useSpeechVoices, voiceFor } from '../../../services/speech';
import { deckIdFor, loadProgress, saveProgress, type CardMemory } from '../../../services/studyProgress';
import { Button } from '../../ds/Button';
import { IconButton } from '../../ds/IconButton';
import { Input } from '../../ds/Input';
import { Segmented } from '../../ds/Segmented';
import { Icon } from '../../icons';
import { CHART_SEQ_BG, FADE_IN, FOCUS_RING, HOVER_ROW, RADIUS_CONTROL, STATUS_INK, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_FIGURE, WIDGET_FIGURE_LG, WIDGET_LABEL, WIDGET_LEAD, WIDGET_VALUE } from '../studioDesign';
import { Expandable, Glance, GlanceMeta, GlanceStrip, Surface, SurfaceBody, useCardFrame, useCompact, useWidgetView, type GlanceStop } from './kit';
import { AskButton, CardHead, KeyHints, RichLine, WordButton } from './learn/parts';
import { GRADES, WELL_KNOWN, answered, asksOf, dayKey, dayStart, daysUntil, deckFile, levelsOf, memoryOf, planOf, typedAnswer, whenBack, type Ask, type Grade, type Side, type Typed } from './learn/schedule';
import { useNow } from './liveWords';
import './learn/learn.css';

// A deck that brings each card back when it is due (learn/schedule.ts has the rules).
//  - compact: the card that is next, turned and marked in place; when nothing is due, when the next one comes back.
//  - detailed: the same with a card to turn or swipe, either side first, typed answers, the device's voice for a
//    language deck, the days behind and ahead on one strip, and every card with its next day.
// What is remembered stays in this browser (services/studyProgress.ts), under the deck's own words.

interface Study {
  memory: Record<string, CardMemory>;
  days: Record<string, [number, number]>;
  /** The card being asked. Null picks the next one. */
  at: string | null;
  open: boolean;
  typed: string;
  /** Goes on with cards that are not due yet. */
  ahead: boolean;
}
interface How {
  side: Side;
  type: boolean;
  aloud: boolean;
}
const HOW_KEY = 'ds.flashcards.how.v1';
const readHow = (): How => {
  try {
    const h = JSON.parse(window.localStorage.getItem(HOW_KEY) ?? '{}') as Partial<How>;
    return { side: h.side === 'back' || h.side === 'both' ? h.side : 'front', type: h.type === true, aloud: h.aloud === true };
  } catch {
    return { side: 'front', type: false, aloud: false };
  }
};
const GRADE_WORDS: Record<Grade, string> = { again: 'Again', hard: 'Hard', good: 'Good', easy: 'Easy' };
const TYPED_WORDS: Record<Typed, string> = { right: 'Right.', accent: 'Right, but look at the accents.', close: 'Almost: one letter is different.', wrong: 'Not this time.' };
/** The grade a typed answer points at. The person still presses it. */
const TYPED_GRADE: Record<Typed, Grade> = { right: 'good', accent: 'good', close: 'hard', wrong: 'again' };
const few = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

const langName = (tag: string | undefined): string | null => {
  try {
    const name = tag ? new Intl.DisplayNames(undefined, { type: 'language' }).of(tag.split('-')[0]) : undefined;
    return name && name !== tag ? name : null;
  } catch {
    return null;
  }
};

/** Reads one side of a card with a voice of this device. Nothing where there is no voice for the language. */
const Speaker: React.FC<{ text: string; lang?: string; auto?: boolean }> = ({ text, lang, auto = false }) => {
  const has = useHasVoice(lang);
  const voices = useSpeechVoices();
  const [on, setOn] = useState(false);
  const say = useCallback(() => {
    if (!lang) return;
    setOn(true);
    speak([{ text: text.replace(/\([^)]*\)/g, ' '), lang, voice: voiceFor(voices, lang), rate: 0.9 }], { onDone: () => setOn(false) });
  }, [text, lang, voices]);
  const latest = useRef(say);
  latest.current = say;
  useEffect(() => {
    if (auto && has) latest.current();
  }, [auto, has, text]);
  if (!has) return null;
  return (
    <IconButton label="Hear it" size="sm" onClick={(e) => { e.stopPropagation(); say(); }}>
      <Icon name="volume" size={18} motion={on ? 'working' : 'hover'} />
    </IconButton>
  );
};

/** The days behind and the days ahead on one strip: what was done, and what comes back. */
const dayStops = (days: Study['days'], memory: Study['memory'], keys: ReadonlySet<string>, now: number): GlanceStop[] =>
  Array.from({ length: 14 }, (_, i) => {
    const add = i - 6;
    const at = dayStart(now, add);
    const d = new Date(at);
    const name = d.toLocaleDateString(undefined, { weekday: 'long' });
    const label = add === 0 ? 'Today' : d.toLocaleDateString(undefined, { weekday: 'short' });
    if (add < 0) {
      const [seen, right] = days[dayKey(at)] ?? [0, 0];
      return { id: `d${add}`, label, value: seen || null, quiet: true, detail: seen ? `${add === -1 ? 'Yesterday' : name}: ${few(seen, 'answer')}, ${right} of them right.` : `${add === -1 ? 'Yesterday' : name}: nothing studied.` };
    }
    const due = Object.entries(memory).filter(([k, m]) => keys.has(k) && (add === 0 ? daysUntil(m.due, now) <= 0 : daysUntil(m.due, now) === add)).length;
    return { id: `d${add}`, label, value: due || (add === 0 ? 0 : null), strong: add === 0, detail: `${add === 0 ? 'Today' : add === 1 ? 'Tomorrow' : name}: ${due ? `${few(due, 'card')} to go over.` : 'nothing comes back.'}` };
  });

export const Flashcards: React.FC<{ data: FlashcardsArtifact }> = ({ data }) => {
  const cards = useMemo(() => (Array.isArray(data?.cards) ? data.cards.filter((c) => c && c.front && c.back) : []), [data]);
  return cards.length ? <Deck data={data} cards={cards} /> : null;
};

const Deck: React.FC<{ data: FlashcardsArtifact; cards: Flashcard[] }> = ({ data, cards }) => {
  const compact = useCompact();
  const { showAll } = useCardFrame();
  const now = useNow(30_000);
  const deckId = useMemo(() => deckIdFor(cards, data.title), [cards, data.title]);
  const [study, setStudy] = useWidgetView<Study>('deck', useMemo(() => {
    const kept = loadProgress(deckId);
    return { memory: memoryOf(kept), days: kept?.days ?? {}, at: null, open: false, typed: '', ahead: false };
  }, [deckId]));
  const [how, setHowState] = useWidgetView<How>('how', useMemo(readHow, []));
  const [undo, setUndo] = useState<Study | null>(null);
  const [slide, setSlide] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; id: number } | null>(null);

  const asks = useMemo(() => asksOf(cards.length, how.side), [cards.length, how.side]);
  const plan = planOf(asks, study.memory, now);
  // A card that is due within twenty minutes is asked now rather than leaving someone to wait for it.
  const soon = asks.filter((a) => study.memory[a.key]?.every === 0 && study.memory[a.key].due > now && study.memory[a.key].due - now < 20 * 60_000).sort((a, b) => study.memory[a.key].due - study.memory[b.key].due);
  const ahead = study.ahead ? [...asks].sort((a, b) => (study.memory[a.key]?.due ?? 0) - (study.memory[b.key]?.due ?? 0)) : [];
  const queue = plan.now.length ? plan.now : soon.length ? soon : ahead;
  const current: Ask | null = asks.find((a) => a.key === study.at) ?? queue[0] ?? null;
  const keys = useMemo(() => new Set(asks.map((a) => a.key)), [asks]);

  const setHow = (change: Partial<How>) => {
    const next = { ...how, ...change };
    setHowState(next);
    setStudy((s) => ({ ...s, at: null, open: false, typed: '' }));
    try {
      window.localStorage.setItem(HOW_KEY, JSON.stringify(next));
    } catch {
      // The way of asking is kept only as long as the page.
    }
  };
  const keep = (next: Study) => {
    setStudy(next);
    const by = (test: (m: CardMemory) => boolean) => Object.entries(next.memory).filter(([k, m]) => /^\d+$/.test(k) && test(m)).map(([k]) => Number(k));
    saveProgress(deckId, { known: by((m) => m.every > 0), review: by((m) => m.every === 0), updatedAt: Date.now(), cards: next.memory, days: next.days });
  };
  const turn = () => current && !study.open && setStudy((s) => ({ ...s, at: current.key, open: true }));
  const grade = (g: Grade) => {
    if (!current || !study.open) return;
    const at = Date.now();
    const memory = { ...study.memory, [current.key]: answered(study.memory[current.key], g, at) };
    const [seen, right] = study.days[dayKey(at)] ?? [0, 0];
    // The next one is never the same card again while there is another to ask.
    const after = planOf(asks, memory, at).now.filter((a) => a.key !== current.key)[0];
    const wait = study.ahead && !after ? ahead.filter((a) => a.key !== current.key)[0] : undefined;
    setUndo(null);
    keep({ ...study, memory, days: { ...study.days, [dayKey(at)]: [seen + 1, right + (g === 'again' ? 0 : 1)] }, at: (after ?? wait)?.key ?? null, open: false, typed: '' });
    requestAnimationFrame(() => {
      if (root.current?.contains(document.activeElement) || document.activeElement === document.body) root.current?.querySelector<HTMLElement>('[data-deck-next]')?.focus({ preventScroll: true });
    });
  };
  const again = () => {
    setUndo(study);
    keep({ memory: {}, days: study.days, at: null, open: false, typed: '', ahead: false });
  };

  const card = current ? cards[current.index] : null;
  const [asked, answer] = card ? (current!.back ? [card.back, card.front] : [card.front, card.back]) : ['', ''];
  const [askedLang, answerLang] = current?.back ? [data.backLang, data.frontLang] : [data.frontLang, data.backLang];
  const result = study.open && how.type ? typedAnswer(study.typed, answer, card?.also && !current?.back ? card.also : []) : null;
  const suggested = result ? TYPED_GRADE[result] : null;
  const left = plan.now.length;
  const waiting = [plan.due ? `${plan.due} to go over` : '', plan.fresh ? `${plan.fresh} new` : ''].filter(Boolean).join(', ');
  const doneSay = (() => {
    if (plan.now.length) {
      const week = Array.from({ length: 7 }, (_, i) => study.days[dayKey(dayStart(now, -i))] ?? [0, 0]);
      const [all, right] = [0, 1].map((k) => week.reduce((n, d) => n + d[k], 0));
      return all ? `${few(all, 'answer')} in the last seven days, ${right} right.` : 'What comes back on which day.';
    }
    if (plan.next === null) return `${few(cards.length, 'card')} to learn.`;
    const back = Object.entries(study.memory).filter(([k, m]) => keys.has(k) && daysUntil(m.due, now) === daysUntil(plan.next!, now)).length;
    const [seen] = study.days[dayKey(now)] ?? [0];
    return `${seen ? 'Done for today' : 'Nothing to go over now'}. ${back === 1 ? 'One card comes' : `${back} cards come`} back ${whenBack(plan.next, now)}.`;
  })();

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).tagName === 'INPUT') return;
    const g = GRADES[Number(e.key) - 1];
    if (g && study.open) {
      e.preventDefault();
      grade(g);
    } else if ((e.key === ' ' || e.key === 'Enter') && !study.open && !(e.target as HTMLElement).closest('button, a, summary')) {
      e.preventDefault();
      turn();
    } else if (study.open && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !(e.target as HTMLElement).closest('[role="radio"], [data-glance-strip]')) {
      e.preventDefault();
      grade(e.key === 'ArrowLeft' ? 'again' : 'good');
    }
  };
  // A swipe once the answer is open: left for again, right for good. The buttons say the same.
  const swipe = {
    onPointerDown: (e: React.PointerEvent) => {
      if (study.open && e.pointerType !== 'mouse') drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const d = drag.current;
      if (!d || d.id !== e.pointerId) return;
      if (Math.abs(e.clientX - d.x) > Math.abs(e.clientY - d.y)) setSlide(e.clientX - d.x);
    },
    onPointerUp: () => {
      if (drag.current && Math.abs(slide) > 72) grade(slide < 0 ? 'again' : 'good');
      drag.current = null;
      setSlide(0);
    },
    onPointerCancel: () => {
      drag.current = null;
      setSlide(0);
    }
  };

  const grades = (
    <div role="group" aria-label="How well did you know it?" className="grid grid-cols-4 gap-1.5">
      {GRADES.map((g) => (
        <button
          key={g}
          type="button"
          aria-label={`${GRADE_WORDS[g]}, ${whenBack(answered(study.memory[current?.key ?? ''], g, now).due, now)}`}
          data-deck-next={(suggested ?? 'good') === g ? '' : undefined}
          onClick={() => grade(g)}
          className={cn('min-h-12 min-w-0 border px-1 py-1.5 text-center can-hover:hover:border-[color:color-mix(in_srgb,var(--ds-ink)_30%,transparent)] can-hover:hover:bg-[var(--ds-hover)] motion-safe:active:scale-[0.98]', suggested === g ? 'border-[var(--ds-ink)]' : 'border-[var(--ds-hairline)]', RADIUS_CONTROL, TRANSITION, FOCUS_RING)}
        >
          <span className={cn('block font-medium', WIDGET_BODY)}>{GRADE_WORDS[g]}</span>
          <span className={cn('block truncate', WIDGET_CAPTION)}>{whenBack(answered(study.memory[current?.key ?? ''], g, now).due, now)}</span>
        </button>
      ))}
    </div>
  );
  const typeBox = (
    <form
      className="flex w-full max-w-sm items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        turn();
      }}
    >
      <Input data-deck-next="" aria-label="Your answer" lang={answerLang} autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder={langName(answerLang) ? `In ${langName(answerLang)}` : 'Type the answer'} value={study.typed} onChange={(e) => setStudy((s) => ({ ...s, at: current?.key ?? null, typed: e.target.value }))} />
      <Button type="submit" size="sm" className="h-10">{study.typed.trim() ? 'Check' : 'Show it'}</Button>
    </form>
  );
  const typedSay = result ? (
    <p role="status" className={cn('m-0 flex items-start gap-2', WIDGET_BODY)}>
      <Icon name={result === 'right' || result === 'accent' ? 'success' : 'wrong'} size={20} className={result === 'right' || result === 'accent' ? STATUS_INK.healthy : result === 'close' ? STATUS_INK.attention : STATUS_INK.error} />
      <span>{TYPED_WORDS[result]}{study.typed.trim() && result !== 'right' ? <span className="text-[var(--ds-muted)]"> You wrote “{study.typed.trim()}”.</span> : null}</span>
    </p>
  ) : null;
  const strip = <GlanceStrip bars color="var(--ds-chart-seq-5)" label="Cards by day" say={doneSay} stops={dayStops(study.days, study.memory, keys, now)} />;

  if (compact)
    return (
      <Surface tone="plain">
        <SurfaceBody>
          <Glance>
            <div ref={root} onKeyDown={onKeyDown} className="grid gap-3">
              {!current ? (
                <>
                  {strip}
                  <div className="flex flex-wrap items-center gap-x-4">
                    <WordButton icon="refresh" onClick={() => setStudy((s) => ({ ...s, ahead: true }))}>Go on anyway</WordButton>
                    {showAll ? <WordButton onClick={showAll}>See every card</WordButton> : null}
                  </div>
                </>
              ) : study.open ? (
                <>
                  <div className={FADE_IN} key={current.key}>
                    <p className={cn('m-0', WIDGET_LABEL)}><RichLine>{asked}</RichLine></p>
                    <div className="flex items-start gap-1">
                      <p className={cn('m-0', answer.length > 48 ? WIDGET_LEAD : WIDGET_FIGURE)} lang={answerLang}><RichLine>{answer}</RichLine></p>
                      <Speaker text={answer} lang={answerLang} />
                    </div>
                    {card?.note ? <p className={cn('m-0 mt-0.5', WIDGET_BODY)}><RichLine>{card.note}</RichLine></p> : null}
                  </div>
                  {typedSay}
                  {grades}
                </>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                    <div className="flex min-w-0 items-start gap-1">
                      <p className={cn('m-0', asked.length > 48 ? WIDGET_LEAD : WIDGET_FIGURE)} lang={askedLang}><RichLine>{asked}</RichLine></p>
                      <Speaker text={asked} lang={askedLang} />
                    </div>
                    {how.type ? typeBox : <Button data-deck-next="" size="sm" onClick={turn}>Show the answer</Button>}
                  </div>
                  <GlanceMeta items={[data.title, waiting || (plan.now.length ? null : 'Not due yet')]} />
                </>
              )}
            </div>
          </Glance>
        </SurfaceBody>
      </Surface>
    );

  const levels = levelsOf(asks, study.memory);
  const parts = [
    { say: 'New', n: levels.fresh, fill: 'bg-[var(--ds-well-strong)]' },
    { say: 'Learning', n: levels.learning, fill: CHART_SEQ_BG[1] },
    { say: 'Known', n: levels.known, fill: CHART_SEQ_BG[3] },
    { say: 'Well known', n: levels.well, fill: CHART_SEQ_BG[5] }
  ];
  const [frontName, backName] = [langName(data.frontLang) ?? 'Front', langName(data.backLang) ?? 'Back'];
  const hard = asks.map((a) => ({ a, m: study.memory[a.key] })).filter((x) => x.m && x.m.missed > 0 && x.m.every < WELL_KNOWN).sort((x, y) => y.m.missed - x.m.missed).slice(0, 5).map((x) => cards[x.a.index].front);
  const size = (text: string) => (text.length <= 28 ? WIDGET_FIGURE_LG : text.length <= 64 ? WIDGET_FIGURE : WIDGET_LEAD);
  const noVoice = !!(data.frontLang || data.backLang);
  return (
    <Surface>
      <CardHead
        title={data.title || 'Flashcards'}
        sub={[data.topic, few(cards.length, 'card'), waiting ? `${waiting} today` : ''].filter(Boolean).join(', ')}
        right={<Segmented size="sm" label="Which side is asked" value={how.side} onChange={(side) => setHow({ side })} options={[{ value: 'front', label: `${frontName} first` }, { value: 'back', label: `${backName} first` }, { value: 'both', label: 'Both' }]} />}
      />
      <SurfaceBody>
        <Glance>
          <div ref={root} onKeyDown={onKeyDown} className="grid gap-4">
            {current ? (
              <>
                <div
                  {...swipe}
                  className={cn('relative grid min-h-44 touch-pan-y select-none place-items-center overflow-hidden bg-[var(--ds-well)] px-5 py-6 text-center', RADIUS_CONTROL, !study.open && !how.type && 'cursor-pointer')}
                  onClick={() => !how.type && turn()}
                >
                  <div
                    key={`${current.key}${study.open}`}
                    className="flashcard-face grid w-full max-w-xl justify-items-center gap-2"
                    style={slide ? { transform: `translateX(${slide}px) rotate(${slide / 24}deg)`, opacity: 1 - Math.min(0.5, Math.abs(slide) / 320) } : undefined}
                  >
                    {study.open ? <p className={cn('m-0', WIDGET_LABEL)}><RichLine>{asked}</RichLine></p> : null}
                    <div className="flex max-w-full items-center justify-center gap-1">
                      <p className={cn('m-0 min-w-0 text-balance', size(study.open ? answer : asked))} lang={study.open ? answerLang : askedLang}><RichLine>{study.open ? answer : asked}</RichLine></p>
                      <Speaker text={study.open ? answer : asked} lang={study.open ? answerLang : askedLang} auto={how.aloud} />
                    </div>
                    {study.open && card?.note ? <p className={cn('m-0 max-w-md', WIDGET_BODY)}><RichLine>{card.note}</RichLine></p> : null}
                    {typedSay}
                    {!study.open && how.type ? <div className="mt-2 flex w-full justify-center">{typeBox}</div> : null}
                  </div>
                  {slide ? <span aria-hidden="true" className={cn('absolute top-3 font-semibold', slide < 0 ? 'left-4' : 'right-4', WIDGET_BODY)}>{slide < 0 ? 'Again' : 'Good'}</span> : null}
                </div>
                {study.open ? grades : how.type ? null : <Button data-deck-next="" className="justify-self-center" onClick={turn}>Show the answer</Button>}
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                  <KeyHints keys={study.open ? [['1 to 4', 'to mark it'], ['←', 'again'], ['→', 'good']] : how.type ? [['Enter', 'to check']] : [['Space', 'to turn it']]} />
                  <span className={WIDGET_CAPTION}>{left ? `${left} left today` : 'Not due yet, but it does no harm'}</span>
                </div>
              </>
            ) : null}
            {current ? null : (
              <div>
                {strip}
                <Button size="sm" className="mt-3" onClick={() => setStudy((s) => ({ ...s, ahead: true }))}>Go on anyway</Button>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
              <WordButton icon="pencil" aria-pressed={how.type} onClick={() => setHow({ type: !how.type })}>{how.type ? 'Turn the card instead' : 'Type the answers'}</WordButton>
              {noVoice ? <VoiceSwitch langs={[data.frontLang, data.backLang]} on={how.aloud} onChange={(aloud) => setHow({ aloud })} /> : null}
              {hard.length ? <AskButton text={`Help me remember these cards I keep getting wrong in “${data.title || 'my deck'}”: ${hard.join(', ')}. Give me a sentence or a trick for each.`}>Help with the hard ones</AskButton> : null}
            </div>
            {Object.keys(study.memory).length ? <div className="grid gap-2 border-t border-[var(--ds-hairline-soft)] pt-3">
              <div role="img" aria-label={parts.map((p) => `${p.say}: ${p.n}`).join(', ')} className="flex h-2 gap-0.5 overflow-hidden rounded-full">
                {parts.filter((p) => p.n).map((p) => <span key={p.say} style={{ flex: `${p.n} 1 0%` }} className={cn('min-w-1 transition-[flex] duration-[var(--ds-motion-slow)] motion-reduce:transition-none', p.fill)} />)}
              </div>
              <div aria-hidden="true" className="flex flex-wrap gap-x-5 gap-y-1">
                {parts.filter((p) => p.n).map((p) => <span key={p.say} className={cn('inline-flex items-center gap-1.5', WIDGET_LABEL)}><span className={cn('size-2 rounded-full', p.fill)} />{p.say} <span className={WIDGET_VALUE}>{p.n}</span></span>)}
              </div>
            </div> : null}
            {current && Object.keys(study.memory).length ? strip : null}
          </div>
        </Glance>
      </SurfaceBody>
      <Expandable moreLabel="Every card and when it comes back" lessLabel="Hide the cards">
        <div className="px-[var(--widget-pad)] pb-[var(--widget-pad)]">
          <ul className="m-0 grid list-none p-0">
            {asks.map((a) => {
              const c = cards[a.index];
              const m = study.memory[a.key];
              return (
                <li key={a.key}>
                  <button type="button" onClick={() => { setStudy((s) => ({ ...s, at: a.key, open: false, typed: '' })); root.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }); }} className={cn('-mx-2 flex w-[calc(100%+1rem)] items-baseline gap-3 px-2 py-1.5 text-left coarse:min-h-11', HOVER_ROW, FOCUS_RING)}>
                    <span className={cn('min-w-0 flex-1', WIDGET_BODY)}><span className="font-semibold">{a.back ? c.back : c.front}</span> <span className="text-[var(--ds-muted)]">{a.back ? c.front : c.back}</span></span>
                    <span className={cn('shrink-0', WIDGET_LABEL)}>{m ? whenBack(m.due, now) : 'new'}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1">
            <WordButton icon="download" onClick={() => downloadTextFile(`${(data.title || 'flashcards').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase() || 'flashcards'}.csv`, deckFile(cards), 'text/csv')}>Save for another card app</WordButton>
            {undo ? <WordButton icon="undo" onClick={() => { keep(undo); setUndo(null); }}>Put my progress back</WordButton> : Object.keys(study.memory).length ? <WordButton icon="refresh" onClick={again}>Forget my progress</WordButton> : null}
          </div>
        </div>
      </Expandable>
    </Surface>
  );
};

/** Reads each card as it comes, or says that this device has no voice for the language. */
const VoiceSwitch: React.FC<{ langs: ReadonlyArray<string | undefined>; on: boolean; onChange: (on: boolean) => void }> = ({ langs, on, onChange }) => {
  const [first, second] = [useHasVoice(langs[0]), useHasVoice(langs[1])];
  if (!first && !second) return langs[0] ? <span className={WIDGET_CAPTION}>This device has no voice for {langName(langs[0]) ?? 'this language'}</span> : null;
  return <WordButton icon={on ? 'mute' : 'volume'} aria-pressed={on} onClick={() => onChange(!on)}>{on ? 'Stop reading aloud' : 'Read each card aloud'}</WordButton>;
};
