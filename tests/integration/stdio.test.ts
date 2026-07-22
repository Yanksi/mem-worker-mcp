import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import {
  getDefaultEnvironment,
  StdioClientTransport,
} from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterEach, describe, expect, it } from "vitest";

import {
  canonicalizeGithubRemote,
  deriveGithubIdentity,
} from "../../src/identity/github.js";
import { memoryFixture, projectScope } from "../helpers/fixtures.js";
import { MockHttpServer } from "../helpers/mock-http-server.js";

const execFileAsync = promisify(execFile);
const servers: MockHttpServer[] = [];
const clients: Client[] = [];
const temporaryDirectories: string[] = [];
const entrypoint = resolve("dist/index.js");

function automaticTransportEnvironment(
  values: Record<string, string>,
): Record<string, string> {
  const env = { ...getDefaultEnvironment(), ...values };
  delete env.MEM0_USER_ID;
  delete env.MEM0_AGENT_ID;
  return env;
}

function automaticProcessEnvironment(
  values: Record<string, string>,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, ...values };
  delete env.MEM0_USER_ID;
  delete env.MEM0_AGENT_ID;
  return env;
}

async function temporaryGitRepository(remote: string): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "mem0-mcp-git-"));
  temporaryDirectories.push(directory);
  await execFileAsync("git", ["init", directory], { windowsHide: true });
  await execFileAsync(
    "git",
    ["-C", directory, "remote", "add", "origin", remote],
    { windowsHide: true },
  );
  return directory;
}

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
  await Promise.all(servers.splice(0).map((server) => server.close()));
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) =>
        rm(directory, { recursive: true, force: true, maxRetries: 3 }),
      ),
  );
});

