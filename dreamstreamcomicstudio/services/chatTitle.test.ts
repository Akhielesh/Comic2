// @vitest-environment jsdom
// The name a chat gets by itself never says which medicine or illness it is about. A name the person gave stays.
import { describe, expect, it, vi } from 'vitest';

vi.mock('./supabase', () => ({ supabase: {} }));
import { createEmptySession, type ChatTurn } from './chatStorage';
import { deriveSessionTitle, quietTitle } from './chatTitle';

const read = { id: 'a', role: 'assistant', content: 'The label says so.', createdAt: 1, artifacts: [{ type: 'medicine_leaflet', data: {} }] } as unknown as ChatTurn;

describe('a chat about a medicine', () => {
  it('has a neutral name from the first moment', () => {
    expect(deriveSessionTitle('Can I take ibuprofen with my warfarin?')).toBe('Medicine question');
    expect(deriveSessionTitle('A week in Lisbon')).toBe('A week in Lisbon');
  });
  it('gets one once a label was read, whatever the medicine is called', () => {
    const s = createEmptySession({ title: 'What does Zolprin do', titleAuto: true, turns: [read] });
    expect(quietTitle(s).title).toBe('Medicine question');
    expect(quietTitle({ ...s, titleAuto: false }).title).toBe('What does Zolprin do');
    const other = createEmptySession({ title: 'Lisbon', titleAuto: true, turns: [{ ...read, artifacts: [] }] });
    expect(quietTitle(other)).toBe(other);
  });
});
