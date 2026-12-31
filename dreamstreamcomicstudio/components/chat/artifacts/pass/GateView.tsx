// What to hold up at the gate: the whole screen, black on white in both themes, the airline's own code as large as it
// goes, and the four things somebody asks for. The screen stays on while it is open. A page cannot turn a screen's
// brightness up, so it says to.
import React, { useState } from 'react';
import type { BoardingPassArtifact } from '../../../../apiTypes';
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle } from '../../../ds';
import { Icon } from '../../../icons';
import { useAwake } from '../cook/useAwake';
import { clockSaid } from './model';
import './pass.css';

const Big: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="min-w-0">
    <dt className="gate-label">{label}</dt>
    <dd className="gate-figure">{value}</dd>
  </div>
);

export const GateView: React.FC<{ d: BoardingPassArtifact; picture: string | null; open: boolean; onOpenChange(open: boolean): void }> = ({ d, picture, open, onOpenChange }) => {
  const [turned, setTurned] = useState(false);
  const awake = useAwake(open);
  const facts: [string, string | undefined][] = [['Gate', d.gate], ['Seat', d.seat], ['Group', d.boardingGroup], ['Boards', d.boardingTime ? clockSaid(d.boardingTime) : undefined], ['Leaves', d.boardingTime ? undefined : d.from?.time ? clockSaid(d.from.time) : undefined]];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent hideClose scrimClassName="p-0" className="gate-view" data-picture={picture ? '' : undefined}>
        <div className="min-w-0">
          <DialogTitle className="gate-title">{`${d.flightNumber} to ${d.to?.city || d.to?.code || ''}`}</DialogTitle>
          <DialogDescription className="gate-note">{[d.airline, `${d.from?.code ?? ''} to ${d.to?.code ?? ''}`, d.from?.time ? `leaves at ${clockSaid(d.from.time)}` : ''].filter(Boolean).join(', ')}</DialogDescription>
        </div>
        {picture ? <div className="gate-code"><img src={picture} alt="Your airline's boarding pass" data-turned={turned || undefined} /></div> : null}
        <dl className="gate-facts">{facts.map(([label, value]) => (value ? <Big key={label} label={label} value={value} /> : null))}</dl>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <p className="gate-note">{`${picture ? 'Turn your screen brightness up for the scanner.' : 'The scanner needs the code on your airline’s pass. Add a picture of it to this card, and it shows here.'}${awake ? ' The screen stays on.' : ''}`}</p>
          <span className="flex flex-wrap gap-2">
            {picture ? <Button size="lg" variant="outline" className="gate-button" onClick={() => setTurned(!turned)}><Icon name="refresh" size={20} />Turn it</Button> : null}
            <Button size="lg" variant="outline" className="gate-button" onClick={() => onOpenChange(false)}>Close</Button>
          </span>
        </div>
      </DialogContent>
    </Dialog>
  );
};
