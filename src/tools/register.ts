import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import { registerForget } from "./forget.js";
import { registerGet } from "./get.js";
import { registerRecent } from "./recent.js";
import { registerReflect } from "./reflect.js";
import { registerRemember } from "./remember.js";
import { registerSearch } from "./search.js";
import type { Mem0Operations } from "./types.js";
import { registerUpdate } from "./update.js";

export const MEMORY_TOOL_NAMES = [
  "memory_search",
  "memory_reflect",
  "memory_remember",
  "memory_get",
  "memory_recent",
  "memory_update",
  "memory_forget",
] as const;

export function registerMemoryTools(
  server: McpServer,
  client: Mem0Operations,
): void {
  registerSearch(server, client);
  registerReflect(server, client);
  registerRemember(server, client);
  registerGet(server, client);
  registerRecent(server, client);
  registerUpdate(server, client);
  registerForget(server, client);
}
