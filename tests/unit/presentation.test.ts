import { describe, expect, it } from "vitest";

import { MemoryError } from "../../src/errors.js";
import { toToolError } from "../../src/presentation/error.js";
import { toMemoryView } from "../../src/presentation/memory.js";
import { toReflectView } from "../../src/presentation/reflect.js";
import { memoryFixture, reflectionFixture } from "../helpers/fixtures.js";

describe("memory presentation", () => {
  it("removes redundant identity fields after scope validation", () => {
    const view = toMemoryView(
      memoryFixture({ score: 0.91, run_id: "run-1", actor_id: "actor-1" }),
    );

    expect(view).toEqual({
      id: "memory-1",
      memory: "Use TypeScript for the adapter.",
      metadata: { kind: "decision" },
      created_at: "2026-07-21T18:00:00Z",
      updated_at: "2026-07-21T18:00:00Z",
      score: 0.91,
    });
    expect(JSON.stringify(view)).not.toMatch(
      /user_id|agent_id|run_id|actor_id/,
    );
  });

  it("omits an absent optional score", () => {
    expect(toMemoryView(memoryFixture())).not.toHaveProperty("score");
  });
});

describe("reflection presentation", () => {
  it("preserves complete evidence, paths, uncertainty, limitations, and request ID", () => {
    const reflection = reflectionFixture({
      limitations: "Only stored evidence was considered.",
    });
    const view = toReflectView(reflection);

    expect(view).toMatchObject({
      result: reflection.result,
      uncertainty: "low",
      relation_paths: reflection.relation_paths,
      limitations: reflection.limitations,
      request_id: reflection.request_id,
    });
    expect(view.evidences).toHaveLength(1);
    expect(view.evidences[0]).toMatchObject({
      relationship: { id: "relationship-1", relation_type: "implemented_with" },
      source_entity: { id: "entity-1", name: "Mem0 MCP adapter" },
      target_entity: { id: "entity-2", name: "TypeScript" },
      evidence_memory: { id: "memory-1" },
    });
    expect(JSON.stringify(view)).not.toMatch(
      /user_id|agent_id|run_id|actor_id/,
    );
  });
});

describe("error presentation", () => {
  it("maps every safe domain detail to the documented error shape", () => {
    const result = toToolError(
      new MemoryError("CONFLICT", "Memory content conflicts", false, {
        httpStatus: 409,
        retryAfterSeconds: 5,
        requestId: "request-1",
        mutationId: "mutation-1",
      }),
    );

    expect(result).toEqual({
      content: [{ type: "text", text: "CONFLICT: Memory content conflicts" }],
      structuredContent: {
        error: {
          code: "CONFLICT",
          message: "Memory content conflicts",
          retryable: false,
          http_status: 409,
          retry_after_seconds: 5,
          request_id: "request-1",
          mutation_id: "mutation-1",
        },
      },
      isError: true,
    });
  });

  it("does not expose unknown error text or stacks", () => {
    const result = toToolError(new Error("secret stack content"));
    expect(result.structuredContent).toEqual({
      error: {
        code: "INTERNAL_ERROR",
        message: "The memory tool failed unexpectedly",
        retryable: false,
      },
    });
    expect(JSON.stringify(result)).not.toContain("secret stack content");
  });
});
