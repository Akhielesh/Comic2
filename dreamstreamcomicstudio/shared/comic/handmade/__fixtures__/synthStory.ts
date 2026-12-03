// An invented golden story for the storyboard tests (about 600 words, never a real child's book): three scenes apart
// with "* * *", odd quote marks, speech tags, a whisper and a shout, and one very long sentence. As read pages.

import { synthBook } from './synthBook.js';
import type { HandmadeBook } from '../types.js';

const LONG =
  'They walked past the tall green hedge and the old red gate and the pond with seven ducks and the bench where the man with the big hat always sat reading his paper in the sun, and then they turned left at the bakery.';

const SCENE_ONE = [
  'Once upon a time there was a fox called Pip who lived in a little house at the end of a long lane.',
  'Pip had a best friend called Tam who was a rabbit with very long ears.',
  '"Tam, do you want to go on an adventure?" asked Pip.',
  '"Yes please," said Tam. "Where shall we go?"',
  'Pip thought about it for a long time.',
  '"We could go to the hill where the kites fly," said Pip.',
  'So they packed a bag with apples and bread and a bottle of water.',
  LONG,
  'The sun was warm and the sky was blue and the birds were singing in the trees.',
  '"This is the best day ever!" shouted Tam.',
  'Pip laughed and ran ahead with the bag bouncing on his back.',
  'On the way they met an old goat called Bram who was eating the grass by the road.',
  '"Good morning," said Bram, "where are you two going on such a fine day?"',
  '"We are going to fly a kite on the hill," said Pip.',
  'Bram nodded slowly and told them to watch out for the wind at the top because it was always stronger than you think.',
  'They said thank you and waved goodbye and kept on walking up the path between the flowers.'
];

const SCENE_TWO = [
  'At the top of the hill the wind was very strong.',
  'Pip took out his red kite and Tam held the string.',
  '"Let go now," said Pip.',
  'Tam let go and the kite went up and up and up into the clouds.',
  '"Look how high it is!" said Tam.',
  'Then the string slipped out of her paws.',
  '"Oh no," whispered Tam, "the kite is flying away."',
  'They ran after it down the other side of the hill.',
  'The kite came down in a big tree next to a river.',
  "''We can't reach it,'' said Pip sadly.",
  'Just then a squirrel called Nell poked her head out of the leaves.',
  '"Is this your kite?" asked Nell.',
  '"Yes it is," said Pip and Tam together.',
  'Nell untangled the string and carried the kite down the tree very carefully.',
  'She jumped from branch to branch with the kite held high above her head so it would not tear.',
  '"Thank you so much," said Tam, and she gave Nell the biggest hug a rabbit can give.',
  'Nell said it was no trouble at all because squirrels love climbing more than anything else in the world.',
  'Pip asked if she was hungry and Nell said she was always hungry.'
];

const SCENE_THREE = [
  'The three friends sat by the river and ate the apples and the bread.',
  'Nell told them stories about the forest and the owls and the fish in the river.',
  '"Will you come with us next time?" asked Tam.',
  '"I would like that very much," said Nell.',
  'When the sun began to go down Pip and Tam walked home along the long lane.',
  'They were tired but very happy.',
  'At home Pip put the kite on the shelf next to his bed so he could see it when he woke up.',
  'Tam drew a picture of the hill and the tree and the river and Nell with her bushy tail.',
  'Then they had hot soup for dinner and told the whole story to Pip\'s little brother, who wanted to come next time too.',
  'That night Pip dreamed about kites and squirrels and the big blue sky.',
  '"Goodnight Tam," said Pip.',
  '"Goodnight Pip," said Tam.',
  'And they both fell fast asleep.',
  'The End'
];

/** Lines of a page: a sentence per line. */
const page = (sentences: string[]): string[] => sentences.slice();

/** The golden book: eight pages over three scenes ("* * *" on its own line between scenes), a cover with its title. */
export function goldenBook(): HandmadeBook {
  const pages: string[][] = [
    page(SCENE_ONE.slice(0, 6)),
    page(SCENE_ONE.slice(6, 11)),
    page(SCENE_ONE.slice(11)),
    ['* * *', ...SCENE_TWO.slice(0, 6)],
    page(SCENE_TWO.slice(6, 12)),
    page(SCENE_TWO.slice(12)),
    ['* * *', ...SCENE_THREE.slice(0, 7)],
    page(SCENE_THREE.slice(7))
  ];
  const book = synthBook({ pages, cover: 'The Kite Day' });
  book.names = [
    { id: 'n_pip', name: 'Pip' },
    { id: 'n_tam', name: 'Tam' },
    { id: 'n_nell', name: 'Nell' }
  ];
  book.text = { spelling: 'as_written', tags: 'keep', words: 0, confirmedAt: 1 };
  return book;
}

/** Every word of the golden story, in order (title and marks aside). */
export const GOLDEN_SENTENCES = [...SCENE_ONE, ...SCENE_TWO, ...SCENE_THREE];
export const GOLDEN_LONG = LONG;
