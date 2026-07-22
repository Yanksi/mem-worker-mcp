import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { z } from "zod";

import { toToolError } from "../presentation/error.js";
import { toMemoryView } from "../presentation/memory.js";
import { toToolSuccess } from "../presentation/result.js";
import type { ToolRegistrar } from "./registrar.js";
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
  server: ToolRegistrar,
  client: Mem0Operations,
): void {
  server.registerTool(
    "memory_recent",
    {
      title: "List recent project memories",
      description:
        "Proactively inspect a bounded recent-memory window when project continuity matters but there is no good semantic query; this is not complete history.",
      inputSchema: recentInputSchema,
      outputSchema: recentToolOutputSchema,
      annotations: readAnnotations,
    },
    (input) => handleRecent(client, input),
  );
}
