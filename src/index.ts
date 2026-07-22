#!/usr/bin/env node

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { type Mem0Config, resolveConfig } from "./config.js";
import { isMemoryError, MemoryError } from "./errors.js";
import { stderrLogger } from "./logging.js";
import { Mem0Client } from "./mem0/client.js";
import { redactText } from "./security/redaction.js";
import { createServer } from "./server.js";
import { readPackageVersion } from "./version.js";

async function main(): Promise<void> {
  let config: Mem0Config;
  try {
    config = await resolveConfig(process.env);
  } catch (error) {
    throw new MemoryError(
      "CONFIGURATION_ERROR",
      "Mem0 MCP configuration is invalid",
      false,
      {},
      { cause: error },
    );
  }

  const client = new Mem0Client(config, { logger: stderrLogger });
  const server = createServer(client, readPackageVersion());
  await server.connect(new StdioServerTransport());
  stderrLogger.log({
    event: "mcp.started",
    tool: "server",
    latency_ms: 0,
    attempt: 1,
  });
}

void main().catch((error: unknown) => {
  const safeError = isMemoryError(error)
    ? error
    : new MemoryError("INTERNAL_ERROR", "Mem0 MCP failed to start", false);
  const secret = process.env.MEM0_API_KEY ?? "";
  process.stderr.write(
    `${safeError.code}: ${redactText(safeError.message, secret)}\n`,
  );
  process.exitCode = 1;
});
