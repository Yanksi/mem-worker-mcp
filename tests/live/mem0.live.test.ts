import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import { parseConfig } from "../../src/config.js";
import { MemoryError } from "../../src/errors.js";
import { Mem0Client } from "../../src/mem0/client.js";
import type { UpstreamMemory } from "../../src/mem0/types.js";

const SEARCH_VISIBILITY_TIMEOUT_MS = 180_000;
const SEARCH_VISIBILITY_POLL_MS = 5_000;

async function searchUntilVisible(
  client: Mem0Client,
  query: string,
  limit: number,
  smoke: string,
): Promise<UpstreamMemory[]> {
  const deadline = Date.now() + SEARCH_VISIBILITY_TIMEOUT_MS;

  while (true) {
    const results = await client.search(query, limit);
    if (results.some((item) => item.metadata.smoke === smoke)) {
      return results;
    }

    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      throw new Error(
        `Timed out waiting ${SEARCH_VISIBILITY_TIMEOUT_MS}ms for the live memory to become searchable`,
      );
    }
    await new Promise<void>((resolve) =>
      setTimeout(resolve, Math.min(SEARCH_VISIBILITY_POLL_MS, remaining)),
    );
  }
}

const live = process.env.MEM0_LIVE_TEST === "1" ? describe : describe.skip;

live("mem0 live smoke", () => {
  it("exercises the disposable namespace lifecycle", async () => {
    const suffix = randomUUID().replaceAll("-", "");
    const config = parseConfig({
      MEM0_BASE_URL: process.env.MEM0_BASE_URL,
      MEM0_API_KEY: process.env.MEM0_API_KEY,
      MEM0_USER_ID: `mcp-smoke:${suffix}`,
      MEM0_AGENT_ID: `codex:mcp-smoke:${suffix}`,
    });
    const client = new Mem0Client(config);
    const createdIds = new Set<string>();

    try {
      const first = await client.remember(
        "The live smoke project uses TypeScript.",
        { smoke: suffix },
      );
      expect(first.status).toBe("completed");
      if (first.status === "completed") {
        for (const item of first.results) {
          createdIds.add(item.id);
        }
      }

      const second = await client.remember(
        "The TypeScript project exposes an MCP server.",
        { smoke: suffix },
      );
      expect(second.status).toBe("completed");
      if (second.status === "completed") {
        for (const item of second.results) {
          createdIds.add(item.id);
        }
      }

      const search = await searchUntilVisible(
        client,
        "Which language does this project use?",
        10,
        suffix,
      );
      expect(search.some((item) => item.metadata.smoke === suffix)).toBe(true);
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
      expect(
        reflected.evidences.length > 0 || reflected.uncertainty === "high",
      ).toBe(true);

      const recent = await client.recent(100);
      expect(
        recent.every(
          (item) =>
            item.user_id === config.userId && item.agent_id === config.agentId,
        ),
      ).toBe(true);
      for (let index = 1; index < recent.length; index += 1) {
        const previous = recent[index - 1];
        const current = recent[index];
        if (previous === undefined || current === undefined) {
          throw new Error("Recent ordering comparison was out of bounds");
        }
        const timeDifference =
          Date.parse(previous.created_at) - Date.parse(current.created_at);
        expect(
          timeDifference > 0 ||
            (timeDifference === 0 && previous.id <= current.id),
        ).toBe(true);
      }

      const idsToDelete = [...createdIds];
      const deletedId = idsToDelete[0];
      if (deletedId === undefined) {
        throw new Error("Live remember calls returned no memory IDs");
      }
      for (const id of idsToDelete) {
        await client.forget(id);
        createdIds.delete(id);
      }
      try {
        await client.get(deletedId);
        createdIds.add(deletedId);
        throw new Error("Deleted live memory remained readable");
      } catch (error) {
        if (!(error instanceof MemoryError && error.code === "NOT_FOUND")) {
          createdIds.add(deletedId);
          throw error;
        }
      }
    } finally {
      const cleanup = await Promise.allSettled(
        [...createdIds].map((id) => client.forget(id)),
      );
      const failed = cleanup.filter((result) => result.status === "rejected");
      expect(
        failed,
        `Failed to clean ${failed.length} live memories`,
      ).toHaveLength(0);
    }
  }, 420_000);
});
