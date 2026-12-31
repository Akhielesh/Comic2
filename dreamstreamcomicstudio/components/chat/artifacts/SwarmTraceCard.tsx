// Several agents on one question: who took which part, how each stands, and what to know before relying on it.
import React, { useCallback } from 'react';
import type { SwarmTraceArtifact } from '../../../apiTypes';
import { WorkCard } from './data/WorkCard';
import { readSwarm } from './data/workModel';

export const SwarmTraceCard: React.FC<{ data: SwarmTraceArtifact }> = ({ data }) => <WorkCard read={useCallback((now: number) => readSwarm(data, now), [data])} />;
