// The boarding pass draws its QR code on this device (live/monitor/qr.ts): an inline SVG of the booking code, and
// none without one, with no image fetched from anywhere. Black on a white tile, the standard
// quiet zone, a whole number of pixels per module when it fits, and the same accessible name as before.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { BoardingPassArtifact } from '../../../apiTypes';
import { encodeQr, qrPath } from '../../../live/monitor/qr';
import { BoardingPass, PassQr } from './BoardingPass';
import { DensityProvider } from './kit';

afterEach(cleanup);

const PASS: BoardingPassArtifact = {
  airline: 'Example Air',
  flightNumber: 'EX 120',
  from: { code: 'AAA', city: 'Alpha', time: '09:15' },
  to: { code: 'BBB', city: 'Bravo', time: '13:05' },
  gate: 'G1',
  seat: '12C',
  status: 'on-time',
  confirmation: 'ZZ9QXT'
};

describe('BoardingPass QR code', () => {
  it('draws the confirmation as an inline SVG, with no image loaded from anywhere', () => {
    const { container } = render(<BoardingPass data={PASS} />);
    const qr = screen.getByRole('img', { name: 'QR code for ZZ9QXT' });
    expect(qr.tagName.toLowerCase()).toBe('svg');
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelectorAll('[src], [srcset], [href], image').length).toBe(0);
    expect(container.innerHTML).not.toMatch(/qrserver|create-qr-code/);
    // The modules are exactly the encoder's, with a 4-module quiet zone.
    const expected = encodeQr('ZZ9QXT');
    expect(qr.querySelector('path')?.getAttribute('d')).toBe(qrPath(expected, 4));
    expect(qr.getAttribute('viewBox')).toBe(`0 0 ${expected.size + 8} ${expected.size + 8}`);
  });

  it('is black on white in every theme, on a 64 px tile', () => {
    render(<BoardingPass data={PASS} />);
    const qr = screen.getByRole('img', { name: 'QR code for ZZ9QXT' });
    expect(qr.querySelector('rect')?.getAttribute('fill')).toBe('#fff');
    expect(qr.querySelector('path')?.getAttribute('fill')).toBe('#000');
    expect(qr.parentElement?.className).toMatch(/\bh-16\b/);
    expect(qr.parentElement?.className).toMatch(/\bw-16\b/);
    expect(qr.parentElement?.className).toMatch(/\bbg-white\b/);
  });

  it('uses whole pixels per module when the code fits the tile', () => {
    render(<PassQr text="ZZ9QXT" />);
    const qr = screen.getByRole('img', { name: 'QR code for ZZ9QXT' });
    // Version 1: 21 modules + 8 of quiet zone = 29, two pixels each.
    expect(qr.getAttribute('data-version')).toBe('1');
    expect(qr.getAttribute('width')).toBe('58');
    expect(qr.getAttribute('height')).toBe('58');
  });

  it('fills the tile when a longer code has more modules than whole pixels allow', () => {
    const text = 'EX120-ZZ9QXT-AAA-BBB-SEAT12C-GROUP2';
    render(<PassQr text={text} />);
    const qr = screen.getByRole('img', { name: `QR code for ${text}` });
    expect(Number(qr.getAttribute('data-version'))).toBeGreaterThan(1);
    expect(qr.getAttribute('width')).toBe('64');
  });

  it('draws none without a booking code: a code of the flight number would pass for a boarding pass and open nothing', () => {
    render(<BoardingPass data={{ ...PASS, confirmation: undefined }} />);
    expect(screen.queryByRole('img', { name: /QR code/ })).toBeNull();
  });

  it('draws no QR for text longer than the encoder holds, and the pass still renders', () => {
    const long = 'X'.repeat(400);
    const { container } = render(<BoardingPass data={{ ...PASS, confirmation: long }} />);
    expect(screen.queryByRole('img', { name: /QR code/ })).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getAllByText(/AAA/).length).toBeGreaterThan(0);
  });

  it('keeps the time to be at the gate on one line, beside the other figures', () => {
    render(<DensityProvider value="compact"><BoardingPass data={{ ...PASS, boardingTime: '08:35' }} /></DensityProvider>);
    const time = screen.getByText('Boards').nextElementSibling!;
    expect(time.textContent).toMatch(/8:35/);
    expect(time.className).toContain('w-max');
  });
  it('shows no QR in the compact glance', () => {
    render(
      <DensityProvider value="compact">
        <BoardingPass data={PASS} />
      </DensityProvider>
    );
    expect(screen.queryByRole('img', { name: /QR code/ })).toBeNull();
  });
});
