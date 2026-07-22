import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it, vi } from "vitest";

import { MemoryError } from "../../src/errors.js";
import { handleForget } from "../../src/tools/forget.js";
import { handleGet } from "../../src/tools/get.js";
import { handleRecent } from "../../src/tools/recent.js";
import { handleReflect } from "../../src/tools/reflect.js";
import { registerMemoryTools } from "../../src/tools/register.js";
import { handleRemember } from "../../src/tools/remember.js";
import {
  forgetToolOutputSchema,
  getToolOutputSchema,
  metadataSchema,
  recentInputSchema,
  recentToolOutputSchema,
  reflectToolOutputSchema,
  rememberInputSchema,
  rememberToolOutputSchema,
  searchInputSchema,
  searchToolOutputSchema,
  updateInputSchema,
  updateToolOutputSchema,
} from "../../src/tools/schemas.js";
import { handleSearch } from "../../src/tools/search.js";
import type { Mem0Operations } from "../../src/tools/types.js";
import { handleUpdate } from "../../src/tools/update.js";
import { memoryFixture, reflectionFixture } from "../helpers/fixtures.js";

function fakeOperations(): Mem0Operations {
  return {
    search: vi.fn().mockResolvedValue([memoryFixture({ score: 0.9 })]),
    reflect: vi.fn().mockResolvedValue(reflectionFixture()),
    remember: vi.fn().mockResolvedValue({
      status: "completed",
      results: [memoryFixture()],
    }),
    get: vi.fn().mockResolvedValue(memoryFixture()),
    recent: vi.fn().mockResolvedValue([memoryFixture()]),
    update: vi.fn().mockResolvedValue(memoryFixture({ memory: "updated" })),
    forget: vi.fn().mockResolvedValue({ deleted: true, id: "memory-1" }),
  };
}

describe("tool input schemas", () => {
  it("applies documented defaults and rejects unknown properties", () => {
    expect(searchInputSchema.parse({ query: "decision" })).toEqual({
      query: "decision",
      limit: 10,
    });
    expect(recentInputSchema.parse({})).toEqual({ limit: 20 });
    expect(
      searchInputSchema.safeParse({ query: "decision", user_id: "override" })
        .success,
    ).toBe(false);
  });

  it("enforces string and numeric limits", () => {
    expect(searchInputSchema.safeParse({ query: "" }).success).toBe(false);
    expect(
      searchInputSchema.safeParse({ query: "x".repeat(4001) }).success,
    ).toBe(false);
    expect(searchInputSchema.safeParse({ query: "x", limit: 0 }).success).toBe(
      false,
    );
    expect(searchInputSchema.safeParse({ query: "x", limit: 51 }).success).toBe(
      false,
    );
  });

  it("requires object metadata at most 16 KiB in canonical JSON", () => {
    expect(metadataSchema.safeParse([]).success).toBe(false);
    expect(
      rememberInputSchema.safeParse({
        content: "fact",
        metadata: { kind: "decision" },
      }).success,
    ).toBe(true);
    expect(
      rememberInputSchema.safeParse({
        content: "fact",
        metadata: { value: "x".repeat(16 * 1024) },
      }).success,
    ).toBe(false);
  });

  it("requires update content or metadata and rejects empty content", () => {
    expect(updateInputSchema.safeParse({ id: "memory-1" }).success).toBe(false);
    expect(
      updateInputSchema.safeParse({ id: "memory-1", content: "" }).success,
    ).toBe(false);
    expect(
      updateInputSchema.safeParse({ id: "memory-1", content: "new" }).success,
    ).toBe(true);
    expect(
      updateInputSchema.safeParse({ id: "memory-1", metadata: {} }).success,
    ).toBe(true);
  });

  it("allows the common structured error through every advertised output schema", () => {
    const error = {
      error: {
        code: "NOT_FOUND",
        message: "Memory not found",
        retryable: false,
        http_status: 404,
      },
    };
    for (const schema of [
      searchToolOutputSchema,
      reflectToolOutputSchema,
      rememberToolOutputSchema,
      getToolOutputSchema,
      recentToolOutputSchema,
      updateToolOutputSchema,
      forgetToolOutputSchema,
    ]) {
      expect(schema.safeParse(error).success).toBe(true);
    }
  });

  it("rejects incomplete success values in advertised output schemas", () => {
    expect(searchToolOutputSchema.safeParse({}).success).toBe(false);
    expect(getToolOutputSchema.safeParse({ id: "memory-1" }).success).toBe(
      false,
    );
    expect(
      rememberToolOutputSchema.safeParse({ status: "completed" }).success,
    ).toBe(false);
  });
});

