// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { RecipeCardArtifact, RecipeRunArtifact } from '../../../apiTypes';
import { BUILTIN_RECIPES } from '../../../server/src/ai/recipes/library';
import { KNOWN_TOOL_NAMES } from '../../../server/src/ai/tools/registry';
import { ALL_TOOL_NAMES } from '../../../toolCatalog';
import { DensityProvider } from './kit';
import { RecipeCard } from './RecipeCard';
import { RecipeRunCard } from './RecipeRunCard';
import { choiceName, hintOf, missingOf, nameOf, past, runMessage, toldParts, tookText, usesOf } from './recipeWords';

let sent: string[] = [];
const hear = (e: Event) => sent.push((e as CustomEvent<{ text: string }>).detail.text);
beforeEach(() => {
  sent = [];
  localStorage.clear();
  window.addEventListener('dreamstream:send', hear);
});
afterEach(() => {
  window.removeEventListener('dreamstream:send', hear);
  cleanup();
});
const glance = (node: React.ReactNode) => render(<DensityProvider value="compact">{node}</DensityProvider>);

const card: RecipeCardArtifact = {
  id: 'weekend-planner', title: 'Weekend planner', description: 'Two days somewhere.', instructions: 'Plan two days in {{ place }} at a {{ pace }} pace.', tools: ['get_weather', 'web_search'],
  parameters: [
    { key: 'place', input_type: 'string', requirement: 'required' },
    { key: 'pace', input_type: 'select', requirement: 'optional', default: 'calm', options: ['calm', 'full'] }
  ]
};
const run: RecipeRunArtifact = { recipeId: 'brief', title: 'Research brief', mode: 'agent', status: 'done', params: [{ key: 'topic', value: 'tides' }], steps: [{ tool: 'web_search', times: 3 }, { tool: 'get_news', times: 1, failed: 1 }], sources: 4, seconds: 96, structured: { bottom_line: 'The moon does it.', questions: ['Why twice a day?'] }, activities: ['Make it shorter'] };

