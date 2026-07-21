import { createHash } from "node:crypto";

import type { Mem0Config } from "../config.js";

function serialize(value: unknown, ancestors: WeakSet<object>): string {
  if (value === null) {
    return "null";
  }

  switch (typeof value) {
    case "boolean":
      return value ? "true" : "false";
    case "number":
      if (!Number.isFinite(value)) {
        throw new TypeError("Metadata must contain only finite JSON numbers");
      }
      return JSON.stringify(value);
    case "string":
      return JSON.stringify(value);
    case "object": {
      if (ancestors.has(value)) {
        throw new TypeError("Metadata must not contain cyclic JSON values");
      }
      ancestors.add(value);
      try {
        if (Array.isArray(value)) {
          return `[${value.map((item) => serialize(item, ancestors)).join(",")}]`;
        }

        const prototype = Object.getPrototypeOf(value);
        if (prototype !== Object.prototype && prototype !== null) {
          throw new TypeError("Metadata must contain only plain JSON objects");
        }
        const objectValue = value as Record<string, unknown>;
        const properties = Object.keys(objectValue)
          .sort()
          .map(
            (key) =>
              `${JSON.stringify(key)}:${serialize(objectValue[key], ancestors)}`,
          );
        return `{${properties.join(",")}}`;
      } finally {
        ancestors.delete(value);
      }
    }
    default:
      throw new TypeError("Metadata must contain only JSON values");
  }
}

export function canonicalJson(value: unknown): string {
  return serialize(value, new WeakSet());
}

export function createRememberRequestId(
  scope: Pick<Mem0Config, "userId" | "agentId">,
  content: string,
  metadata: Record<string, unknown>,
): string {
  const input = [
    "mem0-mcp-remember-v1",
    scope.userId,
    scope.agentId,
    content,
    canonicalJson(metadata),
  ].join("\n");

  return createHash("sha256").update(input, "utf8").digest("hex");
}
