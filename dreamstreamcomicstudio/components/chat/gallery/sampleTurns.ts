import type { ChatTurn } from '../../../services/chatStorage';

// The Gallery's samples of what an answer says about itself (TurnActivity, ReadFirst, TurnNote).

const answer = (id: string, turn: Partial<ChatTurn>): ChatTurn => ({
  id, role: 'assistant', createdAt: 0, content: '', model: 'vendor/fixture-large', durationMs: 21_000, ...turn
});

/** Two tries at a calculation went wrong before the third worked: the bars say it, and nothing else does. */
export const SAMPLE_GOT_PAST = answer('got-past', {
  content: 'The tank holds **412 litres** when it is full to the overflow, and 388 litres at the marked line.',
  toolEvents: [
    { tool: 'web_search', ok: true, query: 'standard tank dimensions', summary: '6 results' },
    { tool: 'run_python', ok: false, summary: 'Python error: name "r" is not defined' },
    { tool: 'run_python', ok: false, summary: 'Python error: division by zero' },
    { tool: 'run_python', ok: true, summary: '412.3, 388.1' }
  ],
  notices: [
    { tool: 'run_python', level: 'error', message: 'Python error' },
    { tool: 'run_python', level: 'error', message: 'Python error' }
  ]
});

/** Something is missing from the answer, and the person can put it right. */
export const SAMPLE_READ_FIRST = answer('read-first', {
  content: 'Of the four companies you named, two are up this week. **Northwind** leads with a rise of 3.2 percent.',
  toolEvents: [
    { tool: 'get_stock', ok: true, query: 'Northwind', summary: '42.10, up 3.2%' },
    { tool: 'get_stock', ok: false, query: 'Fabrikam', summary: 'No quote' },
    { tool: 'generate_image', ok: false, summary: 'No key' }
  ],
  notices: [
    { tool: 'get_stock', level: 'warn', message: 'No live price for Fabrikam and Contoso, so they are left out.' },
    { tool: 'generate_image', level: 'warn', message: 'No image-generation key', fix: 'Add an image key in Settings → API Configuration.' }
  ]
});

/** Out of steps: how far it got, and the way to go on. */
export const SAMPLE_UNFINISHED = answer('unfinished', {
  content: 'I compared five of the eight routes. The coast road is the fastest so far, at 2 hours 40 minutes.',
  toolEvents: [
    ...Array.from({ length: 5 }, (_, i) => ({ tool: 'get_route', ok: true, summary: `Route ${i + 1}` })),
    { tool: 'read_url', ok: false, summary: 'The page did not open' },
    ...Array.from({ length: 3 }, () => ({ tool: 'web_search', ok: true, summary: '8 results' }))
  ],
  notices: [{ tool: 'step_limit', level: 'warn', message: 'This answer used all 9 of its steps, so it may not be finished. Ask it to continue for the rest.' }]
});
