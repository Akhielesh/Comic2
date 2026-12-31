import React, { useMemo, useState } from 'react';
import type { ScreenEpisode, ScreenTitleArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { Segmented } from '../../ds/Segmented';
import { Select } from '../../ds/Select';
import { Icon } from '../../icons';
import { DENSITY, FOCUS_RING, HUE_DOT, INK, MUTED, RADIUS_CONTROL, TRANSITION, TWO_LINE_TEXT, WIDGET_BODY, WIDGET_CAPTION, WIDGET_CAPTION_SIZE, WIDGET_FIGURE, WIDGET_LABEL, WIDGET_LEAD, WIDGET_MEASURE, WIDGET_TITLE, WIDGET_VALUE } from '../studioDesign';
import { EpisodePlot } from './EpisodePlot';
import { FactList, GlanceMeta, GlanceStrip, LinkGroup, LongBody, PeekLine, PictureLight, Surface, SurfaceBody, safeHref, useCardFrame, useCompact, useLinked, useWidgetView, type GlanceFact } from './kit';
import { ReadLine, composeInChat, readItems, useNow } from './liveWords';
import { QuietLink } from './MarketParts';
import { bestEpisode, episodeCode, episodeDate, episodeKey, episodeTime, episodeWords, episodesSentence, lengthText, listed, markScale, nameOf, ratingRows, ratingsSentence, seasonsOf, stillAhead, titleSentence, whereWords, type RatingRow, type SeasonView } from './screenTitle.model';
import { TrailerButton, useTrailer } from './Trailer';
import './screenTitle.css';

export { lengthText, titleSentence } from './screenTitle.model';

// One film or series.
//  - the glance: the next episode and when, or who made the film and how long it is, beside its picture, with what
//    viewers gave every episode, or what critics gave the film, in one small drawing.
//  - the full card: the trailer in place, the next episode, all episodes compared, ratings on one scale, where it can be
//    watched as far as the source says, and who plays whom.
// Which services stream it in a country is nobody's open data, so the card says what it knows and offers to look.

const Poster: React.FC<{ src: string; onGone: () => void; className?: string }> = ({ src, onGone, className }) => (
  <PictureLight className={cn(RADIUS_CONTROL, className)}>
    <img src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={onGone} className="block aspect-[2/3] w-full object-cover" />
  </PictureLight>
);

const Heading: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => <h4 className={cn('m-0', WIDGET_VALUE, className)}>{children}</h4>;

/** What everybody gave it, on one line from nothing to all. */
const Ratings: React.FC<{ rows: readonly RatingRow[]; brief?: boolean }> = ({ rows, brief = false }) => (
  <ul className="m-0 grid list-none gap-2.5 p-0">
    {(brief ? rows.slice(0, 3) : rows).map((r) => (
      <li key={r.key} className="grid gap-1">
        <span className="flex items-baseline justify-between gap-3">
          <span className={cn('min-w-0 truncate', WIDGET_BODY)}>{r.by}</span>
          <span className={cn('shrink-0', WIDGET_VALUE)}>{r.text}</span>
        </span>
        <span aria-hidden="true" dir="ltr" className="relative my-1 block h-px bg-[var(--ds-hairline)]">
          <span className={cn('screen-mark absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full', HUE_DOT[0])} style={{ left: `${r.at}%` }} />
        </span>
        <span className={WIDGET_CAPTION}>{r.note}</span>
      </li>
    ))}
  </ul>
);

/** One episode: when it was on and what viewers gave it. Pressing it asks about it. */
const EpisodeRow: React.FC<{ episode: ScreenEpisode; title: string; scale: readonly [number, number] | null; now: number; next: boolean; best: boolean }> = ({ episode: e, title, scale, now, next, best }) => {
  const { on, bind } = useLinked(episodeKey(e));
  const ahead = stillAhead(e, now);
  return (
    <li>
      <button
        type="button"
        {...bind}
        aria-label={`${episodeWords(e, now)} Ask about it`}
        title="Ask about this episode"
        onClick={() => composeInChat(`What happens in ${episodeCode(e).toLowerCase()} of ${title}${e.name ? `, “${e.name}”` : ''}? Do not give away what comes after it.`)}
        className={cn('-mx-2 grid w-[calc(100%+1rem)] grid-cols-[1.75rem_minmax(0,1fr)_auto] items-center gap-x-2 px-2 py-1 text-start', RADIUS_CONTROL, TRANSITION, FOCUS_RING, DENSITY.coarse, on && 'bg-[var(--ds-hover)]')}
      >
        <span className={cn(WIDGET_CAPTION_SIZE, MUTED)}>{e.number}</span>
        <span className="min-w-0">
          <span className={cn('block', WIDGET_BODY, TWO_LINE_TEXT, (next || best) && 'font-semibold')}>{e.name || `Episode ${e.number}`}</span>
          <span className={cn('block', WIDGET_CAPTION)}>{[next ? `Next, ${episodeTime(e, now)}` : episodeDate(e) || 'No date yet', best ? 'the favourite' : ''].filter(Boolean).join(', ')}</span>
        </span>
        {e.rating && scale ? (
          <span className="flex items-center gap-2">
            <span aria-hidden="true" dir="ltr" className="relative block h-px w-12 bg-[var(--ds-hairline)]">
              <span className={cn('absolute top-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full', on ? 'bg-[var(--ds-ink)]' : HUE_DOT[0])} style={{ left: `${((e.rating - scale[0]) / (scale[1] - scale[0])) * 100}%` }} />
            </span>
            <span className={cn('w-6 text-end', WIDGET_CAPTION_SIZE, INK)}>{e.rating}</span>
          </span>
        ) : <span className={WIDGET_CAPTION}>{ahead ? '' : 'Not rated'}</span>}
      </button>
    </li>
  );
};

const Episodes: React.FC<{ data: ScreenTitleArtifact; seasons: readonly SeasonView[]; now: number }> = ({ data, seasons, now }) => {
  const scale = markScale(seasons);
  const best = bestEpisode(seasons);
  const nextUp = stillAhead(data.next, now) ? data.next : undefined;
  const start = nextUp?.season ?? data.last?.season ?? seasons[seasons.length - 1].number;
  const [chosen, setSeason] = useWidgetView('screen-season', start);
  const [order, setOrder] = useWidgetView<'run' | 'best'>('screen-order', 'run');
  const season = seasons.find((s) => s.number === chosen) ?? seasons[seasons.length - 1];
  const rows = order === 'best' && season.rated > 1 ? [...season.episodes].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0)) : season.episodes;
  const total = data.episodesTotal ?? seasons.reduce((n, s) => n + s.episodes.length, 0);
  const cut = Boolean(data.episodesTotal);
  const list = (
    <ol className="screen-episodes m-0 list-none p-0">
      {rows.map((e) => (
        <EpisodeRow key={episodeKey(e)} episode={nextUp && episodeKey(nextUp) === episodeKey(e) ? { ...e, ...nextUp } : e} title={data.title} scale={scale} now={now} next={!!nextUp && episodeKey(nextUp) === episodeKey(e)} best={!!best && episodeKey(best) === episodeKey(e)} />
      ))}
    </ol>
  );
  return (
    <LinkGroup>
      <section aria-label="Episodes" className="grid gap-2">
        <Heading>{`${total} episodes in ${data.seasons?.length ?? seasons.length} season${(data.seasons?.length ?? seasons.length) === 1 ? '' : 's'}`}</Heading>
        {scale ? (
          <>
            <PeekLine>{episodesSentence(seasons) || 'What viewers gave each episode.'}</PeekLine>
            <EpisodePlot seasons={seasons} scale={scale} now={now} season={seasons.length > 1 ? season.number : undefined} height={104} />
            <p className={cn('m-0', WIDGET_CAPTION)}>{`A dot is an episode, a line its season’s average. Of ten, from ${data.rating?.from ?? data.source.name}.${cut ? ` The first ${total - seasons.reduce((n, s) => n + s.episodes.length, 0)} are not drawn.` : ''}`}</p>
          </>
        ) : <p className={cn('m-0', WIDGET_LABEL)}>Too few of them have been rated to compare.</p>}
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {seasons.length > 5 ? (
            <Select aria-label="Season" size="sm" value={String(season.number)} onChange={(e) => setSeason(Number(e.target.value))} options={seasons.map((s) => ({ value: String(s.number), label: `Season ${s.number}` }))} wrapperClassName="w-32" />
          ) : seasons.length > 1 ? (
            <Segmented size="sm" label="Season" value={String(season.number)} onChange={(v: string) => setSeason(Number(v))} options={seasons.map((s) => ({ value: String(s.number), label: `Season ${s.number}` }))} />
          ) : null}
          {season.rated > 1 ? <Segmented size="sm" label="In which order" value={order} onChange={(v: 'run' | 'best') => setOrder(v)} options={[{ value: 'run', label: 'In order' }, { value: 'best', label: 'Best first' }]} /> : null}
        </div>
        {rows.length > 12 ? <div className="-mx-[var(--widget-pad)]"><LongBody limit={380} more={`Show all ${rows.length} episodes`} className="px-[var(--widget-pad)]">{list}</LongBody></div> : list}
      </section>
    </LinkGroup>
  );
};

