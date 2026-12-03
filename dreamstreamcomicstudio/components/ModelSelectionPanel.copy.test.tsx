// Default models when the live catalog is unavailable: members read what happens (Auto picks), never an environment
// variable; the server setting is named for admins only (docs/features/cost-optimization.md § Settings speak plainly).
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('../services/modelCatalog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/modelCatalog')>()),
  fetchModelCatalog: vi.fn(async () => ({ models: [], degraded: true }))
}));

const { ModelSelectionPanel } = await import('./ModelSelectionPanel');

describe('ModelSelectionPanel: an unavailable live catalog', () => {
  it('a member reads that Auto picks, with no environment variable', async () => {
    const { container } = render(<ModelSelectionPanel />);
    expect(await screen.findByText('Live models are unavailable right now, so Auto picks for you.')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/OPENROUTER_API_KEY|_API_KEY/);
  });

  it('an admin also reads the server setting to fix it', async () => {
    render(<ModelSelectionPanel admin />);
    expect(await screen.findByText(/Admin: add an OpenRouter key, or set OPENROUTER_API_KEY on the server\./)).toBeInTheDocument();
  });
});
