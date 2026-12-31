import { describe, expect, it } from 'vitest';
import { composeToolset } from './toolset.js';

const menu = (text: string): string[] => composeToolset({ text, max: 12, linked: [], linkedTools: [] });

describe('the medicine leaflet is on the menu when someone asks about a medicine', () => {
  it.each([
    'What does the leaflet say about taking ibuprofen with food?',
    'can i take advil with my warfarin',
    'Does the label for warfarin mention aspirin?',
    'What is the most ibuprofen the label allows in a day?',
    'who should not take naproxen',
    'side effects of metformin',
    'is amoxicillin in shortage',
    'Can I drink alcohol while taking metronidazole?',
    'do my medicines interact with each other',
    'lisinopril and pregnancy',
    'I took too many paracetamol',
    'open my medicines',
    'Read the label of Zolprin',
    'how should I store my insulin'
  ])('%s', (text) => expect(menu(text)).toContain('read_medicine_label'));

  it.each([
    'write a poem about the sea', 'convert 20 dollars to euros', 'how is the weather in April', 'Pfizer stock price today', 'was my aspirin recalled? lot 24A', 'best lithium ion battery for a drill', 'the label of this wine', 'change the label on the button', 'read the label of a yoghurt', 'book a table for two'
  ])('not for \u201c%s\u201d', (text) => expect(menu(text)).not.toContain('read_medicine_label'));
});
