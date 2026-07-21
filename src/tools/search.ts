import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { z } from "zod";

import { toToolError } from "../presentation/error.js";
import { toMemoryView } from "../presentation/memory.js";
import { toToolSuccess } from "../presentation/result.js";
import { searchInputSchema, searchToolOutputSchema } from "./schemas.js";
import { readAnnotations } from "./shared.js";
import type { Mem0Operations } from "./types.js";

type SearchInput = z.infer<typeof searchInputSchema>;

export async function handleSearch(
  client: Mem0Operations,
  input: SearchInput,
): Promise<CallToolResult> {
  try {
    const output = {
      results: (await client.search(input.query, input.limit)).map(
        toMemoryView,
      ),
    };
    return toToolSuccess(
      `Found ${output.results.length} project memories.`,
      output,
    );
  } catch (error) {
    return toToolError(error);
  }
}

export function registerSearch(
  server: McpServer,
  client: Mem0Operations,
): void {
  server.registerTool(
    "memory_search",
    {
      title: "Search project memory",
      description:
        "Semantically search fixed-scope project memories for earlier decisions, constraints, corrections, facts, or preferences.",
      inputSchema: searchInputSchema,
      outputSchema: searchToolOutputSchema,
      annotations: readAnnotations,
    },
    (input) => handleSearch(client, input),
  );
}
