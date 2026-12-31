// The deck shown in the gallery: a short talk with real figures and where each one comes from.
import type { DeckDraftArtifact } from '../../../apiTypes';

type Story = NonNullable<DeckDraftArtifact['story']>;

const SEABED = { name: 'Nippon Foundation-GEBCO Seabed 2030, April 2026', url: 'https://seabed2030.org/2026/04/20/global-seabed-mapping-reaches-new-milestone-as-five-million-square-kilometres-added-in-a-year/' };
const NOAA = { name: 'NOAA Ocean Exploration', url: 'https://oceanexplorer.noaa.gov/' };

export const deckSampleStory: Story = {
  v: 1,
  title: 'The map we never finished',
  argues: 'Most of the sea floor has never been measured. Ships that already sail could finish the job.',
  size: '16:9',
  look: 'harbour',
  slides: [
    {
      id: 's1',
      title: 'The map we never finished',
      say: 'Most of the sea floor has never been measured. Ships that already sail could finish the job.',
      picture: { alt: 'A drawing of a folded paper map with a ladder leaning on it', url: '/assets/original-looks/night-atlas.webp', width: 480, height: 360, credit: 'Drawing: DreamStream sample library' },
      notes: 'Start with a question: how much of the floor of the sea do you think we have mapped? Wait for a few guesses before you go on.',
    },
    {
      id: 's2',
      title: 'Less than a third of the sea floor has been mapped',
      figures: [{ value: '28.7%', label: 'of the sea floor measured to a modern standard', note: 'In April 2026' }],
      say: 'The rest is an estimate, drawn from the pull of the sea on satellites. On that map a whole hill can be missing.',
      sources: [SEABED],
      notes: 'The satellite map has a detail of about six kilometres. Say that number out loud: a town would not show on it.',
    },
    {
      id: 's3',
      title: 'The map has grown almost five times in nine years',
      chart: { type: 'bar', labels: ['2017', '2024', '2025', '2026'], series: [{ name: 'Mapped', values: [6, 26.1, 27.3, 28.7] }], after: '%', highlight: '2026', reading: 'From 6% when the project began to 28.7% now.' },
      say: 'Almost five million square kilometres were added in the last year.',
      sources: [SEABED],
      notes: 'Each bar is the share of the whole sea floor measured to a modern standard. The years between 2017 and 2024 are not shown.',
    },
    {
      id: 's4',
      title: 'It is dark almost all the way down',
      table: {
        head: ['Zone', 'From', 'To', 'What it is like'],
        rows: [
          ['Sunlight', '0 m', '200 m', 'Light enough for plants to grow'],
          ['Twilight', '200 m', '1,000 m', 'Faint light, no plants'],
          ['Midnight', '1,000 m', '4,000 m', 'No sunlight at all'],
          ['Abyss', '4,000 m', '6,000 m', 'Close to freezing'],
          ['Trenches', '6,000 m', '10,935 m', 'The deepest places on Earth'],
        ],
      },
      sources: [NOAA],
      notes: 'Light and radar do not reach the bottom. Sound does, and it comes back. That is why the work needs ships.',
    },
    {
      id: 's5',
      title: 'It took 52 years for people to go back to the deepest point',
      steps: [
        { when: '1960', name: 'Trieste', detail: 'Jacques Piccard and Don Walsh reach the bottom of the Mariana Trench.' },
        { when: '2012', name: 'Deepsea Challenger', detail: 'James Cameron goes down alone.' },
        { when: '2017', name: 'Seabed 2030 starts', detail: 'One shared map begins, with 6% filled in.' },
        { when: '2019', name: 'Limiting Factor', detail: 'Victor Vescovo dives in a craft built to do it again.' },
      ],
      sources: [NOAA],
      notes: 'The point is not the dives. It is that a map lets the rest of us see what is down there.',
    },
    {
      id: 's6',
      title: 'Two ways to fill in the rest',
      sides: [
        { name: 'Send survey ships', points: ['Built for this work', 'Go straight to the gaps', 'There are few of them'] },
        { name: 'Ask ships that already sail', points: ['At sea every day', 'A small logger on board does the work', 'Follow their own routes, not the gaps'] },
      ],
      notes: 'We need both. The second can start with ships that are already at sea.',
    },
    {
      id: 's7',
      title: 'Why it matters',
      quote: { text: 'We have better maps of the surface of Mars and the moon than we do of the bottom of the ocean.', who: 'Gene Feldman, oceanographer, NASA' },
      sources: [{ name: 'Saildrone, Why we know more about other planets than our own', url: 'https://www.saildrone.com/news/know-more-other-planets-than-earths-oceans' }],
    },
    {
      id: 's8',
      title: 'Every ship can add a line to the map',
      points: [{ text: 'Carry a data logger on your next crossing' }, { text: 'Publish the surveys you already own' }, { text: 'Ask your port to do the same' }],
      notes: 'End on the first point: it is the smallest thing anyone in this room can do.',
    },
  ],
};

