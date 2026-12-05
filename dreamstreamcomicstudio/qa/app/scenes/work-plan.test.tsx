// The `work-plan` QA scene (kids-talk ag-plan): one <main>, the plan of work's card in the real reply rows,
// Approve recorded and never sent anywhere, the allowance view without a dollar, the run under the ActivityLine, and the
// paused plan's Resume and End plan on its card.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { __resetAllowanceStore } from '../../../services/usageAllowance';
import { qaOps, clearQaOps } from '../../../components/comicstudio/testing/qaController';
import scene, { workPlanSceneDoc } from './work-plan';

const NO_DOLLARS = /\$\s?\d/;
const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=work-plan${search}`);

afterEach(() => {
  cleanup();
  __resetAllowanceStore();
  clearQaOps();
  at('');
});

describe('work-plan QA scene', () => {
  it('offers the plan on the allowance: one main, shares not dollars, Approve recorded with its quote', async () => {
    at('');
    render(<scene.Scene />);
    expect(scene.id).toBe('work-plan');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    const card = screen.getByRole('region', { name: 'Plan of work' });
    expect(card.textContent).not.toMatch(NO_DOLLARS);
    expect(screen.getByTestId('work-plan-left').textContent).toBe('62% of your usage left');
    fireEvent.click(screen.getByRole('button', { name: /^Approve · .*, the whole plan of work$/ }));
    await waitFor(() => expect(qaOps().some((op) => op.kind === 'act' && (op.payload as { type?: string }).type === 'approve_work_plan')).toBe(true));
  });

  it('an own key reads dollars and what the key has left', () => {
    at('&who=key');
    render(<scene.Scene />);
    expect(screen.getByTestId('work-plan-left').textContent).toBe('$4.20 left on your key');
  });

  it('running: the ActivityLine leads with the step and draws the run under it', () => {
    at('&state=running&who=key');
    render(<scene.Scene />);
    expect(screen.getByRole('status')).toHaveTextContent('Step 3 of 4 · Drawing pages…');
    expect(document.querySelector('[data-plan-run]')).not.toBeNull();
    expect(screen.queryByRole('button', { name: /^Approve · .*, the whole plan of work$/ })).toBeNull();
  });

  it('paused: the card carries Resume and End plan, recorded with the plan id', async () => {
    at('&state=paused&who=key');
    render(<scene.Scene />);
    expect(screen.getByRole('button', { name: 'End plan' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Resume\b.*, what is left of the plan of work$/ }));
    await waitFor(() =>
      expect(qaOps().some((op) => op.kind === 'act' && (op.payload as { type?: string; planId?: string }).type === 'resume_work_plan' && (op.payload as { planId?: string }).planId === 'wp_qa_plan')).toBe(true)
    );
    expect(workPlanSceneDoc('paused', 'key').workPlan?.stop?.reason).toBe('stopped');
  });
});
