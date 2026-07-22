import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { z } from "zod";

import { toToolError } from "../presentation/error.js";
import { toToolSuccess } from "../presentation/result.js";
import type { ToolRegistrar } from "./registrar.js";
import { forgetInputSchema, forgetToolOutputSchema } from "./schemas.js";
import { forgetAnnotations } from "./shared.js";
import type { Mem0Operations } from "./types.js";

type ForgetInput = z.infer<typeof forgetInputSchema>;

export async function handleForget(
  client: Mem0Operations,
  input: ForgetInput,
): Promise<CallToolResult> {
  try {
    const output = await client.forget(input.id);
    return toToolSuccess(`Forgot project memory ${output.id}.`, output);
  } catch (error) {
    return toToolError(error);
  }
}

export function registerForget(
  server: ToolRegistrar,
  client: Mem0Operations,
): void {
  server.registerTool(
    "memory_forget",
    {
      title: "Forget project memory",
      description:
        "Forget a project memory when the user's ordinary language shows clear intent to delete or forget it; never delete merely because the model considers it old, duplicate, or low value.",
      inputSchema: forgetInputSchema,
      outputSchema: forgetToolOutputSchema,
      annotations: forgetAnnotations,
    },
    (input) => handleForget(client, input),
  );
}
