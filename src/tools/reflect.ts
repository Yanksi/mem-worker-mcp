import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { z } from "zod";

import { toToolError } from "../presentation/error.js";
import { toReflectView } from "../presentation/reflect.js";
import { toToolSuccess } from "../presentation/result.js";
import type { ToolRegistrar } from "./registrar.js";
import { reflectInputSchema, reflectToolOutputSchema } from "./schemas.js";
import { readAnnotations } from "./shared.js";
import type { Mem0Operations } from "./types.js";

type ReflectInput = z.infer<typeof reflectInputSchema>;

export async function handleReflect(
  client: Mem0Operations,
  input: ReflectInput,
): Promise<CallToolResult> {
  try {
    const output = toReflectView(await client.reflect(input.query));
    return toToolSuccess(
      `Reflection uncertainty is ${output.uncertainty}; ${output.evidences.length} evidence records; request ${output.request_id}.`,
      output,
    );
  } catch (error) {
    return toToolError(error);
  }
}

export function registerReflect(
  server: ToolRegistrar,
  client: Mem0Operations,
): void {
  server.registerTool(
    "memory_reflect",
    {
      title: "Reflect across project memory",
      description:
        "Proactively use graph-connected evidence for relationship or multi-hop project questions when semantic search alone is insufficient.",
      inputSchema: reflectInputSchema,
      outputSchema: reflectToolOutputSchema,
      annotations: readAnnotations,
    },
    (input) => handleReflect(client, input),
  );
}