describe('a saved job', () => {
  it('asks for its one blank in the answer, says what a run counts as, and starts as a message', () => {
    glance(<RecipeCard data={card} />);
    expect(screen.getByText(/looks up the weather and searches the web/)).toBeTruthy();
    expect(screen.getByText(/no fixed price/)).toBeTruthy();
    const start = screen.getByRole<HTMLButtonElement>('button', { name: 'Run it' });
    expect(start.disabled).toBe(true);
    fireEvent.change(screen.getByRole('textbox', { name: 'Place' }), { target: { value: 'Porto' } });
    fireEvent.click(start);
    expect(sent).toEqual(['Run my saved job “Weekend planner” (weekend-planner).\n• Place: Porto\n• Pace: calm']);
  });

  it('with the whole form, names what is missing before anything is sent', () => {
    render(<RecipeCard data={card} />);
    fireEvent.click(screen.getByRole('button', { name: 'Run it' }));
    expect(sent).toEqual([]);
    expect(screen.getByText('Still missing: place.')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Full' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Place' }), { target: { value: 'Porto' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run it' }));
    expect(sent[0]).toContain('• Pace: full');
  });

  it('draws a card with nothing but a title, and none of the controls in a list', () => {
    glance(<RecipeCard data={{ title: 'Bare', description: '' }} />);
    expect(screen.getByText('It needs nothing from you.')).toBeTruthy();
    cleanup();
    render(<RecipeCard data={card} runnable={false} />);
    expect(screen.queryByRole('button', { name: 'Run it' })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});

describe('a saved job that ran', () => {
  it('says what it did and starts again with the same words', () => {
    glance(<RecipeRunCard data={run} />);
    expect(screen.getByText(/searched the web 3 times, read the news once and names 4 sources/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Run it again' }));
    expect(sent).toEqual(['Run my saved job “Research brief” (brief).\n• Topic: tides']);
  });

  it('shows what it made as facts, and what came back empty', () => {
    render(<RecipeRunCard data={run} />);
    expect(screen.getByText('One of them came back without an answer.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'What it made' }));
    expect(screen.getByText('Bottom line')).toBeTruthy();
    expect(screen.getByText('The moon does it.')).toBeTruthy();
    expect(document.body.textContent).not.toContain('{');
  });

  it('says so when it did not finish, also for a card saved before it kept its steps', () => {
    glance(<RecipeRunCard data={{ title: 'Old one', params: [], mode: 'agent', status: 'error' }} />);
    expect(document.body.textContent).toContain('Old one did not finish.');
    expect(screen.getByRole('button', { name: 'Try it again' })).toBeTruthy();
  });
});

describe('the words', () => {
  it('joins tools of one kind and adds up their uses', () => {
    expect(usesOf([{ tool: 'web_search', times: 2 }, { tool: 'wiki_lookup', times: 1, failed: 1 }, { tool: 'odd_tool' }])).toEqual([
      { icon: 'search', say: 'searches the web', times: 3, failed: 1 },
      { icon: 'settings', say: 'uses odd tool', times: 1, failed: 0 }
    ]);
  });
  it('says what every tool of the chat does, and never its name', () => {
    const names = [...new Set([...ALL_TOOL_NAMES, ...KNOWN_TOOL_NAMES])].filter((t) => t !== 'ask_user');
    expect(names.length).toBeGreaterThan(100);
    expect(names.filter((tool) => usesOf([{ tool }])[0].icon === 'settings')).toEqual([]);
    for (const tool of names) {
      const { say } = usesOf([{ tool }])[0];
      expect(say, tool).not.toMatch(/_|\b(api|json|html|repo|render|component|sandbox|fetch|agent|widget|tool|pr)\b/i);
      // The card of a finished job says the same in the past.
      expect(past(say), tool).not.toBe(say);
    }
    // Drafting is not reading, and drawing is not looking for.
    expect(usesOf(['email_draft', 'calendar_create_event', 'generate_image', 'render_heatmap'].map((tool) => ({ tool }))).map((u) => u.say)).toEqual(['drafts a mail', 'drafts changes to your calendar', 'draws pictures', 'draws tables and charts']);
    // It asks back when something is missing: the card says what it needs anyway.
    expect(usesOf([{ tool: 'ask_user' }, { tool: 'agent_news_2' }]).map((u) => u.say)).toEqual(['works on several parts at once']);
  });
  it('reads the instructions out without a placeholder, a tag or the name of a tool', () => {
    const told = (text: string) => toldParts(text).map((p) => (p.blank ? `[${p.text}]` : p.text)).join('');
    expect(told("Plan {{ stay_days | default('2') }} days with plan_trip.{% if style %} Style: {{ style }}.{% endif %} Read https://a.example/some_page too.")).toBe('Plan [stay days] days with “plan trip”. (if you give [style]: Style: [style].) Read https://a.example/some_page too.');
    expect(told('{% if game %}Buy {{ game }}?{% else %}Open my list{% endif %}')).toBe('(if you give [game]: Buy [game]?; if not: Open my list)');
    for (const r of BUILTIN_RECIPES) expect(told([r.instructions, r.prompt].filter(Boolean).join('\n')), r.id).not.toMatch(/\{\{|\{%|%\}|\w_\w/);
  });
  it('describes the jobs that come with the app without shop talk', () => {
    for (const r of BUILTIN_RECIPES) {
      const said = [r.description, ...(r.parameters ?? []).map((p) => p.description ?? '')].join(' ');
      expect(said, r.id).not.toMatch(/\u2014|\u2026|\b(agent|multi-agent|synthesi[sz]ed|widget|metric|cadence|ticker|transcript|PR|diff|runnable|self-contained|logline|bible|beat|modules|the user|executive)\b/i);
    }
  });
  it('names a question and its choices as one would write them', () => {
    expect([nameOf('travel_dates'), nameOf('interval_sec'), nameOf('secret')]).toEqual(['Travel dates', 'Interval, in seconds', 'Secret']);
    expect([hintOf({ key: 'request', description: 'What to watch, e.g. "NVDA", "weather in Tokyo".' }), hintOf({ key: 'topic', description: 'What to research.' }), hintOf({ key: 'stay_days' }), hintOf({ key: 'place', description: 'A very long explanation of what a place is and how to write it' })]).toEqual(['What to watch', 'What to research', 'Stay days', 'Place']);
    expect([choiceName('co-op'), choiceName('with_children'), choiceName('React + TypeScript')]).toEqual(['Co-op', 'With children', 'React + TypeScript']);
  });
  it('leaves blanks out of the message', () => {
    expect(runMessage({ title: 'A' }, [['b', ' ']])).toBe('Run my saved job “A”.');
    expect(missingOf(card.parameters!, { place: ' ' })).toEqual(['place']);
    expect(tookText(96)).toBe('1 min 36 s');
    expect(tookText(1)).toBe('1 second');
  });
});
