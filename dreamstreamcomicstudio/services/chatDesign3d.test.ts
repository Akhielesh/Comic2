// A design a model builds and then fixes in one answer is one card, and the newest design in a chat goes back with
// the next request. Synthetic data only.
import { describe, expect, it } from 'vitest';
import type { ChatArtifact } from '../apiTypes';
import { DRONE_DESIGN_DEMO } from '../components/chat/artifacts/design3d/demoDesign';
import { widgetInstanceKey, widgetTitle } from '../components/chat/artifacts/kit/widgetPrefs';
import { DESIGN_LIMITS, type Design3DData } from '../shared/design3d/spec';
import { readRequestDesign } from '../shared/design3d/session';
import type { ChatTurn } from './chatStorage';
import { drawnCards, keepLastDesign, lastDesignArtifact, lastDesignIndex, newestChatDesign } from './chatDesign3d';

const design = (over: Partial<Design3DData> = {}): ChatArtifact => ({ type: 'design_3d', data: { ...DRONE_DESIGN_DEMO, ...over } });
const card = (type: string): ChatArtifact => ({ type, data: {} });
const places = (artifacts: ChatArtifact[]) => drawnCards(artifacts).map(({ artifact, index }) => `${artifact.type}:${index}`);

let turnCount = 0;
const turn = (role: ChatTurn['role'], artifacts?: ChatArtifact[], over: Partial<ChatTurn> = {}): ChatTurn => ({
  id: `t${(turnCount += 1)}`,
  role,
  content: role === 'user' ? 'Make the arms longer' : 'Done.',
  createdAt: turnCount,
  ...(artifacts ? { artifacts } : {}),
  ...over
});

describe('what a finished answer keeps', () => {
  it('keeps the last design and only the place of the drafts before it', () => {
    const answer = [design({ title: 'Draft' }), card('chart'), design({ title: 'Second draft' }), design({ title: 'Done' })];
    const kept = keepLastDesign(answer)!;
    expect(kept.map((a) => a.type)).toEqual(answer.map((a) => a.type));
    expect(kept.map((a) => a.data === null)).toEqual([true, false, true, false]);
    // The same cards at the same places, and the same design in the next request.
    expect(places(kept)).toEqual(places(answer));
    expect(newestChatDesign([turn('assistant', kept)])).toEqual(newestChatDesign([turn('assistant', answer)]));
    expect(keepLastDesign(kept)).toBe(kept);
  });

  it('leaves an answer with one design, or none, as it is', () => {
    const one = [card('chart'), design()];
    expect(keepLastDesign(one)).toBe(one);
    expect(keepLastDesign(undefined)).toBeUndefined();
  });
});

describe('one design card per answer', () => {
  it('draws every card of an answer that has no design, each at its own place', () => {
    expect(places([card('chart'), card('map')])).toEqual(['chart:0', 'map:1']);
    expect(places([])).toEqual([]);
    expect(lastDesignIndex([card('chart')])).toBe(-1);
    expect(lastDesignIndex(undefined)).toBe(-1);
  });

  it('draws a single design', () => {
    expect(places([design()])).toEqual(['design_3d:0']);
  });

  it('replaces the design on screen when a later one arrives while the answer is still running', () => {
    const first = design({ version: 1 });
    const fixed = design({ version: 1, title: 'Fixed' });
    expect(places([first])).toEqual(['design_3d:0']);
    const drawn = drawnCards([first, fixed]);
    expect(drawn).toEqual([{ artifact: fixed, index: 1 }]);
    expect(lastDesignArtifact([first, fixed])).toBe(fixed);
  });

  it('keeps the other cards and their places in the answer', () => {
    expect(places([card('agent_activity'), design(), card('chart'), design(), design(), card('map')])).toEqual([
      'agent_activity:0',
      'chart:2',
      'design_3d:4',
      'map:5'
    ]);
  });

  it('leaves the list it was given as it was', () => {
    const artifacts = [design(), design()];
    drawnCards(artifacts);
    expect(artifacts).toHaveLength(2);
  });
});

