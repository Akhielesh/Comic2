// official_page: the last step that belongs to another site, opened with the details filled in. The address is built by
// shared/officialLinks.ts from checked parts; the model names a page, never a link. Nothing is created by us.

import type { ChatTool, ToolContext, ToolExecResult } from './types.js';
import { nextRoutesCard, officialStep } from '../capability/nextRoutes.js';

export const makeOfficialPageTool = (ctx?: ToolContext): ChatTool => ({
  name: 'official_page',
  description:
    'Give the person a button that opens the right GitHub page with the details filled in: a codespace for a repository, or the new repository form. Use it when they ask to open or start a codespace, or to create a repository. They finish it on GitHub; you did not create anything. Pass a repository only when the person wrote it.',
  parameters: {
    type: 'object',
    properties: {
      page: { type: 'string', enum: ['codespace', 'new_repo'] },
      owner: { type: 'string', description: 'codespace: the owner the person wrote (the part before the slash).' },
      repo: { type: 'string', description: 'codespace: the repository the person wrote (the part after the slash).' },
      branch: { type: 'string', description: 'codespace: a branch, only if they named one.' },
      name: { type: 'string', description: 'new_repo: a name for it.' },
      description: { type: 'string', description: 'new_repo: one line about it.' },
      visibility: { type: 'string', enum: ['private', 'public'], description: 'new_repo: only if they said which.' }
    },
    required: ['page']
  },
  execute: async (args): Promise<ToolExecResult> => {
    const word = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
    const step = officialStep(ctx?.asked || '', {
      page: word(args?.page),
      owner: word(args?.owner),
      repo: word(args?.repo),
      branch: word(args?.branch),
      name: word(args?.name),
      description: word(args?.description),
      visibility: word(args?.visibility)
    });
    const card = step && nextRoutesCard([step]);
    if (!card) return { content: 'Name the page: codespace or new_repo.', failure: 'input' };
    const opens = card.data.routes.find((r) => r.kind === 'open_link');
    return {
      content:
        card.data.routes[0].kind === 'compose'
          ? 'The person did not write which repository. A card asks for it. Ask for it in one line, as owner/name; do not pick one for them.'
          : `A button that opens ${opens?.kind === 'open_link' ? opens.host : 'the page'} is shown. Say in one line that it opens there and they finish it. You did not create anything.`,
      artifacts: [card]
    };
  }
});
