// The Python packages this app ships itself, next to the ones Pyodide lists in its own lock file.
//
// Pyodide's list has numpy, pandas, matplotlib, Pillow, lxml and a few hundred more, but nothing that writes an Excel
// workbook, a Word document, slides or a PDF. These wheels do. All are pure Python under licences that allow commercial
// use (server/assets/python/README.md), kept in the repository and checked by hash before they are loaded, so making a
// spreadsheet needs no network at all.
//
// They are added to the lock file the worker hands to Pyodide, so one loader installs everything, with its dependencies.
//
// The interpreter's process has no network. A package of Pyodide's list that is not on disk yet is fetched here, by the
// server, checked against the lock file and put next to Pyodide, where the interpreter may read it.

import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface ShippedWheel {
  /** The package's name in the lock file. */
  name: string;
  version: string;
  file: string;
  sha256: string;
  /** What a script imports. */
  imports: string[];
  /** Lock-file names, ours or Pyodide's. */
  depends: string[];
}

export const SHIPPED_WHEELS: readonly ShippedWheel[] = [
  {
    name: 'et-xmlfile', version: '2.0.0', file: 'et_xmlfile-2.0.0-py3-none-any.whl',
    sha256: '7a91720bc756843502c3b7504c77b8fe44217c85c537d85037f0f536151b2caa', imports: ['et_xmlfile'], depends: []
  },
  {
    name: 'openpyxl', version: '3.1.5', file: 'openpyxl-3.1.5-py2.py3-none-any.whl',
    sha256: '5282c12b107bffeef825f4617dc029afaf41d0ea60823bbb665ef3079dc79de2', imports: ['openpyxl'], depends: ['et-xmlfile']
  },
  {
    name: 'xlsxwriter', version: '3.3.7', file: 'xlsxwriter-3.3.7-py3-none-any.whl',
    sha256: '84de3a3305e003b4d5a8dfaa48af9b62dc0f3c8a216bda967d032e9e6ec738ae', imports: ['xlsxwriter'], depends: []
  },
  {
    name: 'python-docx', version: '1.2.0', file: 'python_docx-1.2.0-py3-none-any.whl',
    sha256: '3fd478f3250fbbbfd3b94fe1e985955737c145627498896a8a6bf81f4baf66c7', imports: ['docx'], depends: ['lxml', 'typing-extensions']
  },
  {
    name: 'python-pptx', version: '1.0.2', file: 'python_pptx-1.0.2-py3-none-any.whl',
    sha256: '160838e0b8565a8b1f67947675886e9fea18aa5e795db7ae531606d68e785cba', imports: ['pptx'], depends: ['lxml', 'pillow', 'xlsxwriter', 'typing-extensions']
  },
  {
    name: 'reportlab', version: '4.5.1', file: 'reportlab-4.5.1-py3-none-any.whl',
    sha256: '06fce8cb56c83307cfa4909cdf4e6a2ddbb44e5d6ef4d2edca896d7e9769f091', imports: ['reportlab'], depends: ['pillow', 'charset-normalizer']
  },
  {
    name: 'pypdf', version: '7.4.2', file: 'pypdf-7.4.2-py3-none-any.whl',
    sha256: '50c057d2928b337757944aff50d9da4f72666381f9f94f3684f490f1380bd3f7', imports: ['pypdf'], depends: []
  },
  {
    name: 'seaborn', version: '0.13.2', file: 'seaborn-0.13.2-py3-none-any.whl',
    sha256: '636f8336facf092165e27924f223d3c62ca560b1f2bb5dff7ab7fad265361987', imports: ['seaborn'], depends: ['numpy', 'pandas', 'matplotlib']
  },
  {
    name: 'tabulate', version: '0.10.0', file: 'tabulate-0.10.0-py3-none-any.whl',
    sha256: 'f0b0622e567335c8fabaaa659f1b33bcb6ddfe2e496071b743aa113f8774f2d3', imports: ['tabulate'], depends: []
  }
];

/**
 * In Pyodide's list and never loaded, whatever a script asks for: its licence (AGPL) does not suit this app. Taken out of
 * the lock file, so no way of asking finds it.
 */
export const WITHHELD_PACKAGES: readonly string[] = ['pymupdf'];
export const WITHHELD_IMPORTS: readonly string[] = ['pymupdf', 'fitz'];

