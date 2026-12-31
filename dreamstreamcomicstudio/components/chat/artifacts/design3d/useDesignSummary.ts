import { useMemo } from 'react';
import type { Design3DArtifact } from '../../../../apiTypes';
import { runDesignEngines, type CheckLevel, type EngineReport } from '../../../../shared/design3d/engines';
import '../../../../shared/design3d/engines/index';
import { massWords, sizeWords, solveDesign, type SolvedDesign } from '../../../../shared/design3d/solve';

// A design solved and checked, once per version. It lives apart from the workspace because the card needs it for
// its small view, and the workspace (the whole interface around the stage) loads only when a full card is shown.

export interface DesignSummary {
  solved: SolvedDesign;
  reports: EngineReport[];
  /** "318 × 318 × 92 mm". */
  size: string;
  mass: string;
  /** The worst thing any engine found, or null when all is fine. */
  worst: { level: CheckLevel; text: string } | null;
}

export const useDesignSummary = (data: Design3DArtifact): DesignSummary =>
  useMemo(() => {
    const solved = solveDesign(data);
    const reports = runDesignEngines(data, solved);
    let worst: DesignSummary['worst'] = null;
    for (const level of ['fail', 'warn'] as const) {
      for (const r of reports) {
        const found = r.checks.find((c) => c.level === level);
        if (found && !worst) worst = { level, text: found.text };
      }
    }
    return { solved, reports, size: sizeWords(solved.size), mass: massWords(solved.mass), worst };
  }, [data]);
