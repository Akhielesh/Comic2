// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { AgentActivityArtifact, SwarmTraceArtifact } from '../../../apiTypes';
import { AgentActivityCard } from './AgentActivityCard';
import { SwarmTraceCard } from './SwarmTraceCard';
import { readSteps, readSwarm, spanOf, tookWords } from './data/workModel';
import { DensityProvider } from './kit';

afterEach(cleanup);
const T = 1_700_000_000_000;
const swarm: SwarmTraceArtifact = {
  goal: 'A weekend away',
  agents: [
    { id: 'news', name: 'News', task: 'Strikes', status: 'done', startedAt: T, endedAt: T + 4_000, summary: 'None found.', flags: ['no_sources'], toolEvents: [{ tool: 'web_search', query: 'strikes', ok: true }] },
    { id: 'places', name: 'Places', task: 'What is open', status: 'running', startedAt: T + 1_000 },
    { id: 'money', name: 'Money', task: 'What it costs', status: 'pending' }
  ]
};

describe('agents and tools at work', () => {
  it('says how many are done and who is still at it', () => {
    const now = readSwarm(swarm, T + 9_000);
    expect(now.say).toBe('1 of 3 are done. Places is still at work.');
    expect(spanOf(now.workers, T + 9_000)).toEqual({ from: T, to: T + 9_000 });
    expect([tookWords(400), tookWords(38_000), tookWords(125_000)]).toEqual(['1 s', '38 s', '2 min 5 s']);
  });

  it('names the one that did not finish, and does not leave a silent one running for ever', () => {
    const ended = { ...swarm, agents: [{ ...swarm.agents[0] }, { ...swarm.agents[1], status: 'error' as const, endedAt: T + 5_000 }] };
    expect(readSwarm(ended, T + 9_000).say).toBe('2 agents worked on this together. Places did not finish.');
    const lost = readSwarm({ ...swarm, agents: swarm.agents.slice(0, 2) }, T + 3_600_000);
    expect([lost.running, lost.workers[1].state]).toEqual([false, 'silent']);
    expect(lost.say).toContain('1 part never reported back.');
  });

  it('tells what the lookups are doing now, then what was used', () => {
    const data: AgentActivityArtifact = { steps: [{ tool: 'web_search', query: 'ferries', status: 'done', round: 0 }, { tool: 'read_url', status: 'running', round: 1, startedAt: T }] };
    expect(readSteps(data, T + 1).say).toBe('Reading a page.');
    expect(readSteps({ done: true, steps: [data.steps[0], { tool: 'get_weather', status: 'error', summary: 'No answer', round: 1 }] }, T).say).toBe('Used web search. 1 lookup did not work.');
  });

  it('opens a part to what it found and what to know about it', () => {
    render(<SwarmTraceCard data={{ goal: 'A weekend away', agents: [swarm.agents[0]] }} />);
    const row = screen.getByRole('button', { name: /News/ });
    expect(row.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(row);
    expect(screen.getByText('No source was named.')).toBeTruthy();
    expect(screen.getByText('Web search: strikes')).toBeTruthy();
  });

  it('draws old saved cards, which have no times, and says so', () => {
    const { container } = render(<AgentActivityCard data={{ done: true, steps: [{ tool: 'web_search', status: 'done' }, { tool: 'get_news', status: 'done' }] }} />);
    expect(screen.getByText('The times were not kept')).toBeTruthy();
    expect(container.querySelector('[data-lane]')).toBeNull();
    cleanup();
    render(<DensityProvider value="compact"><AgentActivityCard data={{ done: true, steps: [{ tool: 'web_search', status: 'done' }, { tool: 'get_news', status: 'done' }] }} /></DensityProvider>);
    expect(screen.getByText('Used web search and news.')).toBeTruthy();
    expect(render(<AgentActivityCard data={{ steps: [] }} />).container.innerHTML).toBe('');
  });
});