/** Something a script often reaches for that is not here, and what does the job instead. */
export const INSTEAD_OF: Readonly<Record<string, string>> = {
  fitz: 'pypdf reads and joins PDFs, reportlab makes them',
  pymupdf: 'pypdf reads and joins PDFs, reportlab makes them',
  fpdf: 'reportlab makes PDFs',
  weasyprint: 'reportlab makes PDFs',
  pdfkit: 'reportlab makes PDFs',
  xhtml2pdf: 'reportlab makes PDFs',
  PyPDF2: 'pypdf is the same package under its new name',
  pdfplumber: 'pypdf reads the text of a PDF',
  pdf2image: 'pypdf reads the text of a PDF; pages cannot be drawn as pictures here',
  docx2pdf: 'write the PDF directly with reportlab',
  fastparquet: 'pyarrow reads and writes parquet',
  plotly: 'matplotlib or seaborn draw charts',
  xlwt: 'openpyxl writes .xlsx workbooks',
  xlwings: 'openpyxl writes .xlsx workbooks',
  cairosvg: 'matplotlib saves a drawing as PNG',
  tensorflow: 'scikit-learn or numpy',
  torch: 'scikit-learn or numpy',
  yfinance: 'there is no internet in Python; get the prices with another tool first',
  selenium: 'there is no internet in Python; read the page with another tool first'
};

/** Everything a script may import that needs a load, by import name. For the tests and the tool's words. */
export const shippedImports = (): string[] => SHIPPED_WHEELS.flatMap((w) => w.imports);

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** The image keeps the wheels beside the bundled server; everywhere else they are in the repository. */
const WHEEL_DIRS = [path.join(HERE, 'python-wheels'), path.resolve(HERE, '../../../assets/python'), path.resolve('server/assets/python')];

/** Where the wheels are, or null when this copy of the server has none (Python then runs with Pyodide's own packages). */
export const wheelDir = (dirs: readonly string[] = WHEEL_DIRS): string | null => dirs.find((dir) => existsSync(path.join(dir, SHIPPED_WHEELS[0].file))) ?? null;

/** What the worker adds to Pyodide's lock file: only wheels that are really there. */
export const wheelsForWorker = (dir = wheelDir()): (ShippedWheel & { path: string })[] =>
  dir ? SHIPPED_WHEELS.map((w) => ({ ...w, path: path.join(dir, w.file) })).filter((w) => existsSync(w.path)) : [];

/** Pyodide's entry file. Its folder also holds the package files. */
export const pyodidePath = (): string => createRequire(import.meta.url).resolve('pyodide');

interface PyodideLock {
  packages: Record<string, { file_name: string; sha256: string; depends?: string[] }>;
}
const pyodideLock = async (dir: string) => {
  const read = async (file: string) => JSON.parse(await readFile(path.join(dir, file), 'utf8'));
  const [{ version }, lock] = await Promise.all([read('package.json') as Promise<{ version: string }>, read('pyodide-lock.json') as Promise<PyodideLock>]);
  return { lock, from: `https://cdn.jsdelivr.net/pyodide/v${version}/full/` };
};

/** The files of these packages and of what they need, with their hashes. Names that are not in the list are ignored. */
const filesOf = (lock: PyodideLock, names: readonly string[]): Map<string, string> => {
  const files = new Map<string, string>();
  const add = (name: string) => {
    const p = Object.hasOwn(lock.packages, name) && !WITHHELD_PACKAGES.includes(name) ? lock.packages[name] : undefined;
    if (!p || files.has(p.file_name)) return;
    files.set(p.file_name, p.sha256);
    p.depends?.forEach(add);
  };
  names.forEach((name) => add(String(name)));
  return files;
};

/** Which of their files are not next to Pyodide (scripts/python-packages.ts asks). */
export async function missingPackageFiles(names: readonly string[], dir = path.dirname(pyodidePath())): Promise<string[]> {
  return [...filesOf((await pyodideLock(dir)).lock, names).keys()].filter((file) => !existsSync(path.join(dir, path.basename(file))));
}

const PACKAGE_FETCH_MS = 40_000;

/**
 * Put these packages of Pyodide's list, and what they need, next to it. Names that are not in the list are ignored, and
 * so are files that do not match it. Never throws: a package that did not arrive is reported by the load that misses it.
 */
export async function fetchPackages(names: readonly string[], fetcher: typeof fetch = fetch, dir = path.dirname(pyodidePath())): Promise<void> {
  try {
    const { lock, from } = await pyodideLock(dir);
    await Promise.all(
      [...filesOf(lock, names)].map(async ([file, sha256]) => {
        const target = path.join(dir, path.basename(file));
        if (existsSync(target)) return;
        const res = await fetcher(from + file, { signal: AbortSignal.timeout(PACKAGE_FETCH_MS) });
        if (!res.ok) return;
        const bytes = Buffer.from(await res.arrayBuffer());
        if (createHash('sha256').update(bytes).digest('hex') !== sha256) return;
        const part = `${target}.${process.pid}.part`;
        await writeFile(part, bytes);
        await rename(part, target);
      }).map((one) => one.catch(() => undefined))
    );
  } catch {
    /* the load says what is missing */
  }
}
