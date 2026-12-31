import { afterAll, describe, it, expect } from 'vitest';
import sharp from 'sharp';
import type { FilesArtifact } from '../../../../apiTypes.js';
import { makeRunPythonTool } from './runPython.js';
import type { ToolContext } from './types.js';

// These use the REAL Pyodide runtime, which lazy-loads CPython/WASM (and fetches the
// Pillow wheel on first use) — that takes ~10-30s, so the timeouts below are generous.

const pngAttachmentCtx = async (name = 'in.png'): Promise<ToolContext> => {
  const buf = await sharp({ create: { width: 16, height: 16, channels: 3, background: { r: 200, g: 30, b: 30 } } })
    .png()
    .toBuffer();
  return { attachments: [{ name, mimeType: 'image/png', dataUri: `data:image/png;base64,${buf.toString('base64')}` }] };
};

const decode = (dataUri: string): Buffer => Buffer.from(dataUri.split(',')[1], 'base64');

describe('run_python tool', () => {
  it(
    'reads an attached PNG and writes a real JPEG to /output',
    async () => {
      const ctx = await pngAttachmentCtx();
      const res = await makeRunPythonTool(ctx).execute({
        code: "from PIL import Image; Image.open('/input/in.png').save('/output/out.jpg')"
      });
      expect(res.images?.[0].url).toMatch(/^data:image\/jpeg;base64,/);
      const meta = await sharp(decode(res.images![0].url)).metadata();
      expect(meta.format).toBe('jpeg');
    },
    90_000
  );

  it(
    'returns stdout from print()',
    async () => {
      const res = await makeRunPythonTool().execute({ code: "print('hello world')" });
      expect(res.content).toContain('hello world');
    },
    90_000
  );

  it(
    'surfaces a Python error with an error notice',
    async () => {
      const res = await makeRunPythonTool().execute({ code: "raise ValueError('boom')" });
      expect(res.notice?.level).toBe('error');
      expect(res.content).toMatch(/boom|ValueError/);
    },
    90_000
  );
});

// Each everyday format, made the way the tool's description says, comes back whole and with a look inside.
describe('files people open', () => {
  const tool = makeRunPythonTool({});
  afterAll(() => tool.release?.());
  const make = async (code: string) => {
    const res = await tool.execute({ code });
    expect(res.failed, res.content).toBeUndefined();
    const file = (res.artifacts?.[0].data as FilesArtifact).files.at(-1)!;
    const data = decode(file.dataUri);
    expect(data.length).toBe(file.bytes);
    return { ...file, data };
  };

  it('a 4 KB CSV is the same, byte for byte', async () => {
    const file = await make("with open('rows.csv', 'w', newline='') as f:\n    f.write('n,square\\r\\n' + ''.join(f'{n},{n * n}\\r\\n' for n in range(420)))");
    expect(file.data.toString()).toBe(`n,square\r\n${Array.from({ length: 420 }, (_, n) => `${n},${n * n}\r\n`).join('')}`);
    expect(file.look).toMatchObject({ kind: 'table', sheets: [{ columns: ['n', 'square'], total: 420 }] });
  }, 90_000);

  it('Excel, with every sheet and what its totals come to', async () => {
    const file = await make("from openpyxl import Workbook\nwb = Workbook()\nws = wb.active\nws.title = 'Costs'\nws.append(['Item', 'Cost'])\nws.append(['Tea', 2.5])\nws.append(['Milk', 1.25])\nws.append(['Total', '=SUM(B2:B3)'])\nws.append(['Each', '=B4/2'])\nws.append(['Name', '=UPPER(A2)'])\nwb.create_sheet('Notes').append(['Only a note'])\nwb.save('costs.xlsx')");
    expect(file.data.subarray(0, 2).toString()).toBe('PK');
    expect(file.look).toMatchObject({ kind: 'table', sheets: [{ name: 'Costs', columns: ['Item', 'Cost'], rows: [['Tea', '2.5'], ['Milk', '1.25'], ['Total', '3.75'], ['Each', '1.875'], ['Name', '=UPPER(A2)']], total: 5 }, { name: 'Notes', rows: [['Only a note']] }] });
  }, 90_000);

  it('Word', async () => {
    const file = await make("from docx import Document\nd = Document()\nd.add_heading('Spring plan', 0)\nd.add_paragraph('Open at eight.')\nd.add_paragraph('Buy beans', style='List Bullet')\nd.save('plan.docx')");
    expect(file.mimeType).toMatch(/wordprocessingml/);
    expect(file.look).toMatchObject({ kind: 'page', blocks: [{ as: 'title', text: 'Spring plan' }, { as: 'text', text: 'Open at eight.' }, { as: 'item', text: 'Buy beans' }] });
  }, 90_000);

  it('slides', async () => {
    const file = await make("from pptx import Presentation\np = Presentation()\ns = p.slides.add_slide(p.slide_layouts[1])\ns.shapes.title.text = 'What we need'\ns.placeholders[1].text = 'Beans\\nMilk'\np.save('deck.pptx')");
    expect(file.look).toMatchObject({ kind: 'slides', total: 1, slides: [{ title: 'What we need', lines: ['Beans', 'Milk'] }] });
  }, 90_000);

  it('PDF', async () => {
    const file = await make("from reportlab.platypus import SimpleDocTemplate, Paragraph\nfrom reportlab.lib.styles import getSampleStyleSheet\nSimpleDocTemplate('note.pdf', title='Spring plan').build([Paragraph('Open at eight.', getSampleStyleSheet()['Normal'])])");
    expect(file.data.subarray(0, 5).toString()).toBe('%PDF-');
    expect(file.look).toMatchObject({ kind: 'page', pages: 1, title: 'Spring plan', blocks: [{ text: 'Open at eight.' }] });
  }, 90_000);
});
