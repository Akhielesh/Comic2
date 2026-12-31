import React, { lazy, Suspense, useRef, useState } from 'react';
import type { ChatArtifact, NextRoute, NextRoutesArtifact } from '../../../apiTypes';
import { isOfficialLink } from '../../../shared/officialLinks';
import type { ChatArtifactState } from '../../../services/chatStorage';
import { cn } from '../../../lib/utils';
import { Button, buttonClasses } from '../../ds/Button';
import { announce } from '../../ds/announce';
import { Icon, type IconName } from '../../icons';
import { requestAccountSettings } from '../../account/accountNav';
import { askChat } from '../trip/askChat';
import { openChatSettings, useAccountsLinked } from '../chatSettingsLink';
import { DENSITY, FADE_IN, FOCUS_RING, INK, MUTED, RADIUS_CONTROL, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LABEL_SIZE } from '../studioDesign';
import type { ArtifactTurn } from './ChatArtifacts';
import { LiveMonitorCard } from './LiveMonitorCard';
import { Surface, SurfaceBody, SurfaceTitle, useCompact } from './kit';

// The real ways to get something done, where an answer would otherwise end at "I can't" (server: ai/capability).
//
//  - The first way is the button; the others are rows under it. Each does what it says, here, on one press: link an
//    account, read a source again, keep a live card, open an official page with the details filled in, send or start a
//    message, draw a picture (its price first).
//  - What came of it stays on the turn, so a reload shows the live card or the picture and not the offer.
//  - At a glance it is one line with its first way, and the others as words after it. Once the chat has moved on, only
//    the first way is left.
//  - A link opens only when its host is on the shared list (shared/officialLinks.ts), whoever wrote the card.
//  - Outside a chat (the gallery) it is a sample: it sends, links and draws nothing.

const DrawPicture = lazy(() => import('./DrawPicture'));

type Did = NonNullable<NonNullable<ChatArtifactState['result']>['next']>;
type Reading = { status: 'busy' } | { status: 'failed' } | { status: 'done'; artifact: ChatArtifact };

const ICONS: Record<NextRoute['kind'], IconName> = {
  connect: 'plug',
  open_settings: 'key',
  retry_tool: 'refresh',
  monitor: 'live',
  open_link: 'open-out',
  send: 'send',
  compose: 'pencil',
  draw_picture: 'image'
};

const ACCOUNT_NAMES: Record<string, string> = {
  gmail: 'Gmail',
  google_calendar: 'Google Calendar',
  google_drive: 'Google Drive',
  google_sheets: 'Google Sheets'
};

/** The ways this card can really offer: a saved card can be old, and a link must pass the list again. */
export const usableRoutes = (data: NextRoutesArtifact): NextRoute[] =>
  (Array.isArray(data?.routes) ? data.routes : []).filter((r) => r && ICONS[r.kind] && r.label && (r.kind !== 'open_link' || isOfficialLink(r.url)));

/** What a live card kept from here is called: the thing it reads, never the tool's own name. */
const watchName = (title: string, args: Record<string, unknown>): string => {
  const about = [args.symbol, args.query, args.location, args.place, args.topic].find((v): v is string => typeof v === 'string' && v.trim() !== '');
  const name = /^Get /.test(title) ? title.slice(4) : about?.trim() || 'Live card';
  return name.charAt(0).toUpperCase() + name.slice(1);
};

interface NextRoutesCardProps {
  data: NextRoutesArtifact;
  turn?: ArtifactTurn;
  renderEmbedded: (artifact: ChatArtifact) => React.ReactNode;
}

