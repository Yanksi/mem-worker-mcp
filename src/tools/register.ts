import type {
  CallToolResult,
  ToolAnnotations,
} from "@modelcontextprotocol/sdk/types.js";
import type { z } from "zod";

import { registerForget } from "./forget.js";
import { registerGet } from "./get.js";
import { registerRecent } from "./recent.js";
import { registerReflect } from "./reflect.js";
import type { ToolRegistrar } from "./registrar.js";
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
  server: ToolRegistrar,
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

export type MemoryToolDefinition = {
  name: string;
  title?: string;
  description?: string;
  inputSchema: z.ZodType;
  outputSchema: z.ZodType;
  annotations?: ToolAnnotations;
  invoke(input: unknown): Promise<CallToolResult>;
};

export function createMemoryToolCatalog(
  client: Mem0Operations,
): MemoryToolDefinition[] {
  const definitions: MemoryToolDefinition[] = [];
  const captureRegistration = (
    name: string,
    config: {
      title?: string;
      description?: string;
      inputSchema?: z.ZodType;
      outputSchema?: z.ZodType;
      annotations?: ToolAnnotations;
    },
    callback: (input: unknown) => CallToolResult | Promise<CallToolResult>,
  ): undefined => {
    if (config.inputSchema === undefined || config.outputSchema === undefined) {
      throw new Error(`Tool ${name} must define input and output schemas`);
    }
    definitions.push({
      name,
      ...(config.title === undefined ? {} : { title: config.title }),
      ...(config.description === undefined
        ? {}
        : { description: config.description }),
      inputSchema: config.inputSchema as z.ZodType,
      outputSchema: config.outputSchema as z.ZodType,
      ...(config.annotations === undefined
        ? {}
        : { annotations: config.annotations }),
      invoke: async (input) =>
        await (
          callback as unknown as (
            input: unknown,
          ) => CallToolResult | Promise<CallToolResult>
        )(input),
    });
    return undefined;
  };
  const registerTool =
    captureRegistration as unknown as ToolRegistrar["registerTool"];

  registerMemoryTools({ registerTool }, client);
  return definitions;
}
