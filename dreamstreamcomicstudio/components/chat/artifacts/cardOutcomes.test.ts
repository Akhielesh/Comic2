// A card that acts for the person keeps its outcome by what it would do, not by where it stands: outcomes saved by
// older versions of the app (no identity, only a place) are still found, and one card never takes another one's.
import { describe, expect, it } from 'vitest';
import type { CalendarEventDraftArtifact, ChatArtifact, GithubActionArtifact } from '../../../apiTypes';
import type { ChatArtifactState } from '../../../services/chatStorage';
import { cardIdentity, namedOutcomes, outcomeOfCard } from './cardOutcomes';

type Event = CalendarEventDraftArtifact['event'];
const card = (event: Event, more: Partial<CalendarEventDraftArtifact> = {}): ChatArtifact => ({
  type: 'calendar_event_draft',
  data: { action: 'create', connectionId: 'conn-1', account: 'me@example.com', canWrite: true, event, ...more }
});
const list = (events: Event[]): ChatArtifact => card(events[0], { events });
const gym: Event = { title: 'Gym', start: '2026-11-09T07:00:00', timeZone: 'America/New_York' };
const swim: Event = { title: 'Swim', start: '2026-11-10T07:00:00', timeZone: 'America/New_York' };
const review: Event = { title: 'Review', start: '2026-11-11T09:00:00', timeZone: 'America/New_York' };
const done: ChatArtifactState = { status: 'done', at: 5 };

describe('what identifies a card', () => {
  it('the same event, however its start, notes or key order are written', () => {
    const id = cardIdentity(card(gym));
    expect(cardIdentity(card({ ...gym, start: '2026-11-09T07:00:00-05:00' }))).toBe(id);
    expect(cardIdentity(card({ ...gym, start: '2026-11-09T12:00:00Z' }))).toBe(id);
    expect(cardIdentity(card({ timeZone: 'America/New_York', start: '2026-11-09T07:00', title: ' gym ', description: 'Bring water', allDay: false }))).toBe(id);
    // A reconnected calendar has a new connection, the same account.
    expect(cardIdentity(card(gym, { connectionId: 'conn-2' }))).toBe(id);
  });

  it('another time, name, account or action is another card', () => {
    const others = [
      card({ ...gym, start: '2026-11-09T07:30:00' }),
      card({ ...gym, title: 'Gym class' }),
      card({ ...gym, allDay: true }),
      card(gym, { account: 'other@example.com' }),
      card({ ...gym, eventId: 'e1' }, { action: 'update' }),
      card({ eventId: 'e1' }, { action: 'delete' }),
      card({ eventId: 'e1' }, { action: 'rsvp', response: 'accepted' }),
      card({ eventId: 'e1' }, { action: 'rsvp', response: 'declined' }),
      list([gym, swim]),
      list([swim, gym])
    ].map(cardIdentity);
    expect(new Set([cardIdentity(card(gym)), ...others]).size).toBe(others.length + 1);
  });

  it('questions by their words, a board change by its id; a card that only shows something has none', () => {
    const ask = (prompt: string) => cardIdentity({ type: 'clarify', data: { questions: [{ id: 'a', prompt, type: 'text' }] } });
    expect(ask('Which city?')).toBe(ask('Which city?'));
    expect(ask('Which city?')).not.toBe(ask('How many people?'));
    expect(cardIdentity({ type: 'live_board', data: { key: 'k', name: 'Home', tiles: [], update: { id: 'u1', changes: [] } } })).toBe('board:u1');
    expect(cardIdentity({ type: 'live_board', data: { key: 'k', name: 'Home', tiles: [] } })).toBeUndefined();
    expect(cardIdentity({ type: 'weather', data: {} })).toBeUndefined();
    expect(cardIdentity({ type: 'clarify', data: null } as unknown as ChatArtifact)).toBeUndefined();
  });
});

