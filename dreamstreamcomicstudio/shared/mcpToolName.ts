// What the name of an MCP server's tool says to a person. The server builds the names (ai/tools/mcpClient.ts):
// `mcp_<server id>_<tool>`, closed with a mark when the plain form would not do as a tool name for a model service.
// Kept beside the builder's one constant so the two sides cannot drift.

/** Closes a name that had to be changed: these and eight hex digits. */
export const MCP_NAME_MARK = '_x';

const MARK = new RegExp(`${MCP_NAME_MARK}[0-9a-f]{8}$`);
/** A saved server's id is a UUID (or the start of one, in a shortened name) or a time: it says nothing to a person. */
const MEANINGLESS_ID = /^(?:[0-9a-f]{8}(?:-[0-9a-f-]*)?|mcp_\d+)_(?=.)/i;

/** The words of an MCP tool's name, without the server's row id and the mark; any other name as it is. */
export const plainMcpToolName = (name: string): string =>
  name.startsWith('mcp_')
    ? name.slice(4).replace(MARK, '').replace(MEANINGLESS_ID, '').replace(/^builtin[:_]/, '')
    : name;
