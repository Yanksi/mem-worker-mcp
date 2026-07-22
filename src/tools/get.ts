import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { z } from "zod";

import { toToolError } from "../presentation/error.js";
import { toMemoryView } from "../presentation/memory.js";
import { toToolSuccess } from "../presentation/result.js";
import type { ToolRegistrar } from "./registrar.js";
import { getInputSchema, getToolOutputSchema } from "./schemas.js";
import { readAnnotations } from "./shared.js";
import type { Mem0Operations } from "./types.js";

type GetInput = z.infer<typeof getInputSchema>;

export async function handleGet(
  client: Mem0Operations,
  input: GetInput,
): Promise<CallToolResult> {
  try {
    const output = toMemoryView(await client.get(input.id));
    return toToolSuccess(`Retrieved project memory ${output.id}.`, output);
  } catch (error) {
    return toToolError(error);
  }
}

export function registerGet(
  server: ToolRegistrar,
  client: Mem0Operations,
): void {
  server.registerTool(
    "memory_get",
    {
      title: "Get project memory",
      description:
        "Retrieve a known project memory by opaque ID when its exact complete record is needed for a decision, verification, update, or deletion.",
      inputSchema: getInputSchema,
      outputSchema: getToolOutputSchema,
      annotations: readAnnotations,
    },
    (input) => handleGet(client, input),
  );
}
