// Answers in the shape openlibrary.org and librivox.org document. The books are made up.

export const SEARCH = {
  numFound: 812,
  start: 0,
  docs: [
    { key: '/works/OL1W', title: 'Guide to the Example', author_name: ['Cy Critic'], first_publish_year: 1990, edition_count: 3, ebook_access: 'no_ebook' },
    {
      key: '/works/OL2W', title: 'The Example', subtitle: 'or, a sample', author_name: ['Ann Author', 'Bo Writer'], first_publish_year: 1890, cover_i: 101, edition_count: 240, ebook_access: 'public',
      language: ['eng', 'fre', 'ger', 'eng', 'zzz'], number_of_pages_median: 220, ratings_average: 4.1234, ratings_count: 300, series_name: ['Samples'], series_position: ['1'],
      id_librivox: ['77'], id_project_gutenberg: ['4242'], id_standard_ebooks: ['ann-author/the-example']
    },
    { key: '/works/OL2W', title: 'The Example' },
    { key: '/works/OL3W', title: 'Example Two', author_name: ['Ann Author'], first_publish_year: 1901, cover_i: -1, ebook_access: 'borrowable', number_of_pages_median: 640, ratings_average: 9, ratings_count: 4 },
    { key: '/works/OL4W', title: 'Example With Little Known', author_name: 'Dee Writer', ebook_access: 'printdisabled' },
    { key: '/authors/OL5A', title: 'Not a work' },
    { title: 'No number' }
  ]
};

export const WORK = {
  key: '/works/OL2W',
  title: 'The Example',
  description: { type: '/type/text', value: 'A person makes a *sample* and learns from it. See [the first one](https://example.org/x).\r\n\r\n----------\r\nAlso contained in:\r\n - [Other](https://openlibrary.org/works/OL9W)' },
  first_sentence: { type: '/type/text', value: 'It was a sample of a day.' },
  subjects: ['Fiction', 'Fiction, general', 'Humorous stories', 'nyt:paperback=2001-01-01', 'Science fiction, general', 'The Example', 'Accessible book', '1900-1950', 'Humorous stories']
};

export const EDITIONS = {
  size: 240,
  entries: [
    {
      key: '/books/OL21M', title: 'The Example', publishers: ['Old House'], publish_date: '1890', languages: [{ key: '/languages/eng' }], number_of_pages: 218, covers: [101, -1],
      table_of_contents: [{ level: 0, label: 'I.', title: 'A beginning', pagenum: '1', type: { key: '/type/toc_item' } }, { title: 'A middle' }, { title: 'An end' }]
    },
    { key: '/books/OL22M', title: 'The Example', publishers: ['New House'], publish_date: 'March 3, 2004', languages: [{ key: '/languages/eng' }], isbn_10: ['0141439475'], physical_format: 'Paperback', covers: [102], number_of_pages: 240 },
    { key: '/books/OL23M', title: "L'Exemple", publishers: ['Maison'], publish_date: '1961', languages: [{ key: '/languages/fre' }], by_statement: 'Ann Author ; translated from the English by Remy Traducteur.', isbn_13: ['9780141439472'] },
    { key: '/books/OL24M', publish_date: 'n.d.' },
    { title: 'No number' }
  ]
};

export const AUDIO = {
  books: [
    { id: '55', title: 'Example', url_librivox: 'https://librivox.org/example-by-someone-else/', totaltime: '01:00:00', authors: [{ first_name: 'Someone', last_name: 'Else' }], sections: [] },
    {
      id: '77', title: 'Example, The', url_librivox: 'http://librivox.org/the-example-by-ann-author/', totaltime: '06:30:00', totaltimesecs: 23400, authors: [{ id: '1', first_name: 'Ann', last_name: 'Author' }],
      sections: [
        { section_number: '1', title: 'A beginning', listen_url: 'http://www.archive.org/download/example_librivox/example_01_author_64kb.mp3', playtime: '1200' },
        { section_number: '2', title: '<b>A middle</b>', listen_url: 'https://www.archive.org/download/example_librivox/example_02_author_64kb.mp3', playtime: '00:20:10' },
        { section_number: '3', title: 'Elsewhere', listen_url: 'https://files.example.net/x.mp3', playtime: '9' }
      ]
    }
  ]
};
export const NO_AUDIO = { error: 'Audiobooks could not be found' };

export const LINE = 'it was a sample of a day and nobody saw it';
export const INSIDE = {
  hits: {
    total: 2,
    hits: [
      { fields: { identifier: ['quotationbook00'], meta_title: ['Quotations'] }, highlight: { text: ['they wrote that {{{it was a sample}}} of something else entirely'] }, edition: { key: '/books/OL90M', title: 'Quotations' } },
      { fields: { identifier: ['example00auth'] }, highlight: { text: ['Chapter one. {{{It was a sample of a day and nobody saw it}}}, except the <i>baker</i> who was up early.'] }, edition: { key: '/books/OL21M', title: 'The Example', ocaid: 'example00auth', authors: [{ key: '/authors/OL1A', name: 'Ann Author' }] } }
    ]
  }
};
export const INSIDE_WORKS = { numFound: 1, docs: [{ ...SEARCH.docs[1], ia: ['other01', 'example00auth'] }] };

const many = (from: number, n: number, by = 'Eve Else') => Array.from({ length: n }, (_, i) => ({ key: `/works/OL${from + i}W`, title: `Company ${i + 1}`, author_name: [by], cover_i: 500 + i, first_publish_year: 1950 + i, number_of_pages_median: 150 + i * 50, ebook_access: 'borrowable' }));
export const LIKE = { numFound: 40, docs: [SEARCH.docs[1], ...many(600, 2, 'Ann Author'), ...many(700, 8)] };
