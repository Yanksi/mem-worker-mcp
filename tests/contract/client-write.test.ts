import { afterEach, describe, expect, it, vi } from "vitest";

import { type Mem0Config, parseConfig } from "../../src/config.js";
import { Mem0Client } from "../../src/mem0/client.js";
import { createRememberRequestId } from "../../src/mem0/idempotency.js";
import { memoryFixture, projectScope } from "../helpers/fixtures.js";
import { MockHttpServer, type MockReply } from "../helpers/mock-http-server.js";

const servers: MockHttpServer[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

function configFor(baseUrl: string): Mem0Config {
  return parseConfig({
    MEM0_BASE_URL: baseUrl,
    MEM0_API_KEY: "contract-secret",
    MEM0_USER_ID: projectScope.userId,
    MEM0_AGENT_ID: projectScope.agentId,
  });
}

async function clientWith(
  replies: MockReply[],
  sleep: (milliseconds: number) => Promise<void> = async () => {},
): Promise<{ server: MockHttpServer; client: Mem0Client }> {
  const server = new MockHttpServer(replies);
  servers.push(server);
  const client = new Mem0Client(configFor(await server.start()), { sleep });
  return { server, client };
}

function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

describe("Mem0Client remember", () => {
  it("sends the exact deterministic remember request", async () => {
    const metadata = { source: "decision", nested: { b: 2, a: 1 } };
    const expectedRequestId = createRememberRequestId(
      projectScope,
      "Use TypeScript",
      metadata,
    );
    const stored = memoryFixture();
    const { server, client } = await clientWith([
      { body: { results: [stored] } },
    ]);

    await expect(client.remember("Use TypeScript", metadata)).resolves.toEqual({
      status: "completed",
      results: [stored],
    });
    expect(server.requests).toHaveLength(1);
    expect(server.requests[0]).toMatchObject({
      method: "POST",
      url: "/v1/memories",
      body: JSON.stringify({
        request_id: expectedRequestId,
        messages: [{ role: "user", content: "Use TypeScript" }],
        user_id: projectScope.userId,
        agent_id: projectScope.agentId,
        metadata,
        infer: true,
        async: false,
      }),
    });
  });

  it.each([
    { label: "zero", results: [] },
    { label: "one", results: [memoryFixture()] },
    {
      label: "multiple",
      results: [memoryFixture(), memoryFixture({ id: "memory-2" })],
    },
  ])("accepts $label extracted memories", async ({ results }) => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ results }));
    const client = new Mem0Client(configFor("https://mem0.example.com"), {
      fetch: fetchMock,
    });
    await expect(client.remember("durable fact", {})).resolves.toEqual({
      status: "completed",
      results,
    });
  });

  it("polls HTTP 202 with one- then two-second bounded delays", async () => {
    const requestId = createRememberRequestId(projectScope, "durable fact", {});
    const sleeps: number[] = [];
    const { server, client } = await clientWith(
      [
        { status: 202, body: { request_id: requestId, status: "queued" } },
        { status: 202, body: { request_id: requestId, status: "queued" } },
        { body: { results: [memoryFixture()] } },
      ],
      async (milliseconds) => {
        sleeps.push(milliseconds);
      },
    );

    await expect(client.remember("durable fact", {})).resolves.toMatchObject({
      status: "completed",
    });
    expect(sleeps).toEqual([1000, 2000]);
    expect(server.requests).toHaveLength(3);
    expect(new Set(server.requests.map((request) => request.body)).size).toBe(
      1,
    );
  });

  it("returns pending after the two allowed 202 polls", async () => {
    const requestId = createRememberRequestId(projectScope, "durable fact", {});
    const { server, client } = await clientWith([
      { status: 202, body: { request_id: requestId, status: "queued" } },
      { status: 202, body: { request_id: requestId, status: "queued" } },
      { status: 202, body: { request_id: requestId, status: "queued" } },
    ]);

    await expect(client.remember("durable fact", {})).resolves.toEqual({
      status: "pending",
      request_id: requestId,
      retryable: true,
    });
    expect(server.requests).toHaveLength(3);
  });

  it("retries one connection failure with the same request ID", async () => {
    const { server, client } = await clientWith([
      { destroySocket: true },
      { body: { results: [memoryFixture()] } },
    ]);
    await expect(
      client.remember("durable fact", { kind: "decision" }),
    ).resolves.toMatchObject({
      status: "completed",
    });
    expect(server.requests).toHaveLength(2);
    expect(server.requests[0]?.body).toBe(server.requests[1]?.body);
  });

  it("does not start a remember retry after the total 90-second budget", async () => {
    let now = 0;
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => {
      now = 90_001;
      throw new TypeError("connection reset at deadline");
    });
    const client = new Mem0Client(configFor("https://mem0.example.com"), {
      fetch: fetchMock,
      now: () => now,
    });

    await expect(client.remember("durable fact", {})).rejects.toMatchObject({
      code: "TIMEOUT",
      retryable: true,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([429, 502, 504])(
    "retries one safe HTTP %i response",
    async (status) => {
      const { server, client } = await clientWith([
        {
          status,
          body: { error: "temporary" },
          headers: { "retry-after": "0" },
        },
        { body: { results: [memoryFixture()] } },
      ]);
      await expect(client.remember("durable fact", {})).resolves.toMatchObject({
        status: "completed",
      });
      expect(server.requests).toHaveLength(2);
    },
  );

  it("rejects a foreign memory in a successful remember response", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        jsonResponse({ results: [memoryFixture({ agent_id: "foreign" })] }),
      );
    const client = new Mem0Client(configFor("https://mem0.example.com"), {
      fetch: fetchMock,
    });
    await expect(client.remember("durable fact", {})).rejects.toMatchObject({
      code: "SCOPE_VIOLATION",
    });
  });
});