const initials = (name: string): string => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join('');
const Person: React.FC<{ person: NonNullable<ScreenTitleArtifact['cast']>[number]; faces: boolean; title: string }> = ({ person, faces, title }) => {
  const [gone, setGone] = useState(false);
  const face = gone ? undefined : safeHref(person.face);
  return (
    <li>
      <button
        type="button"
        title={`Ask what else ${person.name} has been in`}
        onClick={() => composeInChat(`What else has ${person.name} from ${title} been in?`)}
        className={cn('-mx-2 flex w-[calc(100%+1rem)] items-start gap-2.5 px-2 py-1 text-start can-hover:hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, TRANSITION, FOCUS_RING, DENSITY.coarse)}
      >
        {faces ? (
          <span aria-hidden="true" className={cn('grid size-10 shrink-0 place-items-center overflow-hidden rounded-full bg-[var(--ds-well)]', WIDGET_CAPTION)}>
            {face ? <img src={face} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setGone(true)} className="size-full object-cover object-top" /> : initials(person.name)}
          </span>
        ) : null}
        <span className="min-w-0">
          <span className={cn('block', WIDGET_BODY, TWO_LINE_TEXT)}>{person.name}</span>
          {person.as ? <span className={cn('block', WIDGET_CAPTION, TWO_LINE_TEXT)}>{person.as}</span> : null}
        </span>
      </button>
    </li>
  );
};

export const ScreenTitleCard: React.FC<{ data: ScreenTitleArtifact }> = ({ data }) => {
  const compact = useCompact();
  const { showAll } = useCardFrame();
  const now = useNow(60_000);
  const trailer = useTrailer(data);
  const [gone, setGone] = useState(false);
  const seasons = useMemo(() => seasonsOf(data), [data]);
  if (!data.title) return null;
  const say = titleSentence(data, now);
  const series = data.kind === 'series';
  const name = nameOf(data);
  const poster = gone ? undefined : safeHref(data.poster);
  const rows = ratingRows(data);
  const scale = markScale(seasons);

  if (compact) {
    // The ratings of a series are its episodes'; of a film, its critics'. With neither there is no drawing to make.
    const graph = scale ? (
      <>
        <EpisodePlot seasons={seasons} scale={scale} now={now} height={64} />
        <p className={cn('m-0 mt-0.5', WIDGET_CAPTION)}>{`Each episode, of ten, from ${data.rating?.from ?? data.source.name}`}</p>
      </>
    ) : data.ratings?.length ? <Ratings rows={rows} brief /> : null;
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <div className="screen-card grid gap-3">
            {trailer.stage}
            <LinkGroup>
              <div className="screen-glance" data-poster={poster ? '' : undefined} data-graph={graph ? '' : undefined}>
                {poster ? <Poster src={poster} onGone={() => setGone(true)} className="self-start" /> : null}
                <div className="grid min-w-0 content-start gap-1">
                  <h3 className={WIDGET_TITLE}>{name}</h3>
                  {scale ? <PeekLine>{say}</PeekLine> : <p className={WIDGET_LEAD}>{say}</p>}
                  {data.cast?.length ? <p className={cn('m-0', WIDGET_LABEL)}>{`With ${listed(data.cast.slice(0, 3).map((c) => c.name))}`}</p> : null}
                  <GlanceMeta items={[series ? data.genres.slice(0, 2).join(', ') : null, series ? data.on : null, graph || !data.rating ? null : `${data.rating.value} of ${data.rating.outOf}, ${data.rating.from}`]} />
                </div>
                <div data-part="act" className="grid min-w-0 content-start gap-1">
                  <div className="-ms-0.5 flex flex-wrap gap-1.5">
                    <TrailerButton trailer={trailer} variant="outline" />
                    <Button size="sm" variant={trailer.on ? 'outline' : 'ghost'} onClick={() => composeInChat(`Where can I watch ${name} in `)}>Where to watch</Button>
                  </div>
                  {trailer.said}
                </div>
                {graph ? <div data-part="graph">{graph}</div> : null}
              </div>
            </LinkGroup>
            <GlanceMeta items={[...readItems(data.source, now), showAll ? <button key="all" type="button" onClick={showAll} className={cn('underline decoration-[color:var(--ds-faint)] underline-offset-2 can-hover:hover:text-[var(--ds-ink)]', RADIUS_CONTROL, FOCUS_RING)}>{seasons.length ? 'All episodes and the cast' : 'Cast and story'}</button> : null]} />
          </div>
        </SurfaceBody>
      </Surface>
    );
  }

  const where = whereWords(data);
  // Only what the lines above have not said yet.
  const facts: GlanceFact[] = [
    ...(series && data.by?.length ? [{ label: 'Made by', value: listed(data.by) }] : []),
    ...(series && data.status && !say.includes(data.status) && data.status !== 'Ended' ? [{ label: 'Now', value: data.status }] : []),
    ...(series && data.minutes ? [{ label: 'An episode', value: lengthText(data.minutes) }] : []),
    ...(data.countries?.length && data.countries.join() !== data.channel?.country ? [{ label: data.countries.length > 1 ? 'Countries' : 'Country', value: data.countries.join(', ') }] : []),
    ...(data.language ? [{ label: 'Language', value: data.language }] : [])
  ];
  const counted = seasons.length ? [] : (data.seasons ?? []).filter((s) => s.episodes);
  const next = stillAhead(data.next, now) ? data.next : undefined;
  const faces = Boolean(data.cast?.some((c) => safeHref(c.face)));
  const plot = next?.about;

  return (
    <Surface footer={<ReadLine source={data.source} more={[...(data.ratings?.length && data.ratingsFrom && !data.source.name.includes(data.ratingsFrom.name) ? [<QuietLink key="scores" href={data.ratingsFrom.url}>{`Critics from ${data.ratingsFrom.name}`}</QuietLink>] : []), ...data.links.map((l) => <QuietLink key={l.url} href={l.url}>{l.label}</QuietLink>)]} />}>
      <SurfaceBody className="pt-[var(--widget-pad)]">
        <div className="screen-card grid gap-5">
          {trailer.stage}
          <div className="screen-hero" data-poster={poster ? '' : undefined}>
            {poster ? <div data-part="poster"><Poster src={poster} onGone={() => setGone(true)} /></div> : null}
            <div className="grid min-w-0 content-start gap-1">
              <h3 className={cn('m-0 text-pretty', WIDGET_FIGURE)}>{data.title}</h3>
              <GlanceMeta items={[series ? 'Series' : 'Film', series ? data.years : null, data.genres.join(', '), series ? data.on : null]} />
              <p className={cn(WIDGET_LEAD, 'mt-1.5')}>{say}</p>
            </div>
            <div data-part="story" className="grid min-w-0 content-start gap-3">
              {data.about ? <p className={cn('m-0', WIDGET_BODY, WIDGET_MEASURE)}>{data.about}</p> : null}
              {plot ? <p className={cn('m-0', WIDGET_LABEL, WIDGET_MEASURE)}>{`In the next one: ${plot}`}</p> : null}
              <div className="-ms-0.5 flex flex-wrap gap-1.5">
                <TrailerButton trailer={trailer} />
              </div>
              {trailer.said}
            </div>
          </div>

          {seasons.length ? <Episodes data={data} seasons={seasons} now={now} /> : next || data.last || counted.length > 1 ? (
            <div className="screen-pair">
              {next || data.last ? (
                <div className="grid content-start gap-3">
                  {next ? <EpisodeLine label="Next episode" episode={next} now={now} /> : null}
                  {data.last ? <EpisodeLine label="Last episode" episode={data.last} now={now} /> : null}
                </div>
              ) : null}
              {counted.length > 1 ? (
                <section className="grid min-w-0 content-start gap-1">
                  <Heading>Episodes by season</Heading>
                  <GlanceStrip
                    bars
                    label="Episodes by season"
                    say={`${counted.reduce((n, s) => n + s.episodes!, 0)} episodes in ${counted.length} seasons.`}
                    stops={counted.map((s) => ({ id: s.number, label: String(s.number), value: s.episodes!, detail: `Season ${s.number}: ${s.episodes} episodes${s.from ? `, from ${s.from.slice(0, 4)}` : ''}.` }))}
                  />
                </section>
              ) : null}
            </div>
          ) : null}

          <div className="screen-pair">
            {rows.length ? (
              <section className="grid content-start gap-2">
                <Heading>How it is rated</Heading>
                {ratingsSentence(rows) ? <p className={cn('m-0', WIDGET_BODY)}>{ratingsSentence(rows)}</p> : null}
                <Ratings rows={rows} />
              </section>
            ) : null}
            <div className="grid content-start gap-5">
              <section className="grid gap-1.5">
                <Heading>Where to watch</Heading>
                {where.map((w) => <p key={w} className={cn('m-0', WIDGET_BODY)}>{w}</p>)}
                <div className="-ms-0.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <Button size="sm" variant="outline" onClick={() => composeInChat(`Where can I watch ${name} in `)}>Look in my country</Button>
                  {series ? null : <Button size="sm" variant="ghost" onClick={() => composeInChat(`When is ${name} showing in the cinema near `)}>Cinema times</Button>}
                  {[...(data.channel?.url ? [{ name: data.channel.name, url: data.channel.url }] : []), ...(data.pages ?? [])].map((p) => <QuietLink key={p.url} href={p.url} className={WIDGET_LABEL}>{p.name}</QuietLink>)}
                </div>
              </section>
              <FactList facts={facts} />
            </div>
          </div>

          {data.cast?.length ? (
            <section className="grid gap-1">
              <Heading>Who plays whom</Heading>
              <ul className="screen-cast m-0 list-none p-0">
                {data.cast.map((c) => <Person key={`${c.name}:${c.as ?? ''}`} person={c} faces={faces} title={data.title} />)}
              </ul>
            </section>
          ) : null}
        </div>
      </SurfaceBody>
    </Surface>
  );
};

const EpisodeLine: React.FC<{ label: string; episode: ScreenEpisode; now: number }> = ({ label, episode, now }) => (
  <div>
    <p className={cn('m-0', WIDGET_LABEL)}>{label}</p>
    <p className={cn('m-0', WIDGET_VALUE)}>{episodeTime(episode, now) || 'No date yet'}</p>
    <p className={cn('m-0', WIDGET_BODY)}>{[episodeCode(episode), episode.name].filter(Boolean).join(': ')}</p>
  </div>
);
