// W1.9: "Word (.docx)" on a chat document. Shown only where the platform rollout admits the person
// (platformDocsVisible(useIsAdmin()): the VITE_PLATFORM_DOCS build var and the stage); it builds the file with
// exportMarkdownDocx and saves it with downloadPlatformFile, and a failure shows friendlyExportError.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

const exporter = vi.hoisted(() => ({ exportMarkdownDocx: vi.fn(), downloadPlatformFile: vi.fn() }));
vi.mock('../../../services/platformExport', () => exporter);
const admin = vi.hoisted(() => ({ value: true }));
vi.mock('../../../hooks/useIsAdmin', () => ({ useIsAdmin: () => admin.value }));

import { DocumentCard, outlineOf } from './DocumentCard';
import { WidgetFrame } from './WidgetFrame';
import { WIDGET_COPY } from '../gallery/widgetCopy';
import { ExportError } from '../../comicstudio/export/errors';

const doc = { title: 'Launch checklist', content: '## Before Friday\n\n- Print the RSVP list\n- Test the projector' };
const file = { blob: new Blob(['x']), fileName: 'Launch checklist.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 1 };
const word = () => screen.queryByRole('button', { name: /word \(\.docx\)/i });

beforeEach(() => {
  admin.value = true;
  exporter.exportMarkdownDocx.mockReset().mockResolvedValue(file);
  exporter.downloadPlatformFile.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe('DocumentCard: Word (.docx)', () => {
  it('is hidden with VITE_PLATFORM_DOCS unset or off, admins included', () => {
    for (const value of ['', 'off']) {
      vi.stubEnv('VITE_PLATFORM_DOCS', value);
      const { unmount } = render(<DocumentCard data={doc} />);
      expect(word()).toBeNull();
      unmount();
    }
  });

  it('is hidden for a non-admin at stage admins', () => {
    vi.stubEnv('VITE_PLATFORM_DOCS', 'on');
    admin.value = false;
    render(<DocumentCard data={doc} />);
    expect(word()).toBeNull();
  });

  it('and the Gallery, which everyone reads, does not promise it', () => {
    admin.value = false;
    render(<DocumentCard data={doc} />);
    for (const name of ['.md', '.html', 'PDF']) expect(screen.getByRole('button', { name })).toBeTruthy();
    expect(WIDGET_COPY.document!.line).toMatch(/PDF/);
    expect(WIDGET_COPY.document!.line).not.toMatch(/Word/);
  });

  it('for an admin with the kill switch on: exportMarkdownDocx, then downloadPlatformFile', async () => {
    vi.stubEnv('VITE_PLATFORM_DOCS', 'on');
    render(<DocumentCard data={doc} />);
    await act(async () => {
      fireEvent.click(word()!);
    });
    expect(exporter.exportMarkdownDocx).toHaveBeenCalledWith(doc.content, { fileName: doc.title });
    expect(exporter.downloadPlatformFile).toHaveBeenCalledWith(file);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the friendly export error on failure', async () => {
    vi.stubEnv('VITE_PLATFORM_DOCS', 'on');
    exporter.exportMarkdownDocx.mockRejectedValueOnce(new ExportError("Word files can't hold this picture format."));
    render(<DocumentCard data={doc} />);
    await act(async () => {
      fireEvent.click(word()!);
    });
    expect(screen.getByRole('alert').textContent).toBe("Word files can't hold this picture format.");
    expect(exporter.downloadPlatformFile).not.toHaveBeenCalled();
  });
});

describe('DocumentCard: the glance', () => {
  it('opens in place from its title, and downloads on its own button', () => {
    render(<WidgetFrame type="document" densityAware densityHint="compact" title="Doc"><DocumentCard data={doc} /></WidgetFrame>);
    expect(screen.queryByRole('button', { name: /\.html/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Download launch-checklist.md' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Launch checklist' }));
    expect(screen.getByRole('button', { name: /\.html/ })).toBeTruthy();
  });
});

describe('outlineOf', () => {
  it('names the sections and their first words, and keeps the words before them', () => {
    expect(outlineOf('# Plan\n\nTwo days, **three** stops.\n\n## Before\n- Print the [list](https://example.com)\n- Test it\n\n## After\n1. Pack up. \n2. Go home')).toEqual({
      opening: 'Two days, three stops.',
      parts: [{ name: 'Before', opening: 'Print the list; Test it' }, { name: 'After', opening: 'Pack up. Go home' }]
    });
  });

  it('leaves out code, rules and table lines, and has no sections when there is one heading', () => {
    expect(outlineOf('## Only\n\n```\n# not a heading\n```\n---\n|---|---|\nThe text.')).toEqual({ opening: 'The text.', parts: [] });
    expect(outlineOf('')).toEqual({ opening: '', parts: [] });
  });
});
