# Vectorize Live Test Consistency Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep live-test identity metadata within Vectorize's 64-byte filter boundary and wait only for newly written, scoped memories to become queryable.

**Architecture:** Keep the fixture and retry policy entirely inside the live test. A hyphen-free UUID suffix keeps `user_id` and `agent_id` below Vectorize's 64-byte indexed-string boundary. A small helper repeatedly calls the existing `Mem0Client.search` method, returns as soon as a result carries the run's unique `smoke` metadata, propagates request errors immediately, and throws after a 180-second visibility deadline.

**Tech Stack:** TypeScript, Vitest, Node.js timers, existing `Mem0Client` and `UpstreamMemory` types.

---

### Task 1: Add bounded Vectorize visibility polling

**Files:**
- Modify: `tests/live/mem0.live.test.ts:1-100`
- Test: `tests/live/mem0.live.test.ts`

- [ ] **Step 1: Verify the existing live test demonstrates the immediate-search failure**

Run in PowerShell:

```powershell
$env:MEM0_BASE_URL = [Environment]::GetEnvironmentVariable('MEM0_BASE_URL', 'User')
$env:MEM0_API_KEY = [Environment]::GetEnvironmentVariable('MEM0_API_KEY', 'User')
pnpm test:live
```

Expected baseline: the test reaches `memory_search` after successful writes but times out because its 66-byte `agent_id` exceeds Vectorize's 64-byte indexed-string boundary. This red state was observed after the production D1 migration was applied and persisted beyond six minutes in an isolated diagnostic.

- [ ] **Step 2: Add a test-local polling helper**

Add the `UpstreamMemory` type import, constants, and helper near the top of `tests/live/mem0.live.test.ts`:

```typescript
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
```

The call to `client.search` is outside any catch block so network, protocol, authorization, and upstream errors still fail immediately.

- [ ] **Step 3: Replace only the immediate search in the lifecycle**

Replace the long timestamp-plus-UUID suffix:

```typescript
const suffix = `${Date.now()}-${randomUUID()}`;
```

with a 32-byte ASCII suffix:

```typescript
const suffix = randomUUID().replaceAll("-", "");
```

This makes `mcp-smoke:${suffix}` 42 bytes and
`codex:mcp-smoke:${suffix}` 48 bytes, so both indexed metadata values remain
fully filterable.

Replace:

```typescript
const search = await client.search(
  "Which language does this project use?",
  10,
);
expect(search.length).toBeGreaterThan(0);
expect(search.some((item) => item.metadata.smoke === suffix)).toBe(true);
```

with:

```typescript
const search = await searchUntilVisible(
  client,
  "Which language does this project use?",
  10,
  suffix,
);
expect(search.some((item) => item.metadata.smoke === suffix)).toBe(true);
```

Leave the subsequent get, update, reflect, recent, forget, and `finally` cleanup code unchanged. Change the test's final timeout argument from `300_000` to `420_000` so the larger visibility budget does not consume the lifecycle's execution headroom.

- [ ] **Step 4: Run the live lifecycle test and verify green**

Run in PowerShell:

```powershell
$env:MEM0_BASE_URL = [Environment]::GetEnvironmentVariable('MEM0_BASE_URL', 'User')
$env:MEM0_API_KEY = [Environment]::GetEnvironmentVariable('MEM0_API_KEY', 'User')
pnpm test:live
```

Expected: `tests/live/mem0.live.test.ts` passes after polling until the scoped vector becomes visible, and its `finally` block removes all created test memories.

- [ ] **Step 5: Run the complete local verification suite**

Run:

```powershell
pnpm check
```

Expected: formatting, type checking, build, 128 non-live tests, and compiled STDIO integration tests all pass; the opt-in live test remains skipped in the ordinary suite.

- [ ] **Step 6: Commit the implementation only**

Run:

```powershell
git add -- tests/live/mem0.live.test.ts
git commit -m "test: tolerate vectorize indexing delay"
```

Expected: the commit contains only `tests/live/mem0.live.test.ts`; project-local `.codex/config.toml` and the original untracked design document remain uncommitted.