describe('a design card across the answers that change it', () => {
  it('is named by the design, and keeps its size and view from one version to the next', () => {
    const built: ChatArtifact = { ...design({ version: 1 }), origin: { tool: 'build_3d_design', args: { title: DRONE_DESIGN_DEMO.title, parts: DRONE_DESIGN_DEMO.parts } } };
    const changed: ChatArtifact = { ...design({ version: 2 }), origin: { tool: 'build_3d_design', args: { parts: [DRONE_DESIGN_DEMO.parts[1]] } } };
    expect(widgetTitle(built)).toBe(DRONE_DESIGN_DEMO.title);
    expect(widgetInstanceKey(changed)).toBe(widgetInstanceKey(built));
    expect(widgetInstanceKey({ ...changed, data: { ...DRONE_DESIGN_DEMO, title: 'Desk lamp' } })).not.toBe(widgetInstanceKey(built));
    // Every other card is still known by the call that made it.
    const quote = (symbol: string) => ({ type: 'stock_quote', data: { name: 'Shares' }, origin: { tool: 'get_stock', args: { symbol } } });
    expect(widgetInstanceKey(quote('AAPL'))).not.toBe(widgetInstanceKey(quote('NVDA')));
  });
});

describe('the design sent back with a request', () => {
  it('is nothing in a chat with no design', () => {
    expect(newestChatDesign([])).toBeNull();
    expect(newestChatDesign([turn('user'), turn('assistant', [card('chart')]), turn('user')])).toBeNull();
  });

  it('is the scene alone: no marks of the version it was shown with, and the server reads it back the same', () => {
    const sent = newestChatDesign([turn('user'), turn('assistant', [design({ warnings: ['Landing pad does not touch any other part.'] })]), turn('user')]);
    expect(sent).toMatchObject({ title: DRONE_DESIGN_DEMO.title, units: 'mm', version: 3 });
    expect(sent?.parts.map((p) => p.id)).toEqual(DRONE_DESIGN_DEMO.parts.map((p) => p.id));
    expect(Object.keys(sent ?? {}).sort()).toEqual(['parts', 'summary', 'title', 'units', 'version']);
    expect(readRequestDesign(JSON.parse(JSON.stringify(sent)))).toEqual(sent);
  });

  it('is the last design of the newest answer that has one', () => {
    const turns = [
      turn('user'),
      turn('assistant', [design({ title: 'Old drone', version: 1 })]),
      turn('user'),
      turn('assistant', [design({ title: 'First try', version: 2 }), card('chart'), design({ title: 'Checked', version: 2 })]),
      turn('user'),
      turn('assistant', [card('weather')]),
      turn('user')
    ];
    expect(newestChatDesign(turns)).toMatchObject({ title: 'Checked', version: 2 });
    // The chat as it stood before an earlier message: what came after it is not there yet.
    expect(newestChatDesign(turns.slice(0, 3))).toMatchObject({ title: 'Old drone', version: 1 });
  });

  it('is the design of the answer version the person is shown', () => {
    const first = [design({ title: 'Version one', version: 2 })];
    const second = [design({ title: 'Version two', version: 2 })];
    const variants = [first, second].map((artifacts, i) => ({ content: 'Done.', createdAt: i, artifacts }));
    expect(newestChatDesign([turn('assistant', second, { variants, activeVariant: 1 })])).toMatchObject({ title: 'Version two' });
    // Flipped back to the first version: the turn carries that version's cards.
    expect(newestChatDesign([turn('assistant', first, { variants, activeVariant: 0 })])).toMatchObject({ title: 'Version one' });
  });

  it('passes over a design it cannot read for the one before it', () => {
    const broken: ChatArtifact = { type: 'design_3d', data: { title: 'Nothing in it', parts: [] } };
    expect(newestChatDesign([turn('assistant', [design({ title: 'Good' })]), turn('user'), turn('assistant', [broken])])).toMatchObject({ title: 'Good' });
    expect(newestChatDesign([turn('assistant', [broken])])).toBeNull();
  });

  it('sends nothing when the newest design is longer than the server carries', () => {
    const note = 'A long note about what this part does. '.repeat(10);
    const path = Array.from({ length: DESIGN_LIMITS.pathPoints }, (_, n): [number, number, number] => [n * 10.25, n * 20.5, n * 30.75]);
    const parts = Array.from({ length: DESIGN_LIMITS.parts }, (_, i) => ({
      id: `hose-${i}`,
      name: `Hose number ${i} of a very large assembly`,
      kind: 'pipe' as const,
      path,
      radius: 4,
      material: 'rubber' as const,
      note
    }));
    expect(JSON.stringify(parts).length).toBeGreaterThan(DESIGN_LIMITS.requestChars * 1.5);
    const huge = design({ title: 'Huge', parts });
    // Not the smaller design before it either: that is no longer the one on screen.
    expect(newestChatDesign([turn('assistant', [design({ title: 'Small' })]), turn('user'), turn('assistant', [huge])])).toBeNull();
    // The same hoses are read and sent when there are few enough of them.
    expect(newestChatDesign([turn('assistant', [design({ title: 'Some', parts: parts.slice(0, 20) })])])?.parts).toHaveLength(20);
  });
});
