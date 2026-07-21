import { describe, expect, it } from "vitest";

import {
  upstreamErrorSchema,
  upstreamMemorySchema,
  upstreamReflectSchema,
} from "../../src/mem0/schemas.js";
import { memoryFixture, reflectionFixture } from "../helpers/fixtures.js";

describe("upstream schemas", () => {
  it("accepts a complete memory and preserves unknown upstream fields", () => {
    const parsed = upstreamMemorySchema.parse({
      ...memoryFixture(),
      future_field: "kept",
    });
    expect(parsed.future_field).toBe("kept");
  });

  it("allows optional upstream scope fields for ScopeGuard to reject later", () => {
    const {
      user_id: _userId,
      agent_id: _agentId,
      ...withoutScope
    } = memoryFixture();
    expect(upstreamMemorySchema.parse(withoutScope)).toEqual(withoutScope);
  });

  it.each([
    { created_at: "not-a-date" },
    { updated_at: "2026-07-21" },
    { metadata: [] },
    { score: "high" },
  ])("rejects an invalid memory field %#", (override) => {
    expect(() =>
      upstreamMemorySchema.parse({ ...memoryFixture(), ...override }),
    ).toThrow();
  });

  it("requires documented memory fields", () => {
    const { memory: _memory, ...missingMemory } = memoryFixture();
    expect(() => upstreamMemorySchema.parse(missingMemory)).toThrow();
  });

  it("accepts evidence-backed and honest no-evidence reflection results", () => {
    expect(
      upstreamReflectSchema.parse(reflectionFixture()).evidences,
    ).toHaveLength(1);
    expect(
      upstreamReflectSchema.parse(
        reflectionFixture({
          result: "I cannot answer reliably from the retrieved memories.",
          uncertainty: "high",
          evidences: [],
          relation_paths: [],
          limitations: "No relevant stored memory evidence was found.",
        }),
      ).evidences,
    ).toEqual([]);
  });

  it.each([
    { uncertainty: "certain" },
    { request_id: "" },
    { evidences: [{ relationship: {} }] },
    { relation_paths: [{ entity_ids: ["entity-1"] }] },
  ])("rejects an invalid reflection field %#", (override) => {
    expect(() =>
      upstreamReflectSchema.parse({ ...reflectionFixture(), ...override }),
    ).toThrow();
  });

  it("parses known error bodies and ignores additional fields", () => {
    expect(
      upstreamErrorSchema.parse({
        error: "Memory not found",
        mutation_id: "mutation-1",
        extra: true,
      }),
    ).toMatchObject({
      error: "Memory not found",
      mutation_id: "mutation-1",
      extra: true,
    });
  });
});
