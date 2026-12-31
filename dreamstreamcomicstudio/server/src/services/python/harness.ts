// The Python that runs around a script: it reads what the script needs before it starts, runs it like a notebook cell,
// explains a failure in the script's own lines, and looks at the files it left. Loaded once per interpreter by worker.ts.
// Everything it hands back is JSON text, so no Python object outlives a run on the JavaScript side.

export const HARNESS_PY = String.raw`
import ast, asyncio, builtins, csv, datetime, importlib, importlib.metadata, json, os, re, sys, textwrap, time, traceback, types, warnings, zipfile
from pyodide.code import CodeRunner

OUT, WORK, IN = '/output', '/work', '/input'
for _d in (OUT, WORK, IN):
    os.makedirs(_d, exist_ok=True)
os.chdir(OUT)
# A chart is saved, never shown in a window, so this reminder says nothing useful.
warnings.filterwarnings('ignore', message='.*non-interactive.*')

# Made anew by the worker without the runtime's own controls; the first ones must not be found under their old names.
for _n in ('pyodide_js', 'pyodide_js._api'):
    sys.modules.pop(_n, None)


def _no_programs(*args, **kwargs):
    raise OSError('This runtime does not support processes: there are no other programs here')


import posix
os.system = os.popen = posix.system = _no_programs

NS = {'__name__': '__main__', '__builtins__': builtins, '__doc__': None}
STATE = {'runs': 0, 'before': {}, 'scripts': set()}
PICTURES = ('.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg')


# --- Before the run -------------------------------------------------------------------------------

def tidy(code):
    """A script that does not parse may only carry a notebook's or a message's habits: %magic, !pip, a code fence, an indent."""
    try:
        ast.parse(code)
        return code
    except (SyntaxError, ValueError, RecursionError, MemoryError):
        pass
    plain = re.sub(r'(?m)^(\s*)(?:[%!]\s*\w|\x60{3}).*$', r'\1pass', textwrap.dedent(code.expandtabs(4)))
    try:
        ast.parse(plain)
        return plain
    except (SyntaxError, ValueError, RecursionError, MemoryError):
        return code


class _Installer(types.ModuleType):
    """Scripts written for this runtime often start with micropip.install. What can be had is loaded before the run."""

    @staticmethod
    async def install(names, *args, **kwargs):
        for name in [names] if isinstance(names, str) else list(names):
            name = re.split(r'[<>=!~\[ ;@]', str(name).strip())[0]
            try:
                importlib.metadata.distribution(name)
            except importlib.metadata.PackageNotFoundError:
                raise ModuleNotFoundError(f"No module named '{name}'", name=name) from None


sys.modules['micropip'] = _Installer('micropip')


# A method that needs a package its caller never imports.
IMPLIED = {
    'read_excel': ['openpyxl'], 'to_excel': ['openpyxl'], 'ExcelWriter': ['openpyxl'], 'ExcelFile': ['openpyxl'],
    'to_markdown': ['tabulate'], 'read_html': ['lxml', 'html5lib', 'bs4'], 'read_xml': ['lxml'], 'to_xml': ['lxml'],
    'read_parquet': ['pyarrow'], 'to_parquet': ['pyarrow'], 'read_feather': ['pyarrow'], 'to_feather': ['pyarrow'],
    'ZoneInfo': ['tzdata'], 'tz_convert': ['tzdata'], 'tz_localize': ['tzdata'],
    'kdeplot': ['scipy'], 'clustermap': ['scipy'], 'lmplot': ['statsmodels'],
}
ENGINES = {'calamine': 'python_calamine', 'xlsxwriter': 'xlsxwriter', 'openpyxl': 'openpyxl', 'pyarrow': 'pyarrow', 'lxml': 'lxml', 'html5lib': 'html5lib', 'xlrd': 'xlrd'}
LAZY = {'importlib', '__import__', 'import_module', 'find_spec', 'micropip'}


def scan(code):
    """What a script will import: said outright, asked for by name in a string, or needed by a library it uses."""
    modules, maybe, needs, words, used, named = [], [], set(), [], set(), []
    try:
        tree = ast.parse(tidy(code))
    except (SyntaxError, ValueError, RecursionError, MemoryError):
        return json.dumps({'modules': [], 'maybe': [], 'needs': [], 'named': []})
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            modules += [a.name for a in node.names]
        elif isinstance(node, ast.ImportFrom) and not node.level and node.module:
            modules.append(node.module)
            maybe += [node.module + '.' + a.name for a in node.names if a.name != '*']
            used.update(a.name for a in node.names)
        elif isinstance(node, ast.Constant) and isinstance(node.value, str) and len(node.value) < 400:
            words.append(node.value)
        elif isinstance(node, ast.Attribute):
            used.add(node.attr)
        elif isinstance(node, ast.Name):
            used.add(node.id)
        elif isinstance(node, ast.keyword) and node.arg == 'kde':
            needs.add('scipy')
    tops = {m.split('.')[0] for m in modules}
    for name in used:
        needs.update(IMPLIED.get(name, ()))
    if ('pandas' in tops or 'pandas' in sys.modules) and used & {'plot', 'hist', 'boxplot'}:
        needs.add('matplotlib')
    if ('pandas' in tops or 'pandas' in sys.modules) and 'style' in used:
        needs.add('jinja2')
    for word in words:
        if word in ENGINES:
            needs.add(ENGINES[word])
        if word.lower().endswith('.xls'):
            needs.add('xlrd')
    if (used | tops) & LAZY:
        for word in words:
            named += [re.split(r'[<>=!~\[ ;@]', word.strip())[0], *re.findall(r'[A-Za-z_]\w*', word)]
    return json.dumps({'modules': modules, 'maybe': maybe, 'needs': sorted(needs), 'named': list(dict.fromkeys(named))})


def warm(names):
    """Import what the script names, before its own clock starts: on a small machine that is most of the wait."""
    for name in json.loads(names):
        try:
            importlib.import_module(name)
        except Exception:
            pass


# --- The run --------------------------------------------------------------------------------------

class AwaitTopLevel(ast.NodeTransformer):
    """asyncio.run(x) cannot block in this interpreter. At the top level of a script it means the same as awaiting x."""

    def visit_FunctionDef(self, node):
        return node

    visit_AsyncFunctionDef = visit_Lambda = visit_ClassDef = visit_FunctionDef

    def visit_Call(self, node):
        self.generic_visit(node)
        f = node.func
        if isinstance(f, ast.Attribute) and node.args and (
            f.attr == 'run_until_complete' or (f.attr == 'run' and isinstance(f.value, ast.Name) and f.value.id == 'asyncio')
        ):
            return ast.copy_location(ast.Await(value=node.args[0]), node)
        return node


def snapshot():
    """Every file the script can leave behind, with what tells a new version from the old one."""
    found = {}
    for top in (OUT, WORK):
        for folder, dirs, names in os.walk(top):
            dirs[:] = sorted(d for d in dirs if d != '__pycache__')
            for name in sorted(names):
                path = os.path.join(folder, name)
                try:
                    if os.path.islink(path):
                        continue
                    st = os.stat(path)
                    found[path] = (st.st_size, st.st_mtime_ns)
                except OSError:
                    continue
    return found


def _prune(te, seen):
    """Keep the script's own lines, and the one library line it broke in. Everything else is this runtime's inside."""
    if te is None or id(te) in seen:
        return
    seen.add(id(te))
    own, inside = [], None
    for frame in te.stack:
        if frame.filename in STATE['scripts']:
            own.append(frame)
            inside = None
        elif '_pyodide' not in frame.filename and not frame.filename.startswith(('<harness', '<frozen', 'file:', 'node:', 'wasm:')):
            inside = frame
    te.stack = traceback.StackSummary.from_list(own + ([inside] if inside is not None and own else []))
    for other in [te.__cause__, te.__context__, *(te.exceptions or [])]:
        _prune(other, seen)
    # An earlier error that happened wholly inside a library only repeats what this one says.
    if te.__cause__ is not None and not te.__cause__.stack:
        te.__cause__ = None
    if te.__context__ is not None and not te.__context__.stack:
        te.__context__ = None


def _absent(exc, said):
    """The package an ImportError is about, however the library words it."""
    if not isinstance(exc, ImportError):
        return None
    if isinstance(exc, ModuleNotFoundError) and exc.name:
        return exc.name
    found = re.search(r"\x60Import (\w+)\x60 failed|dependency '([\w.-]+)'|No module named '([\w.]+)'|^(\w+) is required", said)
    return next((g for g in found.groups() if g), None) if found else None


def explain(exc):
    te = traceback.TracebackException.from_exception(exc)
    _prune(te, set())
    kind = type(exc).__name__
    said = str(exc.msg if isinstance(exc, SyntaxError) else exc).split("\nThe module '")[0].strip()
    text = ''.join(te.format()).split("\nThe module '")[0].strip()
    if len(text) > 4000:
        text = text[:1200] + '\n  ...\n' + text[-2700:]
    if isinstance(exc, SyntaxError):
        line = exc.lineno
    else:
        lines = [f.lineno for f in te.stack if f.filename in STATE['scripts']]
        line = lines[-1] if lines else None
    first = said.split('\n')[0][:160]
    summary = (kind + ': ' + first if first else kind) + (f' (line {line})' if line else '')
    return {'type': kind, 'text': text, 'summary': summary, 'line': line, 'name': _absent(exc, said)}


def shown(value):
    """A bare last value, as a notebook would show it. An object's address says nothing, so it is left out."""
    if value is None:
        return ''
    try:
        if type(value).__module__ == 'numpy' and getattr(value, 'ndim', 1) == 0:
            value = value.item()
        text = repr(value)
    except Exception:
        return ''
    return '' if ' at 0x' in text[:400] or re.fullmatch(r'<[^\n]*>', text) else text[:3000]


def save_figures(changed):
    """A drawn chart is kept even when the script only called show(). One it saved itself is not saved twice."""
    plt = sys.modules.get('matplotlib.pyplot')
    if plt is None or not plt.get_fignums():
        return
    if not any(p.startswith(OUT) and p.lower().endswith(PICTURES) for p in changed):
        for number in plt.get_fignums()[:8]:
            figure = plt.figure(number)
            if not figure.axes:
                continue
            path, n = OUT + '/chart.png', 2
            while os.path.exists(path):
                path, n = f'{OUT}/chart-{n}.png', n + 1
            figure.savefig(path, dpi=144, bbox_inches='tight')
    plt.close('all')


async def run(code):
    STATE['runs'] += 1
    name = 'script.py' if STATE['runs'] == 1 else f"script{STATE['runs']}.py"
    STATE['scripts'].add(name)
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(WORK, exist_ok=True)
    os.chdir(OUT)
    before = STATE['before'] = snapshot()
    value, error = None, None
    try:
        runner = CodeRunner(tidy(code), filename=name, flags=ast.PyCF_ALLOW_TOP_LEVEL_AWAIT)
        AwaitTopLevel().visit(runner.ast)
        ast.fix_missing_locations(runner.ast)
        value = await runner.compile().run_async(NS)
        waiting = [t for t in asyncio.all_tasks() if t is not asyncio.current_task()]
        if waiting:
            await asyncio.wait(waiting)
        save_figures([p for p, v in snapshot().items() if before.get(p) != v])
    except SystemExit as exc:
        if exc.code not in (None, 0):
            error = explain(exc)
    except BaseException as exc:
        error = explain(exc)
        plt = sys.modules.get('matplotlib.pyplot')
        if plt is not None:
            plt.close('all')
    finally:
        for stream in (sys.stdout, sys.stderr):
            try:
                stream.flush()
            except Exception:
                pass
    text = shown(value)
    value = None
    return json.dumps({'error': error, 'value': text})


def changed():
    """The files this run made or changed, newest state only."""
    os.makedirs(OUT, exist_ok=True)
    now, before = snapshot(), STATE['before']
    return json.dumps({'changed': [{'path': p, 'bytes': v[0]} for p, v in now.items() if before.get(p) != v], 'all': list(now)})


# --- What is in a file, for the card and for the model ---------------------------------------------

ROWS, COLS, CELL = 12, 12, 80


def _cell(value):
    if value is None:
        return ''
    if isinstance(value, float):
        return '' if value != value else format(value, '.10g')
    if isinstance(value, datetime.datetime):
        return value.date().isoformat() if value.time() == datetime.time() else value.isoformat(' ', 'minutes')
    return ' '.join(str(value).split())[:CELL]


def _sheet(name, rows, total=None, width=None):
    """The first rows of a table. The first row is a header only when it is as wide as the table under it."""
    rows = [[_cell(c) for c in r[:COLS]] for r in rows]
    used = max((i + 1 for r in rows for i, c in enumerate(r) if c), default=0)
    rows = [r[:used] for r in rows]
    wide = max((sum(1 for c in r if c) for r in rows), default=0)
    named = sum(1 for c in rows[0] if c) if rows else 0
    # A saved index column has no name of its own, so a header may lack its first cell.
    head = len(rows) > 1 and wide > 0 and (named >= wide * 0.6 or (not rows[0][0] and named == wide - 1))
    out = {'columns': rows[0] if head else [], 'rows': rows[1:ROWS + 1] if head else rows[:ROWS], 'width': width if width and width > COLS else used}
    if name:
        out['name'] = str(name)[:60]
    if total is not None:
        out['total'] = max(0, total - 1) if head else total
    return out


def _table_text(path, size):
    with open(path, encoding='utf-8-sig', errors='replace', newline='') as f:
        sample = f.read(8192)
        first = sample.split('\n')[0]
        comma = max(',;\t|', key=first.count)
        f.seek(0)
        reader, rows, total, width = csv.reader(f, delimiter=comma), [], 0, 0
        for row in reader:
            if not row:
                continue
            total += 1
            width = max(width, len(row))
            if len(rows) <= ROWS:
                rows.append(row)
            elif size > 6_000_000:
                total = None
                break
    return {'kind': 'table', 'sheets': [_sheet(None, rows, total, width)]}


RANGE = re.compile(r'\b(SUM|AVERAGE|MIN|MAX|COUNT)\(\$?([A-Z]{1,2})\$?(\d+):\$?([A-Z]{1,2})\$?(\d+)\)')
PLACE = re.compile(r'\$?\b([A-Z]{1,2})\$?(\d+)\b')


def _is_formula(value):
    return isinstance(value, str) and value.startswith('=')


def _answer(formula, grid):
    """What a total or plain sum comes to: a workbook made by a script holds only the formula until a spreadsheet opens
    it. Anything else (another sheet, a lookup, a condition) stays as it is written."""
    def at(col, row):
        return grid[row - 1][col] if 0 < row <= len(grid) and col < len(grid[row - 1]) else None

    def column(letters):
        n = 0
        for c in letters:
            n = n * 26 + ord(c) - 64
        return n - 1

    def work_out(value, deep):
        if not _is_formula(value):
            return value
        if deep > 5 or len(value) > 200:
            raise ValueError('too deep')

        def total(m):
            top, left, bottom, right = int(m[3]), column(m[2]), int(m[5]), column(m[4])
            if (bottom - top + 1) * (right - left + 1) > 20_000 or bottom > len(grid) + 1000:
                raise ValueError('too large')
            seen = [work_out(at(c, r), deep + 1) for r in range(top, bottom + 1) for c in range(left, right + 1)]
            seen = [v for v in seen if isinstance(v, (int, float)) and not isinstance(v, bool)]
            if not seen and m[1] in ('AVERAGE', 'MIN', 'MAX'):
                raise ValueError('nothing in it')
            return repr({'SUM': sum, 'COUNT': len, 'MIN': min, 'MAX': max, 'AVERAGE': lambda v: sum(v) / len(v)}[m[1]](seen))

        def one(m):
            v = work_out(at(column(m[1]), int(m[2])), deep + 1)
            if v is None:
                return '0'
            if isinstance(v, bool) or not isinstance(v, (int, float)):
                raise ValueError('not a number')
            return f'({v!r})'

        text = PLACE.sub(one, RANGE.sub(total, value[1:]))
        if not re.fullmatch(r'[\d.()+\-*/ ]+|[\d.()+\-*/ ]*\de[+-]?\d+[\d.()+\-*/ ]*', text) or '**' in text or '//' in text:
            raise ValueError('not plain sums')
        return eval(text, {'__builtins__': {}})

    try:
        return work_out(formula, 0)
    except Exception:
        return formula


def _workbook(path):
    from openpyxl import load_workbook
    book = load_workbook(path, read_only=True)
    try:
        sheets = []
        for ws in book.worksheets[:6]:
            rows = [list(r) for r in ws.iter_rows(max_row=ROWS + 1, max_col=COLS, values_only=True)]
            while rows and not any(c is not None for c in rows[-1]):
                rows.pop()
            if any(_is_formula(c) for r in rows for c in r):
                grid = [list(r) for r in ws.iter_rows(max_row=3000, max_col=COLS * 2, values_only=True)]
                rows = [[_answer(c, grid) if _is_formula(c) else c for c in r] for r in rows]
            sheets.append(_sheet(ws.title, rows, ws.max_row if rows else 0, ws.max_column if rows else 0))
        return {'kind': 'table', 'sheets': sheets, 'more': max(0, len(book.worksheets) - 6)}
    finally:
        book.close()


def _json_file(path, size):
    if size > 3_000_000:
        return _text(path)
    with open(path, encoding='utf-8-sig') as f:
        data = json.load(f)
    if isinstance(data, list) and data and all(isinstance(r, dict) for r in data[:50]):
        names = list(dict.fromkeys(k for r in data[:20] for k in r))
        if names and not any(isinstance(v, (dict, list)) for r in data[:20] for v in r.values()):
            return {'kind': 'table', 'sheets': [_sheet(None, [names] + [[r.get(n) for n in names[:COLS]] for r in data[:ROWS]], len(data) + 1, len(names))]}
    text = json.dumps(data, indent=2, ensure_ascii=False)
    return {'kind': 'text', 'text': '\n'.join(text.split('\n')[:40])[:2400], 'lines': text.count('\n') + 1}


def _text(path):
    with open(path, encoding='utf-8', errors='replace') as f:
        head = f.read(4000)
        lines = head.count('\n') + sum(chunk.count('\n') for chunk in iter(lambda: f.read(1 << 20), ''))
    return {'kind': 'text', 'text': '\n'.join(head.split('\n')[:40])[:2400], 'lines': lines + (0 if head.endswith('\n') else 1)}


def _blocks(pairs, **rest):
    blocks = [{'as': kind, 'text': ' '.join(text.split())[:400]} for kind, text in pairs if text and text.strip()]
    words = sum(len(b['text'].split()) for b in blocks)
    return {'kind': 'page', 'blocks': blocks[:16], 'words': words, **rest}


def _markdown(path):
    with open(path, encoding='utf-8', errors='replace') as f:
        text = f.read(400_000)
    pairs = []
    for line in text.split('\n'):
        mark = re.match(r'\s*(#{1,6}|[-*+]|\d+[.)])\s+(.*)', line)
        kind = 'text' if not mark else 'title' if mark[1] == '#' else 'heading' if mark[1][0] == '#' else 'item'
        pairs.append((kind, re.sub(r'[*_]|(?<!\w)#', '', mark[2] if mark else line)))
    return {**_blocks(pairs), 'words': len(text.split())}


def _web_page(path):
    with open(path, encoding='utf-8', errors='replace') as f:
        text = f.read(600_000)
    text = re.sub(r'(?is)<(script|style|template|svg)\b.*?</\1>|<!--.*?-->', ' ', text)
    import html
    pairs = []
    for tag, body in re.findall(r'(?is)<(title|h[1-6]|p|li|td|th)\b[^>]*>(.*?)</\1>', text):
        body = html.unescape(re.sub(r'<[^>]+>', ' ', body))
        kind = {'title': 'title', 'h1': 'title', 'li': 'item'}.get(tag.lower(), 'heading' if tag.lower()[0] == 'h' else 'text')
        pairs.append((kind, body))
    return _blocks(pairs)


W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
A = '{http://schemas.openxmlformats.org/drawingml/2006/main}'
P = '{http://schemas.openxmlformats.org/presentationml/2006/main}'


def _part(z, name, limit=12_000_000):
    import xml.etree.ElementTree as ET
    if z.getinfo(name).file_size > limit:
        raise ValueError('too large')
    return ET.fromstring(z.read(name))


def _word(path):
    with zipfile.ZipFile(path) as z:
        body = _part(z, 'word/document.xml').find(W + 'body')
        pictures = sum(1 for n in z.namelist() if n.startswith('word/media/'))
    pairs, tables = [], 0
    for el in body:
        if el.tag == W + 'tbl':
            tables += 1
            for row in list(el.iter(W + 'tr'))[:4]:
                pairs.append(('row', ' | '.join(''.join(t.text or '' for t in cell.iter(W + 't')) for cell in row.iter(W + 'tc'))))
        elif el.tag == W + 'p':
            style = el.find(f'{W}pPr/{W}pStyle')
            style = (style.get(W + 'val') if style is not None else '') or ''
            kind = 'title' if style == 'Title' else 'heading' if style.startswith('Heading') else 'item' if style.startswith('List') else 'text'
            pairs.append((kind, ''.join(t.text or '' for t in el.iter(W + 't'))))
    return _blocks(pairs, **({'tables': tables} if tables else {}), **({'pictures': pictures} if pictures else {}))


def _slides(path):
    with zipfile.ZipFile(path) as z:
        names = sorted((n for n in z.namelist() if re.fullmatch(r'ppt/slides/slide\d+\.xml', n)), key=lambda n: int(re.findall(r'\d+', n)[0]))
        slides = []
        for name in names[:12]:
            title, lines, pictures = '', [], 0
            root = _part(z, name)
            pictures = sum(1 for _ in root.iter(P + 'pic'))
            for shape in root.iter(P + 'sp'):
                holder = shape.find(f'{P}nvSpPr/{P}nvPr/{P}ph')
                texts = [t for t in (''.join(r.text or '' for r in para.iter(A + 't')).strip() for para in shape.iter(A + 'p')) if t]
                if holder is not None and holder.get('type') in ('title', 'ctrTitle') and not title:
                    title = ' '.join(texts)
                else:
                    lines += texts
            if not title and lines:
                title = lines.pop(0)
            slides.append({'title': title[:120], 'lines': [t[:140] for t in lines[:6]], **({'pictures': pictures} if pictures else {})})
    return {'kind': 'slides', 'slides': slides, 'total': len(names)}


def _pdf(path):
    from pypdf import PdfReader
    reader = PdfReader(path)
    title = (reader.metadata.title if reader.metadata else None) or ''
    if title in ('untitled', '(anonymous)'):
        title = ''
    text = reader.pages[0].extract_text() if len(reader.pages) else ''
    box = reader.pages[0].mediabox if len(reader.pages) else None
    shape = {'wide': True} if box is not None and float(box.width) > float(box.height) else {}
    return {**_blocks([('text', line) for line in (text or '').split('\n')]), 'pages': len(reader.pages), **({'title': title[:120]} if title else {}), **shape}


def _archive(path):
    with zipfile.ZipFile(path) as z:
        inside = [i for i in z.infolist() if not i.is_dir()]
    return {'kind': 'list', 'items': [{'name': i.filename[:160], 'bytes': i.file_size} for i in inside[:40]], 'total': len(inside)}


def look(paths):
    """A look inside each file. One that cannot be read simply has no preview."""
    out, end = {}, time.monotonic() + 6
    for path in json.loads(paths):
        kind = path.rsplit('.', 1)[-1].lower() if '.' in path.rsplit('/', 1)[-1] else ''
        try:
            size = os.path.getsize(path)
            if time.monotonic() > end or not size:
                continue
            if kind in ('csv', 'tsv'):
                out[path] = _table_text(path, size)
            elif kind in ('xlsx', 'xlsm'):
                out[path] = _workbook(path)
            elif kind == 'json':
                out[path] = _json_file(path, size)
            elif kind in ('md', 'markdown'):
                out[path] = _markdown(path)
            elif kind in ('html', 'htm'):
                out[path] = _web_page(path)
            elif kind == 'docx':
                out[path] = _word(path)
            elif kind == 'pptx':
                out[path] = _slides(path)
            elif kind == 'pdf':
                out[path] = _pdf(path)
            elif kind == 'zip':
                out[path] = _archive(path)
            elif kind in ('txt', 'log', 'py', 'sql', 'xml', 'yaml', 'yml', 'ics', 'vcf', 'srt', 'tex', 'ini', 'toml', 'js', 'ts', 'css', 'geojson', 'ndjson', 'jsonl', 'rst'):
                out[path] = _text(path)
        except Exception:
            continue
    return json.dumps(out)
`;
