import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  canonicalJson,
  createRememberRequestId,
} from "../../src/mem0/idempotency.js";

const scope = {
  userId: "yanks:project:mem-worker",
  agentId: "codex:project:mem-worker",
};

describe("canonicalJson", () => {
  it("sorts object keys recursively and preserves array order", () => {
    expect(
      canonicalJson({ b: 1, a: { d: 2, c: [3, { z: false, y: null }] } }),
    ).toBe('{"a":{"c":[3,{"y":null,"z":false}],"d":2},"b":1}');
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, undefined, 1n])(
    "rejects a non-JSON value %s",
    (value) => {
      expect(() => canonicalJson({ value })).toThrow(/JSON/);
    },
  );

  it("rejects cyclic metadata", () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() => canonicalJson(cyclic)).toThrow(/cyclic/i);
  });
});

describe("createRememberRequestId", () => {
  it("matches the documented SHA-256 input", () => {
    const metadata = { source: "decision", nested: { b: 2, a: 1 } };
    const canonical = canonicalJson(metadata);
    const expected = createHash("sha256")
      .update(
        `mem0-mcp-remember-v1\n${scope.userId}\n${scope.agentId}\nUse TypeScript\n${canonical}`,
        "utf8",
      )
      .digest("hex");

    expect(createRememberRequestId(scope, "Use TypeScript", metadata)).toBe(
      expected,
    );
  });

  it("is stable across metadata key order", () => {
    expect(createRememberRequestId(scope, "fact", { a: 1, b: 2 })).toBe(
      createRememberRequestId(scope, "fact", { b: 2, a: 1 }),
    );
  });

  it("changes when metadata changes", () => {
    expect(createRememberRequestId(scope, "fact", { a: 1 })).not.toBe(
      createRememberRequestId(scope, "fact", { a: 2 }),
    );
  });
});