describe("Mem0Client update", () => {
  it("sends the exact PATCH and maps content to memory", async () => {
    const updated = memoryFixture({
      memory: "Updated fact",
      metadata: { verified: true },
    });
    const { server, client } = await clientWith([{ body: updated }]);

    await expect(
      client.update("memory/a", {
        content: "Updated fact",
        metadata: { verified: true },
      }),
    ).resolves.toEqual(updated);
    expect(server.requests[0]).toMatchObject({
      method: "PATCH",
      url: `/v1/memories/memory%2Fa?user_id=${encodeURIComponent(projectScope.userId)}`,
      body: JSON.stringify({
        memory: "Updated fact",
        metadata: { verified: true },
      }),
    });
  });

  it("maps 409 to conflict without retry", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        jsonResponse({ error: "Memory changed during update" }, 409),
      );
    const client = new Mem0Client(configFor("https://mem0.example.com"), {
      fetch: fetchMock,
    });
    await expect(
      client.update("memory-1", { content: "new" }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    new TypeError("connection reset"),
    new DOMException("timed out", "AbortError"),
  ])("returns AMBIGUOUS_WRITE without retry after %s", async (failure) => {
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(failure);
    const client = new Mem0Client(configFor("https://mem0.example.com"), {
      fetch: fetchMock,
    });
    await expect(
      client.update("memory-1", { content: "new" }),
    ).rejects.toMatchObject({
      code: "AMBIGUOUS_WRITE",
      retryable: false,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries exactly once after explicit 503 durable recovery", async () => {
    const updated = memoryFixture({ memory: "new" });
    const sleeps: number[] = [];
    const { server, client } = await clientWith(
      [
        {
          status: 503,
          headers: { "retry-after": "12" },
          body: {
            error: "mutation recovery pending",
            mutation_id: "mutation-1",
          },
        },
        { body: updated },
      ],
      async (milliseconds) => {
        sleeps.push(milliseconds);
      },
    );
    await expect(
      client.update("memory-1", { content: "new" }),
    ).resolves.toEqual(updated);
    expect(server.requests).toHaveLength(2);
    expect(server.requests[0]?.body).toBe(server.requests[1]?.body);
    expect(sleeps).toEqual([10_000]);
  });

  it("does not retry a 503 without mutation_id", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ error: "unavailable" }, 503));
    const client = new Mem0Client(configFor("https://mem0.example.com"), {
      fetch: fetchMock,
    });
    await expect(
      client.update("memory-1", { content: "new" }),
    ).rejects.toMatchObject({
      code: "UPSTREAM_UNAVAILABLE",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not authorize update recovery with an empty mutation_id", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse(
          { error: "mutation recovery pending", mutation_id: "" },
          503,
        ),
      )
      .mockResolvedValueOnce(jsonResponse(memoryFixture({ memory: "new" })));
    const client = new Mem0Client(configFor("https://mem0.example.com"), {
      fetch: fetchMock,
    });

    await expect(
      client.update("memory-1", { content: "new" }),
    ).rejects.toMatchObject({ code: "UPSTREAM_PROTOCOL_ERROR" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not start durable update recovery after the total 90-second budget", async () => {
    let now = 0;
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse(
          {
            error: "mutation recovery pending",
            mutation_id: "mutation-1",
          },
          503,
        ),
      )
      .mockResolvedValueOnce(jsonResponse(memoryFixture({ memory: "new" })));
    const client = new Mem0Client(configFor("https://mem0.example.com"), {
      fetch: fetchMock,
      sleep: async () => {
        now = 90_001;
      },
      now: () => now,
    });

    await expect(
      client.update("memory-1", { content: "new" }),
    ).rejects.toMatchObject({ code: "TIMEOUT", retryable: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("rejects a foreign memory in a successful update response", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse(memoryFixture({ user_id: "foreign" })));
    const client = new Mem0Client(configFor("https://mem0.example.com"), {
      fetch: fetchMock,
    });
    await expect(
      client.update("memory-1", { content: "new" }),
    ).rejects.toMatchObject({
      code: "SCOPE_VIOLATION",
    });
  });
});

describe("Mem0Client forget", () => {
  it("sends the exact DELETE and returns the requested ID", async () => {
    const { server, client } = await clientWith([{ body: { deleted: true } }]);
    await expect(client.forget("memory/a")).resolves.toEqual({
      deleted: true,
      id: "memory/a",
    });
    expect(server.requests[0]).toMatchObject({
      method: "DELETE",
      url: `/v1/memories/memory%2Fa?user_id=${encodeURIComponent(projectScope.userId)}`,
      body: "",
    });
  });

  it("retries one connection failure", async () => {
    const { server, client } = await clientWith([
      { destroySocket: true },
      { body: { deleted: true } },
    ]);
    await expect(client.forget("memory-1")).resolves.toEqual({
      deleted: true,
      id: "memory-1",
    });
    expect(server.requests).toHaveLength(2);
  });

  it("does not treat 404 as successful deletion", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ error: "Memory not found" }, 404));
    const client = new Mem0Client(configFor("https://mem0.example.com"), {
      fetch: fetchMock,
    });
    await expect(client.forget("missing")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("maps delete 409 to a scope violation", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        jsonResponse({ error: "Memory is not user-scoped" }, 409),
      );
    const client = new Mem0Client(configFor("https://mem0.example.com"), {
      fetch: fetchMock,
    });
    await expect(client.forget("foreign")).rejects.toMatchObject({
      code: "SCOPE_VIOLATION",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
