import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { z } from "zod";

import { toToolError } from "../presentation/error.js";
import { toMemoryView } from "../presentation/memory.js";
import { toToolSuccess } from "../presentation/result.js";
import type { ToolRegistrar } from "./registrar.js";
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
  server: ToolRegistrar,
  client: Mem0Operations,
): void {
  server.registerTool(
    "memory_search",
    {
      title: "Search project memory",
      description:
        "Proactively search earlier project knowledge when decisions, constraints, corrections, preferences, pitfalls, or workflows may matter to the current work.",
      inputSchema: searchInputSchema,
      outputSchema: searchToolOutputSchema,
      annotations: readAnnotations,
    },
    (input) => handleSearch(client, input),
  );
}
