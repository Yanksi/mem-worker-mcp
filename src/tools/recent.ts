import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { z } from "zod";

import { toToolError } from "../presentation/error.js";
import { toMemoryView } from "../presentation/memory.js";
import { toToolSuccess } from "../presentation/result.js";
import { recentInputSchema, recentToolOutputSchema } from "./schemas.js";
import { readAnnotations } from "./shared.js";
import type { Mem0Operations } from "./types.js";

type RecentInput = z.infer<typeof recentInputSchema>;

export async function handleRecent(
  client: Mem0Operations,
  input: RecentInput,
): Promise<CallToolResult> {
  try {
    const output = {
      results: (await client.recent(input.limit)).map(toMemoryView),
      ordering: "created_at_desc_id_asc" as const,
      complete_history: false as const,
    };
    return toToolSuccess(
      `Retrieved a bounded recent window with ${output.results.length} memories; this is not complete history.`,
      output,
    );
  } catch (error) {
    return toToolError(error);
  }
}

export function registerRecent(
  server: McpServer,
  client: Mem0Operations,
): void {
  server.registerTool(
    "memory_recent",
    {
      title: "List recent project memories",
      description:
        "Return a deterministic bounded window of recently created active project memories, not complete history.",
      inputSchema: recentInputSchema,
      outputSchema: recentToolOutputSchema,
      annotations: readAnnotations,
    },
    (input) => handleRecent(client, input),
  );
}
