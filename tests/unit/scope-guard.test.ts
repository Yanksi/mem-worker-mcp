import { describe, expect, it } from "vitest";

import { MemoryError } from "../../src/errors.js";
import { ScopeGuard } from "../../src/security/scope-guard.js";
import {
  memoryFixture,
  projectScope,
  reflectionFixture,
} from "../helpers/fixtures.js";

describe("ScopeGuard", () => {
  const guard = new ScopeGuard(projectScope.userId, projectScope.agentId);

  it("accepts memories and reflection evidence in the configured project", () => {
    expect(() => guard.assertMemories([memoryFixture()])).not.toThrow();
    expect(() => guard.assertReflection(reflectionFixture())).not.toThrow();
  });

  it.each([
    { user_id: undefined },
    { agent_id: undefined },
    { user_id: "foreign-user" },
    { agent_id: "foreign-agent" },
  ])("rejects a missing or mismatched memory scope %#", (override) => {
    const memory = memoryFixture({
      ...override,
      id: "unsafe-memory",
      memory: "private body",
    });

    try {
      guard.assertMemory(memory);
      expect.fail("scope violation should throw");
    } catch (error) {
      expect(error).toBeInstanceOf(MemoryError);
      expect(error).toMatchObject({
        code: "SCOPE_VIOLATION",
        retryable: false,
      });
      expect((error as Error).message).toContain("unsafe-memory");
      expect((error as Error).message).not.toMatch(/foreign|private body/);
    }
  });

  it("rejects the complete memory collection when one item violates scope", () => {
    expect(() =>
      guard.assertMemories([
        memoryFixture(),
        memoryFixture({ id: "memory-2", agent_id: "foreign" }),
      ]),
    ).toThrowError(expect.objectContaining({ code: "SCOPE_VIOLATION" }));
  });

  it.each(["relationship", "source_entity", "target_entity"] as const)(
    "rejects a foreign reflection %s",
    (part) => {
      const reflection = reflectionFixture();
      const evidence = reflection.evidences[0];
      if (evidence === undefined) {
        throw new Error("reflection fixture must contain evidence");
      }
      evidence[part].user_id = "foreign";
      expect(() => guard.assertReflection(reflection)).toThrowError(
        expect.objectContaining({ code: "SCOPE_VIOLATION" }),
      );
    },
  );

  it("rejects a foreign reflection evidence memory", () => {
    const reflection = reflectionFixture();
    const evidence = reflection.evidences[0];
    if (evidence === undefined) {
      throw new Error("reflection fixture must contain evidence");
    }
    evidence.evidence_memory = memoryFixture({
      agent_id: "foreign",
    });
    expect(() => guard.assertReflection(reflection)).toThrowError(
      expect.objectContaining({ code: "SCOPE_VIOLATION" }),
    );
  });

  it("accepts a high-uncertainty reflection with no evidence", () => {
    expect(() =>
      guard.assertReflection(
        reflectionFixture({
          uncertainty: "high",
          evidences: [],
          relation_paths: [],
        }),
      ),
    ).not.toThrow();
  });
});
