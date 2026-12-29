// Spaces built on what the person adds themselves: what is there on the first visit, before any of their own rows are.
import type { StartingSpace } from './startingSpaces';
import type { NewTile } from '../../../shared/board/types';
import { personalTileSize, personalTool } from './data/personalTiles';

const mine = (tool: string, view: string, o: { sectionId?: string; size?: NewTile['size'] } = {}): StartingSpace['tiles'][number] => ({
  tool, args: { view }, density: 'compact', size: o.size ?? personalTileSize(tool, view), label: personalTool(tool)?.views.find((v) => v.view === view)?.label, ...(o.sectionId ? { sectionId: o.sectionId } : {})
});

export const PERSONAL_SPACES: StartingSpace[] = [
  {
    id: 'space-money', name: 'Money', icon: 'wallet', group: 'personal', description: 'What you spent, what is coming, and what is left this month.',
    purpose: { kind: 'money', source: 'you' }, sections: [{ id: 'month', title: 'This month' }, { id: 'ahead', title: 'Coming up' }],
    tiles: [mine('my_money', 'month', { sectionId: 'month' }), mine('my_money', 'activity', { sectionId: 'month' }), mine('my_money', 'categories', { sectionId: 'month', size: 'l' }), mine('my_money', 'upcoming', { sectionId: 'ahead' }), mine('my_money', 'recurring', { sectionId: 'ahead' })]
  },
  {
    id: 'space-trip', name: 'Trip', icon: 'plane', group: 'personal', description: 'Bookings, days, packing and spending for one trip, in one place.',
    purpose: { kind: 'trip', source: 'you' }, sections: [{ id: 'plan', title: 'The plan' }, { id: 'ready', title: 'Getting ready' }],
    tiles: [mine('my_trip', 'today', { sectionId: 'plan' }), mine('my_trip', 'timeline', { sectionId: 'plan' }), mine('my_trip', 'bookings', { sectionId: 'plan' }), mine('my_trip', 'packing', { sectionId: 'ready' }), mine('my_trip', 'budget', { sectionId: 'ready' })]
  },
  {
    id: 'space-kitchen', name: 'Kitchen', icon: 'utensils', group: 'personal', description: 'The week\u2019s dinners, the recipe you are cooking, and one shopping list.',
    purpose: { kind: 'kitchen', source: 'you' },
    tiles: [mine('my_kitchen', 'week'), mine('my_kitchen', 'shopping', { size: 'l' }), mine('my_kitchen', 'recipe')]
  },
  {
    id: 'space-study', name: 'Study', icon: 'book', group: 'personal', description: 'What is due, the cards for today, and the time you put in.',
    purpose: { kind: 'study', source: 'you' },
    tiles: [mine('my_study', 'next'), mine('my_study', 'week'), mine('my_study', 'cards'), mine('my_study', 'deadlines', { size: 'l' })]
  },
  {
    id: 'space-inbox', name: 'Inbox', icon: 'mail', group: 'personal', description: 'The few emails that need you, and what you owe people.',
    purpose: { kind: 'inbox', source: 'you' },
    tiles: [mine('important_mail', 'list'), mine('my_pad', 'checklist', { size: 'l' })]
  },
  {
    id: 'space-day', name: 'My day', icon: 'sun', group: 'personal', description: 'What to do, what to eat, what is due, and a page to write on.',
    purpose: { kind: 'day', source: 'you' },
    tiles: [mine('my_pad', 'checklist'), mine('my_study', 'next'), mine('my_pad', 'note'), mine('my_kitchen', 'week', { size: 'm' }), mine('my_habits', 'today'), mine('my_pad', 'countdown')]
  },
  {
    id: 'space-health', name: 'Habits', icon: 'heart', group: 'personal', description: 'Small things done often, counted by the week.',
    purpose: { kind: 'health', source: 'you' },
    tiles: [mine('my_habits', 'today'), mine('my_habits', 'streaks'), mine('my_habits', 'trend')]
  },
  {
    id: 'space-investing', name: 'Investing', icon: 'chart', group: 'personal', description: 'What you hold and what it adds up to at the latest prices.',
    purpose: { kind: 'markets', source: 'you' },
    tiles: [mine('my_holdings', 'summary'), mine('my_pad', 'note'), mine('my_holdings', 'lots')]
  }
];
