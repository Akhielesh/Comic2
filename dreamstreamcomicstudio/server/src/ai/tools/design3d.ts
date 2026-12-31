import type { ChatTool, ToolContext } from './types.js';
import {
  DESIGN3D_ARTIFACT_TYPE,
  DESIGN3D_TOOL_NAME,
  DESIGN_TOOL_GUIDE,
  DESIGN_TOOL_PARAMETERS,
  createDesignSession,
  describeCurrentDesign,
  describeKnowledge
} from '../../../../shared/design3d/index.js';

// `build_3d_design`: the chat model describes a physical object as named parts (shared/design3d: the shape
// language, the solver and the limits) and the person gets an interactive 3D card. No code runs and nothing is
// fetched: the arguments are data, read through normalizeParts, placed by the solver, and checked. What the
// checks find goes back to the model in the result so it can fix a misplaced part before it answers.
//
// Built per request: the design this chat already shows comes on `ctx.design3d` (routes/chat.ts reads it from
// ChatRequest.design3d), is named in the description so the model can change it by part id, and is the base the
// calls of one answer build on (one new version per answer, however many calls it took).

export const makeDesign3DTool = (ctx?: ToolContext): ChatTool => {
  const base = ctx?.design3d ?? null;
  const ask = ctx?.design3dAsk;
  const session = createDesignSession(base, ask);
  // What is known about the kind of thing they asked for is put in the model's hands before it draws a line.
  const knowledge = describeKnowledge(ask, base);
  return {
    name: DESIGN3D_TOOL_NAME,
    description: [DESIGN_TOOL_GUIDE, knowledge, base ? describeCurrentDesign(base) : ''].filter(Boolean).join('\n\n'),
    parameters: DESIGN_TOOL_PARAMETERS as unknown as Record<string, unknown>,
    execute: async (args) => {
      const { data, content } = session.apply(args ?? {});
      return data ? { content, artifacts: [{ type: DESIGN3D_ARTIFACT_TYPE, data }] } : { content };
    }
  };
};

/**
 * The tool with no design in the chat: the registry's static entry and the catalogue's counterpart. It keeps no
 * state of its own: each call starts from nothing, so a use outside a request can never share one person's
 * design with another. Requests get their own instance from makeDesign3DTool (registry.ts resolveTools).
 */
export const design3DTool: ChatTool = { ...makeDesign3DTool(), execute: (args, signal) => makeDesign3DTool().execute(args, signal) };
