import { describe, expect, it } from 'vitest';
import { liveToolsBlock } from '../chat.js';
import { resolveTools } from '../tools/registry.js';
import type { ChatTool } from '../tools/types.js';
import { TOOLBOX_SPEC } from './toolbox.js';
import { composeToolset } from './toolset.js';

// Every word of a tool on the menu is sent again on every call of the tool loop. A new field or a longer sentence in a
// tool that rides on every turn is paid for by every question, also "hi": say it shorter, or say it once in chat.ts.
const chars = (t: Pick<ChatTool, 'name' | 'description' | 'parameters'>): number => JSON.stringify({ name: t.name, description: t.description, parameters: t.parameters }).length;
const menu = (text: string): ChatTool[] => resolveTools(composeToolset({ text, max: 13, linked: [], linkedTools: [], savesBoards: true }));
const weight = (text: string): number => menu(text).reduce((sum, t) => sum + chars(t), 0);

const EVERYDAY = [
  'Hi, how are you?', 'What is the capital of Australia?', 'Write a short email to my landlord about a broken heater', 'Explain how photosynthesis works', 'Give me a recipe for lentil soup',
  'Fix this Python function that sums a list', 'Translate good morning into Spanish', 'What should I cook with chicken and rice?', 'Summarize the pros and cons of remote work', 'What is the weather in Boston today?'
];

describe('what the menu weighs', () => {
  it('stays small for a plain message', () => expect(weight('Hi, how are you?')).toBeLessThan(12_900));
  it('stays small over ten everyday questions', () => expect(EVERYDAY.reduce((sum, q) => sum + weight(q), 0) / EVERYDAY.length).toBeLessThan(14_200));
  it('keeps the way to every other tool short', () => expect(chars(TOOLBOX_SPEC)).toBeLessThan(500));
  it('says once, not in every tool, that a source is never made up', () => {
    const names = menu('Hi, how are you?').map((t) => t.name);
    expect(liveToolsBlock(names)).toContain('never invent one');
    expect(JSON.stringify(menu('Hi, how are you?').map((t) => t.parameters))).not.toMatch(/never invent/i);
  });
});