describe("tool handlers", () => {
  it("maps all seven operations to structured and concise text results", async () => {
    const operations = fakeOperations();
    const results = await Promise.all([
      handleSearch(operations, { query: "decision", limit: 10 }),
      handleReflect(operations, { query: "relationship" }),
      handleRemember(operations, { content: "fact", metadata: {} }),
      handleGet(operations, { id: "memory-1" }),
      handleRecent(operations, { limit: 20 }),
      handleUpdate(operations, { id: "memory-1", content: "updated" }),
      handleForget(operations, { id: "memory-1" }),
    ]);

    expect(results).toHaveLength(7);
    for (const result of results) {
      expect(result.isError).not.toBe(true);
      expect(result.structuredContent).toBeDefined();
      expect(result.content).toEqual([
        expect.objectContaining({
          type: "text",
          text: expect.stringContaining("untrusted"),
        }),
      ]);
    }
    expect(operations.search).toHaveBeenCalledWith("decision", 10);
    expect(operations.update).toHaveBeenCalledWith("memory-1", {
      content: "updated",
    });
  });

  it("returns MemoryToolError instead of throwing", async () => {
    const operations = fakeOperations();
    vi.mocked(operations.get).mockRejectedValue(
      new MemoryError("NOT_FOUND", "Memory not found", false, {
        httpStatus: 404,
      }),
    );

    await expect(
      handleGet(operations, { id: "missing" }),
    ).resolves.toMatchObject({
      isError: true,
      structuredContent: {
        error: { code: "NOT_FOUND", retryable: false, http_status: 404 },
      },
    });
  });
});

describe("tool registration", () => {
  it("registers exactly seven tools with the documented annotations", () => {
    const registered: Array<{ name: string; config: Record<string, unknown> }> =
      [];
    const server = {
      registerTool(name: string, config: Record<string, unknown>): void {
        registered.push({ name, config });
      },
    } as unknown as McpServer;

    registerMemoryTools(server, fakeOperations());

    expect(registered.map(({ name }) => name).sort()).toEqual([
      "memory_forget",
      "memory_get",
      "memory_recent",
      "memory_reflect",
      "memory_remember",
      "memory_search",
      "memory_update",
    ]);
    const annotations = Object.fromEntries(
      registered.map(({ name, config }) => [name, config.annotations]),
    );
    expect(annotations.memory_search).toEqual({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    });
    expect(annotations.memory_update).toEqual({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true,
    });
    expect(annotations.memory_forget).toEqual({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: true,
    });
    const descriptions = Object.fromEntries(
      registered.map(({ name, config }) => [name, config.description]),
    );
    for (const description of Object.values(descriptions)) {
      expect(description).toEqual(expect.any(String));
      expect((description as string).toLowerCase()).toMatch(
        /proactively|when /,
      );
    }
    expect(descriptions.memory_search).toMatch(/earlier project knowledge/i);
    expect(descriptions.memory_reflect).toMatch(/multi-hop/i);
    expect(descriptions.memory_remember).toMatch(/without waiting/i);
    expect(descriptions.memory_update).toMatch(/corrected|superseded/i);
    expect(descriptions.memory_forget).toMatch(/clear intent/i);
  });
});