describe('what identifies a GitHub request', () => {
  const ask = (request: GithubActionArtifact['request'], more: Partial<GithubActionArtifact> = {}): string | undefined =>
    cardIdentity({ type: 'github_action', data: { connectionId: 'conn-1', account: 'octocat', request, ...more } });
  const create = { kind: 'create_repo', name: 'Habit Tracker', private: true } as const;
  const merge = { kind: 'merge_pull', repo: 'octocat/app', number: 3, title: 'T', headSha: 'abc', baseBranch: 'main' } as const;
  const change = { kind: 'commit_automation', repo: 'octocat/app', branch: 'dreamstream/ci', message: 'CI', files: [{ path: '.github/workflows/a.yml', content: 'a' }] } as const;

  it('a new repository by owner and name: not by its description, who can see it, or how the owner was written', () => {
    const id = ask(create);
    expect(id).toBeTruthy();
    expect(ask({ ...create, name: 'habit-tracker', description: 'Another wording', private: false })).toBe(id);
    expect(ask({ ...create, owner: 'octocat' })).toBe(id);
    expect(ask(create, { connectionId: undefined, account: undefined })).toBe(id);
    expect(ask({ ...create, owner: 'a-team' })).not.toBe(id);
    expect(ask({ ...create, name: 'habit-tracker-2' })).not.toBe(id);
  });

  it('a merge by the commit that was read and where it goes, a workflow change by its exact files and where it starts', () => {
    expect(ask({ ...merge, title: 'Reworded', draft: true })).toBe(ask(merge));
    expect(ask({ ...merge, headSha: 'def' })).not.toBe(ask(merge));
    expect(ask({ ...merge, baseBranch: 'release' })).not.toBe(ask(merge));
    expect(ask({ ...change, baseBranch: 'develop', files: [...change.files] })).not.toBe(ask({ ...change, files: [...change.files] }));
    expect(ask({ ...change, message: 'Reworded', files: [...change.files] })).toBe(ask({ ...change, files: [...change.files] }));
    expect(ask({ ...change, files: [{ path: '.github/workflows/a.yml', content: 'b' }] })).not.toBe(ask({ ...change, files: [...change.files] }));
  });

  it('every kind apart, and nothing for what it cannot read', () => {
    const ids = [ask({ kind: 'connect' }), ask(create), ask({ kind: 'allow_repo', repo: 'octocat/app' }), ask(merge), ask({ kind: 'create_issue', repo: 'octocat/app', title: 'T', body: '' }), ask({ ...change, files: [...change.files] })];
    expect(new Set(ids).size).toBe(ids.length);
    expect(ask({ kind: 'allow_repo', repo: 'OctoCat/App' })).toBe(ask({ kind: 'allow_repo', repo: 'octocat/app' }));
    expect(cardIdentity({ type: 'github_action', data: {} } as unknown as ChatArtifact)).toBeUndefined();
    expect(cardIdentity({ type: 'github_action', data: null } as unknown as ChatArtifact)).toBeUndefined();
  });
});

describe('outcomes saved before cards had an identity', () => {
  const versions = [[card(gym)], [{ type: 'weather', data: {} }, card(swim)]];

  it('are read through the card that stands at their place, on every answer that proposes that event', () => {
    const state = { '0:0': done };
    expect(outcomeOfCard({ variant: 0, versions, artifactState: state }, versions[0], 0, false).state).toEqual(done);
    expect(outcomeOfCard({ variant: 1, versions, artifactState: state }, versions[1], 1, false).state).toBeUndefined();
    // Another answer, the same event further down.
    const again = [{ type: 'weather', data: {} }, card(gym)];
    expect(outcomeOfCard({ variant: 2, versions: [...versions, again], artifactState: state }, again, 1, false).state).toEqual(done);
  });

  it('never apply to a card that is still arriving at the same place', () => {
    const early = [card(swim)];
    expect(outcomeOfCard({ variant: 0, versions: [versions[0]], artifactState: { '0:0': done } }, early, 0, true).state).toBeUndefined();
  });

  it('an old list says which of its events were added', () => {
    const old = list([gym, swim, review]);
    const artifactState = { '0:0': { status: 'pending' as const, at: 1, result: { rows: ['done' as const, 'pending' as const, 'error' as const] } } };
    const source = { variant: 1, versions: [[old]], artifactState };
    expect(outcomeOfCard(source, [card(gym)], 0, false).state?.status).toBe('done');
    expect(outcomeOfCard(source, [card(swim)], 0, false).state?.status).toBe('pending');
    expect(outcomeOfCard(source, [card(review)], 0, false).state).toBeUndefined();
    expect(outcomeOfCard(source, [list([review, gym])], 0, false).state?.result?.rows).toEqual(['idle', 'done']);
  });

  it('name their card before a new run clears the turn', () => {
    const named = namedOutcomes({ variant: 0, artifactState: { '0:0': done } }, [card(gym)]);
    expect(named?.['0:0'].of).toBe(cardIdentity(card(gym)));
    // The turn is empty now, and a new answer arrives at the same place.
    expect(outcomeOfCard({ variant: 0, artifactState: named }, [card(swim)], 0, true).state).toBeUndefined();
    expect(outcomeOfCard({ variant: 0, artifactState: named }, [card(gym)], 0, true).state?.status).toBe('done');
    expect(namedOutcomes({ variant: 0 }, [card(gym)])).toBeUndefined();
  });
});

describe('where the next outcome goes', () => {
  it('the card’s place once the answer is whole, its identity while it is arriving or the place is taken', () => {
    const shown = [card(gym)];
    expect(outcomeOfCard({ variant: 1 }, shown, 0, false).key).toBe('1:0');
    expect(outcomeOfCard({ variant: 0 }, shown, 0, true).key).toBe(cardIdentity(shown[0]));
    const taken = { '0:0': { ...done, of: 'add:other' } };
    expect(outcomeOfCard({ variant: 0, artifactState: taken }, shown, 0, false).key).toBe(cardIdentity(shown[0]));
    // One record per card: it goes on where it was first kept.
    const own = { '0:0': { ...done, of: cardIdentity(shown[0]) } };
    expect(outcomeOfCard({ variant: 1, artifactState: own }, shown, 0, false).key).toBe('0:0');
  });
});
