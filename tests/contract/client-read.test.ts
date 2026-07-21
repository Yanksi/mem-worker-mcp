import { afterEach, describe, expect, it, vi } from "vitest";

import { type Mem0Config, parseConfig } from "../../src/config.js";
import type { MemoryError } from "../../src/errors.js";
import { Mem0Client } from "../../src/mem0/client.js";
import {
  memoryFixture,
  projectScope,
  reflectionFixture,
} from "../helpers/fixtures.js";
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

async function serverWith(
  replies: MockReply[],
): Promise<{ server: MockHttpServer; client: Mem0Client }> {
  const server = new MockHttpServer(replies);
  servers.push(server);
  const baseUrl = await server.start();
  const client = new Mem0Client(configFor(baseUrl), { sleep: async () => {} });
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

describe("Mem0Client read contracts", () => {
  it("sends exact search, get, recent, and reflect requests", async () => {
    const first = memoryFixture({ id: "memory/one", score: 0.9 });
    const sameTimeA = memoryFixture({
      id: "a",
      created_at: "2026-07-21T19:00:00Z",
    });
    const sameTimeB = memoryFixture({
      id: "b",
      created_at: "2026-07-21T19:00:00Z",
    });
    const { server, client } = await serverWith([
      { body: { results: [first] } },
      { body: first },
      { body: { results: [sameTimeB, sameTimeA, first] } },
      { body: reflectionFixture() },
    ]);

    expect(await client.search("deployment decision", 10)).toEqual([first]);
    expect(await client.get("memory/one")).toEqual(first);
    expect((await client.recent(20)).map((memory) => memory.id)).toEqual([
      "a",
      "b",
      "memory/one",
    ]);
    expect((await client.reflect("How are A and B related?")).request_id).toBe(
      "reflection-request-1",
    );

    expect(server.requests).toHaveLength(4);
    expect(server.requests[0]).toMatchObject({
      method: "POST",
      url: "/v1/memories/search",
      body: JSON.stringify({
        query: "deployment decision",
        user_id: projectScope.userId,
        agent_id: projectScope.agentId,
        limit: 10,
        filters: {},
      }),
    });
    expect(server.requests[1]).toMatchObject({
      method: "GET",
      url: `/v1/memories/memory%2Fone?user_id=${encodeURIComponent(projectScope.userId)}`,
      body: "",
    });
    expect(server.requests[2]).toMatchObject({
      method: "GET",
      url: `/v1/memories?user_id=${encodeURIComponent(projectScope.userId)}&limit=20`,
      body: "",
    });
    expect(server.requests[3]).toMatchObject({
      method: "POST",
      url: "/v1/reflect",
      body: JSON.stringify({
        query: "How are A and B related?",
        user_id: projectScope.userId,
        agent_id: projectScope.agentId,
      }),
    });
    for (const request of server.requests) {
      expect(request.headers.authorization).toBe("Bearer contract-secret");
      expect(request.headers.accept).toBe("application/json");
    }
    expect(server.requests[0]?.headers["content-type"]).toBe(
      "application/json",
    );
    expect(server.requests[1]?.headers["content-type"]).toBeUndefined();
  });

  it.each([429, 502, 504])("retries one read after HTTP %i", async (status) => {
    const { server, client } = await serverWith([
      { status, headers: { "retry-after": "0" }, body: { error: "temporary" } },
      { body: { results: [memoryFixture()] } },
    ]);

    await expect(client.search("query", 5)).resolves.toHaveLength(1);
    expect(server.requests).toHaveLength(2);
  });

  it("retries one read after a connection failure", async () => {
    const { server, client } = await serverWith([
      { destroySocket: true },
      { body: { results: [memoryFixture()] } },
    ]);
    await expect(client.search("query", 5)).resolves.toHaveLength(1);
    expect(server.requests).toHaveLength(2);
  });

  it("retries one read after an AbortError timeout", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new DOMException("timed out", "AbortError"))
      .mockResolvedValueOnce(jsonResponse({ results: [memoryFixture()] }));
    const client = new Mem0Client(configFor("https://mem0.example.com"), {
      fetch: fetchMock,
      sleep: async () => {},
    });

    await expect(client.search("query", 5)).resolves.toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    [400, "INVALID_ARGUMENT"],
    [401, "UNAUTHORIZED"],
    [404, "NOT_FOUND"],
    [409, "CONFLICT"],
    [500, "UPSTREAM_UNAVAILABLE"],
  ] as const)("maps HTTP %i to %s without retry", async (status, code) => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        jsonResponse({ error: "safe upstream message" }, status),
      );
    const client = new Mem0Client(configFor("https://mem0.example.com"), {
      fetch: fetchMock,
      sleep: async () => {},
    });

    await expect(client.search("query", 5)).rejects.toMatchObject({ code });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not retry an unconfigured reflection 503", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        jsonResponse({ error: "Graph reflection is not configured" }, 503),
      );
    const client = new Mem0Client(configFor("https://mem0.example.com"), {
      fetch: fetchMock,
      sleep: async () => {},
    });

    await expect(client.reflect("query")).rejects.toMatchObject({
      code: "UPSTREAM_UNAVAILABLE",
      retryable: false,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      new Response("<html>bad</html>", {
        headers: { "content-type": "text/html" },
      }),
      "content type",
    ],
    [
      new Response("{bad", { headers: { "content-type": "application/json" } }),
      "JSON",
    ],
    [
      new Response(Uint8Array.from([0xff]), {
        headers: { "content-type": "application/json" },
      }),
      "UTF-8",
    ],
    [jsonResponse({ results: [{ id: "missing-fields" }] }), "schema"],
    [
      new Response(`"${"x".repeat(2 * 1024 * 1024)}"`, {
        headers: { "content-type": "application/json" },
      }),
      "2 MiB",
    ],
  ])(
    "rejects an upstream protocol violation: %s",
    async (response, expectedMessage) => {
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(response);
      const client = new Mem0Client(configFor("https://mem0.example.com"), {
        fetch: fetchMock,
        sleep: async () => {},
      });

      await expect(client.search("query", 5)).rejects.toEqual(
        expect.objectContaining<Partial<MemoryError>>({
          code: "UPSTREAM_PROTOCOL_ERROR",
          message: expect.stringContaining(expectedMessage),
        }),
      );
      expect(fetchMock).toHaveBeenCalledTimes(1);
    },
  );

  it("preserves search relevance order", async () => {
    const ordered = [
      memoryFixture({ id: "high", score: 0.95 }),
      memoryFixture({ id: "low", score: 0.2 }),
    ];
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ results: ordered }));
    const client = new Mem0Client(configFor("https://mem0.example.com"), {
      fetch: fetchMock,
    });
    expect(
      (await client.search("query", 5)).map((memory) => memory.id),
    ).toEqual(["high", "low"]);
  });

  it.each(["search", "get", "recent", "reflect"] as const)(
    "rejects a scope mismatch returned by %s",
    async (operation) => {
      const foreignMemory = memoryFixture({ agent_id: "foreign" });
      const foreignReflection = reflectionFixture();
      const evidence = foreignReflection.evidences[0];
      if (evidence === undefined)
        throw new Error("fixture must contain evidence");
      evidence.evidence_memory = foreignMemory;

      const body =
        operation === "reflect"
          ? foreignReflection
          : operation === "get"
            ? foreignMemory
            : { results: [foreignMemory] };
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValue(jsonResponse(body));
      const client = new Mem0Client(configFor("https://mem0.example.com"), {
        fetch: fetchMock,
      });
      const call =
        operation === "search"
          ? client.search("query", 5)
          : operation === "get"
            ? client.get("memory-1")
            : operation === "recent"
              ? client.recent(5)
              : client.reflect("query");

      await expect(call).rejects.toMatchObject({ code: "SCOPE_VIOLATION" });
    },
  );

  it("treats high-uncertainty no-evidence reflection as success", async () => {
    const result = reflectionFixture({
      result: "I cannot answer reliably from the retrieved memories.",
      uncertainty: "high",
      evidences: [],
      relation_paths: [],
      limitations: "No relevant stored memory evidence was found.",
    });
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse(result));
    const client = new Mem0Client(configFor("https://mem0.example.com"), {
      fetch: fetchMock,
    });

    await expect(client.reflect("unknown relationship")).resolves.toEqual(
      result,
    );
  });
});
