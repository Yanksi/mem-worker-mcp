import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import { MCP_INSTRUCTIONS } from "./instructions.js";
import { registerMemoryTools } from "./tools/register.js";
import type { Mem0Operations } from "./tools/types.js";

export function createServer(
  client: Mem0Operations,
  version: string,
): McpServer {
  const server = new McpServer(
    { name: "mem0-project-memory", version },
    { instructions: MCP_INSTRUCTIONS },
  );
  registerMemoryTools(server, client);
  return server;
}