describe("compiled STDIO MCP server", () => {
  it("initializes with only seven scoped tools and returns structured results", async () => {
    const upstream = new MockHttpServer([
      { body: { results: [memoryFixture({ score: 0.92 })] } },
      { status: 404, body: { error: "Memory not found" } },
    ]);
    servers.push(upstream);
    const baseUrl = await upstream.start();
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [entrypoint],
      cwd: process.cwd(),
      env: {
        ...getDefaultEnvironment(),
        MEM0_BASE_URL: baseUrl,
        MEM0_API_KEY: "integration-secret",
        MEM0_USER_ID: projectScope.userId,
        MEM0_AGENT_ID: projectScope.agentId,
      },
      stderr: "pipe",
    });
    const client = new Client({
      name: "mem0-mcp-test-client",
      version: "1.0.0",
    });
    clients.push(client);
    await client.connect(transport);

    expect(client.getServerVersion()).toEqual({
      name: "mem0-project-memory",
      version: "0.1.0",
    });
    expect(client.getInstructions()).toContain(
      "Proactively use this server's memory tools",
    );
    expect(client.getInstructions()).toContain("fixed project scope");
    const capabilities = client.getServerCapabilities();
    expect(capabilities).toBeDefined();
    expect(Object.keys(capabilities ?? {})).toEqual(["tools"]);

    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "memory_forget",
      "memory_get",
      "memory_recent",
      "memory_reflect",
      "memory_remember",
      "memory_search",
      "memory_update",
    ]);
    for (const tool of tools) {
      expect(tool.inputSchema.additionalProperties).toBe(false);
    }
    const searchTool = tools.find((tool) => tool.name === "memory_search");
    expect(searchTool?.outputSchema).toHaveProperty("anyOf");
    expect(JSON.stringify(searchTool?.outputSchema)).toContain(
      '"required":["results"]',
    );
    expect(JSON.stringify(searchTool?.outputSchema)).toContain(
      '"required":["error"]',
    );
    expect(JSON.stringify(tools)).not.toMatch(
      /api.?key|user_id|agent_id|run_id|actor_id/i,
    );

    const search = await client.callTool({
      name: "memory_search",
      arguments: { query: "decision", limit: 1 },
    });
    expect(search).toMatchObject({
      structuredContent: {
        results: [{ id: "memory-1", score: 0.92 }],
      },
    });
    expect(search.isError).not.toBe(true);

    const missing = await client.callTool({
      name: "memory_get",
      arguments: { id: "missing" },
    });
    expect(missing).toMatchObject({
      isError: true,
      structuredContent: {
        error: { code: "NOT_FOUND", retryable: false, http_status: 404 },
      },
    });

    const invalid = await client.callTool({
      name: "memory_search",
      arguments: { query: "", user_id: "override" },
    });
    expect(invalid).toMatchObject({
      isError: true,
      structuredContent: {
        error: { code: "INVALID_ARGUMENT", retryable: false },
      },
    });
    expect(upstream.requests).toHaveLength(2);
  });

  it("derives automatic scope from the current GitHub origin", async () => {
    const remote = "https://user:secret@github.com/Yanksi/mem-worker-mcp.git";
    const identity = deriveGithubIdentity(canonicalizeGithubRemote(remote));
    const upstream = new MockHttpServer([
      {
        body: {
          results: [
            memoryFixture({
              user_id: identity.userId,
              agent_id: identity.agentId,
              score: 0.88,
            }),
          ],
        },
      },
    ]);
    servers.push(upstream);
    const baseUrl = await upstream.start();
    const cwd = await temporaryGitRepository(remote);
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [entrypoint],
      cwd,
      env: automaticTransportEnvironment({
        MEM0_BASE_URL: baseUrl,
        MEM0_API_KEY: "integration-secret",
      }),
      stderr: "pipe",
    });
    const client = new Client({
      name: "mem0-mcp-test-client",
      version: "1.0.0",
    });
    clients.push(client);
    await client.connect(transport);

    await client.callTool({
      name: "memory_search",
      arguments: { query: "project decision", limit: 1 },
    });

    const body = JSON.parse(upstream.requests[0]?.body ?? "{}") as Record<
      string,
      unknown
    >;
    expect(body.user_id).toMatch(/^mem0:gh:[A-Za-z0-9_-]{43}$/);
    expect(body.agent_id).toMatch(/^codex:gh:[A-Za-z0-9_-]{43}$/);
    expect(JSON.stringify(body)).not.toContain("Yanksi");
    expect(JSON.stringify(body)).not.toContain("mem-worker-mcp");
    expect(JSON.stringify(body)).not.toContain("secret");
  });

  it("fails before serving and writes no protocol output for invalid configuration", async () => {
    const child = spawn(process.execPath, [entrypoint], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        MEM0_BASE_URL: "https://mem0.example.com",
        MEM0_API_KEY: "",
        MEM0_USER_ID: projectScope.userId,
        MEM0_AGENT_ID: projectScope.agentId,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));

    const [code] = (await once(child, "close")) as [
      number,
      NodeJS.Signals | null,
    ];
    expect(code).not.toBe(0);
    expect(Buffer.concat(stdout).toString("utf8")).toBe("");
    expect(Buffer.concat(stderr).toString("utf8")).toContain(
      "CONFIGURATION_ERROR",
    );
    expect(Buffer.concat(stderr).toString("utf8")).not.toContain(
      "integration-secret",
    );
  });

  it("fails closed outside Git without leaking the working directory", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "mem0-mcp-no-git-"));
    temporaryDirectories.push(cwd);
    const child = spawn(process.execPath, [entrypoint], {
      cwd,
      env: automaticProcessEnvironment({
        MEM0_BASE_URL: "https://mem0.example.com",
        MEM0_API_KEY: "integration-secret",
      }),
      stdio: ["ignore", "pipe", "pipe"],
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));

    const [code] = (await once(child, "close")) as [
      number,
      NodeJS.Signals | null,
    ];
    const errorText = Buffer.concat(stderr).toString("utf8");
    expect(code).not.toBe(0);
    expect(Buffer.concat(stdout).toString("utf8")).toBe("");
    expect(errorText).toContain("CONFIGURATION_ERROR");
    expect(errorText).not.toContain(cwd);
    expect(errorText).not.toContain("integration-secret");
  });
});
