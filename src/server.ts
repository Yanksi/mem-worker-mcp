import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  type CallToolResult,
  ListToolsRequestSchema,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

import { MemoryError } from "./errors.js";
import { MCP_INSTRUCTIONS } from "./instructions.js";
import { toToolError } from "./presentation/error.js";
import {
  createMemoryToolCatalog,
  type MemoryToolDefinition,
} from "./tools/register.js";
import type { Mem0Operations } from "./tools/types.js";

function inputJsonSchema(tool: MemoryToolDefinition): Tool["inputSchema"] {
  return z.toJSONSchema(tool.inputSchema, {
    target: "draft-7",
    io: "input",
  }) as Tool["inputSchema"];
}

function outputJsonSchema(tool: MemoryToolDefinition): Tool["outputSchema"] {
  const schema = z.toJSONSchema(tool.outputSchema, {
    target: "draft-7",
    io: "output",
  });
  return { ...schema, type: "object" } as Tool["outputSchema"];
}

export function createServer(client: Mem0Operations, version: string): Server {
  const tools = createMemoryToolCatalog(client);
  const toolsByName = new Map(tools.map((tool) => [tool.name, tool]));
  const server = new Server(
    { name: "mem0-project-memory", version },
    {
      capabilities: { tools: {} },
      instructions: MCP_INSTRUCTIONS,
    },
  );

  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: tools.map((tool) => ({
      name: tool.name,
      ...(tool.title === undefined ? {} : { title: tool.title }),
      ...(tool.description === undefined
        ? {}
        : { description: tool.description }),
      inputSchema: inputJsonSchema(tool),
      outputSchema: outputJsonSchema(tool),
      ...(tool.annotations === undefined
        ? {}
        : { annotations: tool.annotations }),
    })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const tool = toolsByName.get(request.params.name);
    if (tool === undefined) {
      return toToolError(
        new MemoryError(
          "INVALID_ARGUMENT",
          "The requested memory tool does not exist",
          false,
        ),
      );
    }

    const input = await tool.inputSchema.safeParseAsync(
      request.params.arguments ?? {},
    );
    if (!input.success) {
      return toToolError(
        new MemoryError(
          "INVALID_ARGUMENT",
          `Invalid arguments for ${tool.name}`,
          false,
        ),
      );
    }

    let result: CallToolResult;
    try {
      result = await tool.invoke(input.data);
    } catch (error) {
      result = toToolError(error);
    }

    const output = await tool.outputSchema.safeParseAsync(
      result.structuredContent,
    );
    if (!output.success) {
      return toToolError(
        new MemoryError(
          "INTERNAL_ERROR",
          "The memory tool produced an invalid result",
          false,
        ),
      );
    }
    return result;
  });

  return server;
}
