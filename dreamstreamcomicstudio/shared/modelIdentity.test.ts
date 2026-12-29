import { describe, expect, it } from 'vitest';
import { modelKey, sameModel } from './modelIdentity';

describe('sameModel', () => {
  it.each([
    ['anthropic/claude-sonnet-4.5', 'anthropic/claude-sonnet-4.5-20250929'],
    ['openai/gpt-4o-mini', 'openai/gpt-4o-mini-2024-07-18'],
    ['OpenAI/GPT-4o', 'openai/gpt-4o'],
    ['x-ai/grok-4:nitro', 'x-ai/grok-4'],
    ['x-ai/grok-4:online', 'x-ai/grok-4:floor']
  ])('%s is %s', (a, b) => expect(sameModel(a, b)).toBe(true));

  it.each([
    ['meta-llama/llama-3.3-70b-instruct:free', 'meta-llama/llama-3.3-70b-instruct'],
    ['anthropic/claude-sonnet-4', 'anthropic/claude-sonnet-4.5'],
    ['', ''],
    [undefined, 'openai/gpt-4o']
  ])('%s is not %s', (a, b) => expect(sameModel(a, b)).toBe(false));

  it('keeps :free on a dated id', () => {
    expect(modelKey('acme/m-20250101:free')).toBe('acme/m:free');
  });
});
