import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import { parseConfig } from "../../src/config.js";
import { Mem0Client } from "../../src/mem0/client.js";

const live = process.env.MEM0_LIVE_TEST === "1" ? describe : describe.skip;

live("mem0 live smoke", () => {
  it("exercises the disposable namespace lifecycle", async () => {
    const suffix = `${Date.now()}-${randomUUID()}`;
    const config = parseConfig({
      MEM0_BASE_URL: process.env.MEM0_BASE_URL,
      MEM0_API_KEY: process.env.MEM0_API_KEY,
      MEM0_USER_ID: `mcp-smoke:${suffix}`,
      MEM0_AGENT_ID: `codex:mcp-smoke:${suffix}`,
    });
    const client = new Mem0Client(config);
    const createdIds: string[] = [];

    try {
      const first = await client.remember(
        "The live smoke project uses TypeScript.",
        { smoke: suffix },
      );
      expect(first.status).toBe("completed");
      if (first.status === "completed") {
        createdIds.push(...first.results.map((item) => item.id));
      }

      const second = await client.remember(
        "The TypeScript project exposes an MCP server.",
        { smoke: suffix },
      );
      expect(second.status).toBe("completed");
      if (second.status === "completed") {
        createdIds.push(...second.results.map((item) => item.id));
      }

      const search = await client.search(
        "Which language does this project use?",
        10,
      );
      expect(search.length).toBeGreaterThan(0);
      const firstMatch = search[0];
      if (firstMatch === undefined) {
        throw new Error("Live search returned no memory");
      }

      const selected = await client.get(firstMatch.id);
      expect(selected.id).toBe(firstMatch.id);

      const updated = await client.update(selected.id, {
        metadata: { smoke: suffix, verified: true },
      });
      expect(updated.metadata.verified).toBe(true);

      const reflected = await client.reflect(
        "How is TypeScript related to the MCP server?",
      );
      expect(reflected.request_id).toBeTruthy();
      expect(["low", "medium", "high"]).toContain(reflected.uncertainty);

      const recent = await client.recent(100);
      expect(
        recent.every(
          (item) =>
            item.user_id === config.userId && item.agent_id === config.agentId,
        ),
      ).toBe(true);
    } finally {
      const cleanup = await Promise.allSettled(
        [...new Set(createdIds)].map((id) => client.forget(id)),
      );
      const failed = cleanup.filter((result) => result.status === "rejected");
      expect(
        failed,
        `Failed to clean ${failed.length} live memories`,
      ).toHaveLength(0);
    }
  }, 300_000);
});
