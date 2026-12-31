// A workbook that is still arriving. The first rows are enough to show it; the rest comes in while somebody reads, and who
// draws it is told a few times a second.
import { BookCells, type SheetCells, type SheetPart } from '../../../packages/platform-read/src/cells';
import type { TableFacts, TableOptions } from '../../../packages/platform-read/src/readTables';
import type { ReaderClient } from '../../../services/reader/readerClient';
import { ReaderError } from '../../../services/reader/types';

/** Rows are drawn again this often while they arrive. */
const TELL_MS = 220;

export type BookState = { at: 'reading' } | { at: 'whole' } | { at: 'broken'; say: string };

export class SheetBook {
  /** The short date of a workbook is written the way this device writes one. */
  readonly cells = new BookCells(typeof navigator === 'undefined' ? undefined : navigator.language);
  facts: TableFacts | null = null;
  state: BookState = { at: 'reading' };
  /** Goes up whenever there is something new to draw. */
  version = 0;
  private readonly listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(readonly csv: boolean) {}

  readonly subscribe = (on: () => void): (() => void) => {
    this.listeners.add(on);
    return () => void this.listeners.delete(on);
  };
  readonly now = (): number => this.version;

  private tell(soon = false): void {
    const go = (): void => {
      this.timer = null;
      this.version += 1;
      for (const on of this.listeners) on();
    };
    if (soon) {
      if (this.timer) clearTimeout(this.timer);
      return go();
    }
    this.timer ??= setTimeout(go, TELL_MS);
  }

  take(part: SheetPart): void {
    this.cells.take(part);
    this.tell();
  }
  finish(facts: TableFacts): void {
    this.facts = facts;
    this.state = { at: 'whole' };
    this.tell(true);
  }
  fail(say: string): void {
    this.state = { at: 'broken', say };
    this.tell(true);
  }
  end(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.listeners.clear();
  }
}

interface Opening {
  csv: boolean;
  signal?: AbortSignal;
  progress?(done: number): void;
}

/** Gives the book as soon as the sheet somebody sees first has rows. What goes wrong after that is said beside the rows. */
const stream = (csv: boolean, run: (part: (p: SheetPart) => void) => Promise<unknown>): Promise<SheetBook> =>
  new Promise((resolve, reject) => {
    const book = new SheetBook(csv);
    let shown = false;
    const show = (): void => {
      if (!shown) resolve(book);
      shown = true;
    };
    run((part) => {
      book.take(part);
      if ((part.what === 'rows' && part.rows.sheet === book.cells.head.active) || (part.what === 'foot' && part.sheet === book.cells.head.active)) show();
    }).then(
      (facts) => {
        book.finish((facts as TableFacts | undefined) ?? { format: 'csv', left: [] });
        show();
      },
      (error: unknown) => {
        if (!shown || (error as Error | null)?.name === 'AbortError') return reject(error);
        book.fail(error instanceof ReaderError && error.trouble === 'too-large' ? 'The rest of this file is too large to show here.' : 'The rest of this file could not be read.');
      }
    );
  });

const openBook = (client: ReaderClient, options: Omit<TableOptions, 'progress'>, { csv, ...io }: Opening): Promise<SheetBook> => stream(csv, (part) => client.run('tables', options, { ...io, part }));
/** A list of alike objects in a JSON file, as a sheet. */
const openJsonTable = (client: ReaderClient, options: { lines?: boolean; path: string; name: string }, io: Omit<Opening, 'csv'>): Promise<SheetBook> => stream(true, (part) => client.run('json-table', options, { ...io, part }));

/** How the file is read: only words with something between the columns leave a choice. */
export type Reading = Pick<TableOptions, 'delimiter' | 'encoding' | 'decimal'>;

/** One open file of tables, and the way to read it once more in another way. */
export class SheetDoc {
  private readonly listeners = new Set<() => void>();
  private unsubscribe: () => void;
  private turn = 0;
  private stop: AbortController | null = null;

  private constructor(
    private readonly client: ReaderClient,
    public book: SheetBook,
    readonly name: string
  ) {
    this.unsubscribe = book.subscribe(this.tell);
  }

  /** `told`: somebody chose how it is read. */
  static async open(client: ReaderClient, name: string, { told, ...io }: { csv: boolean; signal?: AbortSignal; progress?(done: number): void; told?(how: Reading): void }): Promise<SheetDoc> {
    const doc = new SheetDoc(client, await openBook(client, {}, io), name);
    doc.told = told;
    return doc;
  }
  private told?: (how: Reading) => void;
  static async fromJson(client: ReaderClient, options: { lines?: boolean; path: string; name: string }, signal?: AbortSignal): Promise<SheetDoc> {
    return new SheetDoc(client, await openJsonTable(client, options, { signal }), options.name);
  }

  readonly subscribe = (on: () => void): (() => void) => {
    this.listeners.add(on);
    return () => void this.listeners.delete(on);
  };
  readonly now = (): number => this.turn;
  private readonly tell = (): void => {
    this.turn += 1;
    for (const on of this.listeners) on();
  };

  /** What somebody chose of it so far. */
  private how: Reading = {};
  async reread(change: Reading): Promise<void> {
    this.stop?.abort();
    const stop = (this.stop = new AbortController());
    const how = { ...this.how, ...change };
    const book = await openBook(this.client, how, { csv: this.book.csv, signal: stop.signal });
    if (stop.signal.aborted) return book.end();
    this.unsubscribe();
    this.book.end();
    this.book = book;
    this.how = how;
    this.told?.(change);
    this.unsubscribe = book.subscribe(this.tell);
    this.tell();
  }

  private readonly pictures = new Map<string, Promise<string | null>>();
  /** An address of our own for a picture of the file; null when it is of a kind that is not shown. */
  picture(part: string): Promise<string | null> {
    let known = this.pictures.get(part);
    if (!known) {
      known = this.client.run('table-picture', { part }).then(
        (kept) => (kept ? URL.createObjectURL(new Blob([kept.bytes as BlobPart], { type: kept.mime })) : null),
        () => null
      );
      this.pictures.set(part, known);
    }
    return known;
  }

  /** Settles when more of a sheet is there; null when all of it is. */
  more(sheet: SheetCells): Promise<void> | null {
    if (sheet.foot || this.book.state.at !== 'reading') return null;
    return new Promise((resolve) => {
      const off = this.subscribe(() => {
        off();
        resolve();
      });
    });
  }

  /** `keep` leaves the worker running for whoever opened this. */
  end(keep = false): void {
    this.stop?.abort();
    this.unsubscribe();
    this.book.end();
    for (const one of this.pictures.values()) void one.then((url) => url && URL.revokeObjectURL(url));
    this.pictures.clear();
    if (!keep) this.client.end();
  }
}
