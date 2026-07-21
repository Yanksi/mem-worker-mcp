import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { z } from "zod";

import type { UpdatePatch } from "../mem0/types.js";
import { toToolError } from "../presentation/error.js";
import { toMemoryView } from "../presentation/memory.js";
import { toToolSuccess } from "../presentation/result.js";
import { updateInputSchema, updateToolOutputSchema } from "./schemas.js";
import { updateAnnotations } from "./shared.js";
import type { Mem0Operations } from "./types.js";

type UpdateInput = z.infer<typeof updateInputSchema>;

export async function handleUpdate(
  client: Mem0Operations,
  input: UpdateInput,
): Promise<CallToolResult> {
  try {
    const patch: UpdatePatch = {
      ...(input.content === undefined ? {} : { content: input.content }),
      ...(input.metadata === undefined ? {} : { metadata: input.metadata }),
    };
    const output = toMemoryView(await client.update(input.id, patch));
    return toToolSuccess(`Updated project memory ${output.id}.`, output);
  } catch (error) {
    return toToolError(error);
  }
}

export function registerUpdate(
  server: McpServer,
  client: Mem0Operations,
): void {
  server.registerTool(
    "memory_update",
    {
      title: "Update project memory",
      description:
        "Revise the content, metadata, or both for a known project memory. Prefer this over adding a contradictory memory.",
      inputSchema: updateInputSchema,
      outputSchema: updateToolOutputSchema,
      annotations: updateAnnotations,
    },
    (input) => handleUpdate(client, input),
  );
}