export const deckDraftDemo: DeckDraftArtifact = { draftId: 'draft-demo-deck', story: deckSampleStory, governed: true };

/** The answer to "Redo slide 6 of the deck": it waits to be put in that deck. */
export const deckAdditionDemo: DeckDraftArtifact = {
  draftId: 'draft-demo-deck-part',
  into: { deck: deckSampleStory.title, slide: 6, how: 'replace' },
  story: {
    v: 1,
    title: deckSampleStory.title,
    size: '16:9',
    look: 'harbour',
    slides: [
      {
        id: 's1',
        title: 'Ships that already sail can fill the gaps',
        steps: [
          { name: 'Fit a logger', detail: 'A small box on a ship that already has an echo sounder' },
          { name: 'Sail as usual', detail: 'The depth is written down along the way' },
          { name: 'Send it in', detail: 'The track is added to the shared map' },
        ],
        notes: 'Survey ships go where the gaps are. Everyone else can help on the way to somewhere.',
      },
    ],
  },
  governed: true,
};

// A deck saved before slides had layouts: parts placed by hand, two of them on top of each other.
const oldText = (id: string, rect: [number, number, number, number], role: 'title' | 'subtitle' | 'body' | 'caption', lines: string[], bullet = false) => ({
  kind: 'text' as const,
  id,
  rect,
  layer: 'content' as const,
  role,
  paragraphs: lines.map((text) => ({ runs: [{ text }], ...(bullet ? { bullet: true } : {}) })),
});
export const deckOlderDemo: DeckDraftArtifact = {
  draftId: 'draft-demo-deck-older',
  deck: {
    v: 1,
    title: 'Northwind studio, season one',
    size: '16:9',
    theme: { preset: 'light', accent: '#2346DE' },
    slides: [
      { id: 's1', layout: 'title', elements: [{ kind: 'shape', id: 'band', rect: [0, 0.82, 1, 0.18], layer: 'background', shape: 'rect', fill: '#2346DE' }, oldText('t1', [0.08, 0.3, 0.84, 0.2], 'title', ['Season one']), oldText('t2', [0.08, 0.52, 0.84, 0.1], 'subtitle', ['Northwind studio, opening review'])] },
      {
        id: 's2',
        layout: 'content',
        notes: 'Lead with the RSVP numbers, then the press list.',
        elements: [
          oldText('h2', [0.06, 0.06, 0.88, 0.12], 'title', ['What we shipped']),
          oldText('b2', [0.06, 0.24, 0.42, 0.66], 'body', ['New studio space open', 'Six-episode first season', '312 RSVPs for the opening'], true),
          { kind: 'chart', id: 'c2', rect: [0.4, 0.2, 0.54, 0.7], layer: 'content', chart: 'bar', title: 'RSVPs by week', categories: ['W1', 'W2', 'W3', 'W4'], series: [{ name: 'RSVPs', values: [40, 72, 96, 104] }] },
        ],
      },
      {
        id: 's3',
        layout: 'content',
        elements: [
          oldText('h3', [0.06, 0.06, 0.88, 0.12], 'title', ['Budget']),
          {
            kind: 'table',
            id: 'tb3',
            rect: [0.06, 0.24, 0.88, 0.5],
            layer: 'content',
            header: true,
            rows: [['Line', 'Planned', 'Spent'], ['Fit-out', '48k', '45k'], ['Launch', '12k', '13k']].map((row) => ({ cells: row.map((text) => ({ runs: [{ text }] })) })),
          },
          oldText('cap3', [0.06, 0.8, 0.88, 0.08], 'caption', ['Figures in thousands, as of the opening week.']),
        ],
      },
    ],
  },
  overlaps: [{ slideId: 's2', pairs: [{ a: 'b2', b: 'c2', area: 0.0528 }] }],
  governed: true,
};

/** Right to left, words longer than a line, figures without a source and a picture nobody found. */
export const deckHardDemo: DeckDraftArtifact = {
  draftId: 'draft-demo-deck-hard',
  noPicture: ['s3'],
  story: {
    v: 1,
    title: 'كيف نقسم السنة',
    argues: 'اثنا عشر شهرا، وأيامها لا تتساوى.',
    size: '16:9',
    look: 'classroom',
    slides: [
      { id: 's1', title: 'كيف نقسم السنة', say: 'اثنا عشر شهرا، وأيامها لا تتساوى.' },
      { id: 's2', title: 'سبعة أشهر فيها واحد وثلاثون يوما', chart: { type: 'share', labels: ['٣١ يوما', '٣٠ يوما', '٢٨ أو ٢٩ يوما'], series: [{ name: 'أشهر', values: [7, 4, 1] }] } },
      { id: 's3', title: 'Und das längste Wort?', picture: { alt: 'A dictionary', search: 'open dictionary' }, points: [{ text: 'Rindfleischetikettierungsüberwachungsaufgabenübertragungsgesetz' }, { text: 'Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft' }] },
      { id: 's4', title: 'شكرا', points: [{ text: 'اسألوا ما شئتم' }] },
    ],
  },
  governed: true,
};
