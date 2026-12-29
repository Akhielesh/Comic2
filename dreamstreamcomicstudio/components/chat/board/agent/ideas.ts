// What to offer on the board bar before anything is typed: things that fit what the board is for and are not on
// it yet, all in words the device can act on without the AI.
import type { Board, TileSummaries } from '../../../../shared/board/types';
import { agendaAnswer } from '../../../../services/board/agenda';
import { parseLocal } from '../../../../services/board/commandGrammar';
import { subjectOf } from '../../../../services/board/retarget';

export interface BoardIdea {
  label: string;
  /** Put in the box, ready to send or finish. Ends with a space when a word is still to come. */
  command: string;
}

const NEW_BOARDS: BoardIdea[] = [
  { label: 'My day', command: 'A board for my day' },
  { label: 'My spending', command: 'A board for my spending' },
  { label: 'A trip', command: 'Plan a trip to ' },
  { label: 'Studying', command: 'A board for my studying' },
  { label: 'The markets', command: 'A board for the markets' }
];

const add = (label: string, command = `Add ${label.charAt(0).toLowerCase()}${label.slice(1)}`): BoardIdea => ({ label, command });

const forBoard = (board: Board): BoardIdea[] => {
  const subject = subjectOf(board);
  const place = subject?.kind === 'place' ? subject.name : board.purpose?.kind === 'trip' ? board.purpose.subject : undefined;
  if (place) {
    return [
      add('A packing list', `Add a packing list for ${place}`), add('The weather', `Add the weather in ${place}`), add('Restaurants', `Add restaurants in ${place}`),
      add('My bookings'), add('A countdown', 'Add a countdown to '), { label: 'Another place', command: 'Make this about ' }
    ];
  }
  switch (board.purpose?.kind) {
    case 'money':
      return [add('Upcoming bills'), add('My subscriptions'), add('Spending by category'), add('A note')];
    case 'kitchen':
      return [add('A shopping list'), add('My meal plan'), add('My recipes'), add('Videos', 'Add videos about ')];
    case 'study':
      return [add('My deadlines'), add('Flashcards'), add('My study week'), add('Videos', 'Add videos about ')];
    case 'inbox':
      return [add('My important emails'), add('My calendar'), add('A checklist')];
    case 'health':
      return [add('My streaks'), add('My habits'), add('A note')];
    case 'day':
      return [add('My calendar'), add('A checklist'), add('My important emails'), add('The weather', 'Add weather in ')];
  }
  if (board.purpose?.kind === 'markets' || subject?.kind === 'asset' || board.tiles.some((t) => /^(get_stock|crypto_price|compare_stocks)$/.test(t.tool))) {
    return [add('Fear and greed'), add('Bitcoin'), add('My holdings'), { label: 'Sort by change', command: 'Sort by change' }, add('A stock', 'Add ')];
  }
  return [{ label: 'My spending', command: 'Track my spending' }, add('My calendar'), add('My important emails'), add('A checklist'), add('The weather', 'Add weather in ')];
};

const DUE: BoardIdea = { label: 'What is due this week', command: 'What is due this week' };

/** At most `max`, without anything the board already has. */
export const boardIdeas = (board: Board | null, max = 4, summaries: TileSummaries = {}): BoardIdea[] => {
  if (!board) return NEW_BOARDS.slice(0, max);
  const due = agendaAnswer(DUE.command, board, summaries, new Date())?.tileIds.length ? [DUE] : [];
  return [...due, ...forBoard(board)]
    .filter((i) => i === DUE || i.command.endsWith(' ') || parseLocal(i.command, board).kind === 'ops' || /^sort/i.test(i.command))
    .slice(0, max);
};
