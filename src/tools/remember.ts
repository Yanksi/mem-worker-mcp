import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { z } from "zod";

import { toToolError } from "../presentation/error.js";
import { toMemoryView } from "../presentation/memory.js";
import { toToolSuccess } from "../presentation/result.js";
import { rememberInputSchema, rememberToolOutputSchema } from "./schemas.js";
import { rememberAnnotations } from "./shared.js";
import type { Mem0Operations } from "./types.js";

type RememberInput = z.infer<typeof rememberInputSchema>;

export async function handleRemember(
  client: Mem0Operations,
  input: RememberInput,
): Promise<CallToolResult> {
  try {
    const result = await client.remember(input.content, input.metadata);
    if (result.status === "pending") {
      return toToolSuccess(
        `Remember request ${result.request_id} is still pending.`,
        result,
      );
    }
    const output = {
      status: "completed" as const,
      results: result.results.map(toMemoryView),
    };
    return toToolSuccess(
      `Remember completed with ${output.results.length} memories.`,
      output,
    );
  } catch (error) {
    return toToolError(error);
  }
}

export function registerRemember(
  server: McpServer,
  client: Mem0Operations,
): void {
  server.registerTool(
    "memory_remember",
    {
      title: "Remember durable project knowledge",
      description:
        "Store durable project facts, decisions, constraints, corrections, or preferences; never store secrets, transcripts, logs, speculation, or copied tool output.",
      inputSchema: rememberInputSchema,
      outputSchema: rememberToolOutputSchema,
      annotations: rememberAnnotations,
    },
    (input) => handleRemember(client, input),
  );
}