export const NextRoutesCard: React.FC<NextRoutesCardProps> = ({ data, turn, renderEmbedded }) => {
  const compact = useCompact();
  const routes = usableRoutes(data);
  const [said, setSaid] = useState<Record<number, string>>({});
  const [reading, setReading] = useState<Record<number, Reading>>({});
  const [local, setLocal] = useState<Did | undefined>(undefined);
  /** Linked, but the chat had moved on: the question goes again only on a press. */
  const [linked, setLinked] = useState<string | null>(null);
  const did = turn?.state?.result?.next ?? local;
  /** The accounts this card sent the person to link. The question goes again only for those, and only once. */
  const waitingFor = useRef<Set<string>>(new Set());

  const say = (index: number, words: string) => {
    setSaid((prev) => ({ ...prev, [index]: words }));
    announce(words);
  };
  const keep = (next: Did) => {
    setLocal(next);
    turn?.settle({ status: next.did === 'asked' ? 'sent' : 'done', at: Date.now(), result: { next } });
  };

  useAccountsLinked((ids) => {
    const index = routes.findIndex((r) => r.kind === 'connect' && waitingFor.current.has(r.connectorId) && ids.includes(r.connectorId));
    const route = routes[index];
    if (route?.kind !== 'connect') return;
    waitingFor.current.clear();
    const name = ACCOUNT_NAMES[route.connectorId] ?? 'The account';
    if (data.ask && turn && !turn.passed && did?.did !== 'asked') {
      keep({ did: 'asked', route: index });
      askChat(data.ask, true);
      say(index, `${name} is connected. Your question was sent again.`);
    } else {
      setLinked(route.connectorId);
      say(index, `${name} is connected. Ask again and it will be read.`);
    }
  });

  if (!routes.length) return null;

  const read = async (index: number, tool: string, args: Record<string, unknown>) => {
    if (reading[index]?.status === 'busy') return;
    setReading((prev) => ({ ...prev, [index]: { status: 'busy' } }));
    try {
      const { refreshArtifact } = await import('../../../services/chatApi');
      const artifact = (await refreshArtifact(tool, args, { asked: true })).artifacts[0];
      if (!artifact) throw new Error('empty');
      setReading((prev) => ({ ...prev, [index]: { status: 'done', artifact } }));
      announce('It came through.');
    } catch {
      setReading((prev) => ({ ...prev, [index]: { status: 'failed' } }));
      say(index, routes.length > 1 ? 'Still no answer. One of the other ways may work now.' : 'Still no answer. Try again in a few minutes.');
    }
  };

  const act = (route: NextRoute, index: number) => {
    // A sample in the gallery, or somebody else's shared chat: nothing is sent, linked or drawn from there.
    if (!turn) return say(index, 'This works in your own chat.');
    switch (route.kind) {
      case 'connect':
        if (linked === route.connectorId && data.ask) {
          keep({ did: 'asked', route: index });
          askChat(data.ask, true);
          return say(index, 'Sent to the chat');
        }
        waitingFor.current.add(route.connectorId);
        if (!openChatSettings({ tab: 'connectors', accounts: [route.connectorId] })) say(index, 'Open Settings, then Connectors, to link it.');
        return;
      case 'open_settings':
        if (route.tab === 'connectors') openChatSettings({ tab: 'connectors' });
        else requestAccountSettings('settings');
        return;
      case 'retry_tool':
        return void read(index, route.tool, route.args);
      case 'monitor':
        return keep({ did: 'watching', route: index });
      case 'send':
        if (askChat(route.text, true) !== 'sent') return say(index, 'This works in your own chat.');
        keep({ did: 'asked', route: index });
        return say(index, 'Sent to the chat');
      case 'compose':
        window.dispatchEvent(new CustomEvent('dreamstream:compose', { detail: { text: route.text } }));
        return say(index, 'It is in the message box. Finish it there.');
      case 'draw_picture':
        // Kept here only: a reload offers it again, and what was drawn is kept once it is there.
        return setLocal({ did: 'drawing', route: index });
      default:
    }
  };

  const chosen = did ? routes[did.route] : undefined;
  const watching = did?.did === 'watching' && chosen?.kind === 'monitor' ? chosen : undefined;
  // The picture somebody just asked for shows its price straight away; an old offer waits for a press.
  const live = Boolean(turn && !turn.passed && !compact);
  const drawAt = did ? (did.did === 'drawing' || did.did === 'drawn' ? did.route : -1) : live && routes[0].kind === 'draw_picture' ? 0 : -1;
  const drawing = routes[drawAt]?.kind === 'draw_picture' ? routes[drawAt] : undefined;
  const came = Object.values(reading).find((r): r is Extract<Reading, { status: 'done' }> => r.status === 'done');

  // What came of it takes the card's place.
  if (came) return <>{renderEmbedded(came.artifact)}</>;
  if (watching) {
    return <LiveMonitorCard data={{ tool: watching.tool, args: watching.args, intervalSec: 300, label: watchName(data.title, watching.args) }} renderEmbedded={renderEmbedded} />;
  }
  const control = (route: NextRoute, index: number, shape: 'lead' | 'row' | 'word') => {
    const icon = ICONS[route.kind];
    const busy = reading[index]?.status === 'busy';
    const label = busy ? 'Trying again' : route.kind === 'connect' && linked === route.connectorId && data.ask ? 'Ask again' : route.label;
    if (shape === 'lead') {
      return route.kind === 'open_link' ? (
        <a href={route.url} target="_blank" rel="noopener noreferrer" className={buttonClasses({ variant: 'default', size: compact ? 'sm' : 'default' })}>
          {label}
          <Icon name={icon} size={16} />
        </a>
      ) : (
        <Button size={compact ? 'sm' : 'default'} loading={busy} onClick={() => act(route, index)}>
          {busy ? null : <Icon name={icon} size={16} />}
          {label}
        </Button>
      );
    }
    if (shape === 'word') {
      const word = cn('inline-flex min-h-8 items-center gap-1.5 text-left font-medium underline decoration-[var(--ds-hairline)] underline-offset-4 can-hover:hover:decoration-current coarse:min-h-11', MUTED, WIDGET_LABEL_SIZE, RADIUS_CONTROL, TRANSITION, FOCUS_RING);
      return route.kind === 'open_link' ? <a href={route.url} target="_blank" rel="noopener noreferrer" className={word}>{label}</a> : <button type="button" aria-busy={busy || undefined} onClick={() => act(route, index)} className={word}>{said[index] ?? label}</button>;
    }
    const row = cn('group flex w-full items-center gap-3 px-2 py-2 text-left hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, DENSITY.touch, TRANSITION, FOCUS_RING);
    const body = (
      <>
        <Icon name={icon} size={20} motion="hover" className={cn('shrink-0', MUTED, busy && 'motion-safe:animate-spin')} />
        <span className="min-w-0 flex-1">
          <span className={cn('block font-medium', WIDGET_BODY)}>{label}</span>
          {said[index] || route.hint ? <span className={cn('block', WIDGET_CAPTION)}>{said[index] || route.hint}</span> : null}
        </span>
      </>
    );
    return route.kind === 'open_link' ? (
      <a href={route.url} target="_blank" rel="noopener noreferrer" className={cn(row, INK)}>
        {body}
      </a>
    ) : (
      <button type="button" className={row} aria-busy={busy || undefined} onClick={() => act(route, index)}>
        {body}
      </button>
    );
  };

  const [first, ...others] = routes;
  const rows = (list: readonly NextRoute[]) =>
    list.length ? (
      <ul className="m-0 -mx-2 mt-3 flex list-none flex-col border-t border-[var(--ds-hairline-soft)] p-0 pt-1.5" aria-label="Other ways">
        {list.map((route) => (
          <li key={`${route.kind}:${route.label}`}>{control(route, routes.indexOf(route), 'row')}</li>
        ))}
      </ul>
    ) : null;

  if (drawing?.kind === 'draw_picture' && turn) {
    return (
      <Surface header={<SurfaceTitle>{did?.did === 'drawn' ? 'Your picture' : data.title}</SurfaceTitle>}>
        <SurfaceBody>
          <Suspense fallback={<p className={cn('m-0', WIDGET_LABEL)}>Getting the price</p>}>
            <DrawPicture
              prompt={drawing.prompt}
              aspect={drawing.aspect}
              saved={did?.imageId ? { imageId: did.imageId, createdAt: did.at ?? '' } : undefined}
              onSaved={(image) => keep({ did: 'drawn', route: drawAt, imageId: image.imageId, at: image.createdAt })}
            />
          </Suspense>
          {did?.did === 'drawn' ? null : rows(routes.filter((r) => r !== drawing))}
        </SurfaceBody>
      </Surface>
    );
  }

  const asked = did?.did === 'asked';
  const settledWords = asked ? said[did.route] || 'Sent to the chat' : undefined;

  if (compact || turn?.passed || asked) {
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <div className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-2" data-next-routes="line">
            <div className="min-w-0">
              <SurfaceTitle>{data.title}</SurfaceTitle>
              <p className={cn('m-0', WIDGET_LABEL)}>{settledWords ?? (said[0] || data.reason || first.hint || '')}</p>
            </div>
            {asked ? <Icon name="check" size={20} className={cn('ds-pop shrink-0', MUTED)} /> : control(first, 0, turn?.passed ? 'row' : 'lead')}
          </div>
          {compact && !turn?.passed && !asked && others.length ? (
            <div className={cn('mt-1 flex flex-wrap items-center gap-x-4', FADE_IN)}><span className={WIDGET_LABEL}>Or</span>{others.map((r) => <React.Fragment key={`${r.kind}:${r.label}`}>{control(r, routes.indexOf(r), 'word')}</React.Fragment>)}</div>
          ) : null}
        </SurfaceBody>
      </Surface>
    );
  }

  return (
    <Surface
      header={
        <>
          <SurfaceTitle>{data.title}</SurfaceTitle>
          {data.reason ? <p className={cn('m-0', WIDGET_LABEL)}>{data.reason}</p> : null}
        </>
      }
    >
      <SurfaceBody>
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 pt-1" data-next-routes="card">
          {control(first, 0, 'lead')}
          {said[0] || first.hint ? <p className={cn('m-0 min-w-0 flex-1 basis-40', WIDGET_LABEL)}>{said[0] || first.hint}</p> : null}
        </div>
        {rows(others)}
      </SurfaceBody>
    </Surface>
  );
};
