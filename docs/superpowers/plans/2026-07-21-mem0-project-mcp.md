# Mem0 Project MCP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and verify a local STDIO MCP server that exposes seven project-scoped memory tools backed by the documented mem-worker HTTP contract.

**Architecture:** A high-level `McpServer` registers strict Zod schemas and delegates to a typed `Mem0Client`. The client alone performs HTTP, while dedicated schema, scope, security, presentation, and tool modules keep validation and trust boundaries independently testable.

**Tech Stack:** Node.js 22, TypeScript ESM, pnpm, `@modelcontextprotocol/sdk` 1.29.x, Zod 4, Vitest, Biome, built-in `fetch`

---

## File Map

Create the following focused units:

- `package.json`, `tsconfig.json`, `vitest.config.ts`, `biome.json`: package and quality configuration.
- `src/config.ts`: environment validation only.
- `src/errors.ts`: stable domain error codes and safe error conversion.
- `src/instructions.ts`: approved initialization instructions.
- `src/logging.ts`: stderr-only allowlisted JSON logging.
- `src/mem0/endpoints.ts`: base URL normalization and URL construction.
- `src/mem0/idempotency.ts`: canonical JSON and remember request IDs.
- `src/mem0/types.ts`: upstream and model-visible domain types.
- `src/mem0/schemas.ts`: upstream runtime schemas only.
- `src/mem0/client.ts`: authenticated HTTP, timeouts, response limits, retries, and parsing.
- `src/security/redaction.ts`: recursive secret removal.
- `src/security/scope-guard.ts`: fail-closed identity validation.
- `src/presentation/memory.ts`, `src/presentation/reflect.ts`, `src/presentation/error.ts`: model-visible outputs.
- `src/tools/*.ts`: one registration module per approved tool plus shared schemas and registration.
- `src/server.ts`: server construction and tool registration.
- `src/index.ts`: configuration-first STDIO startup.
- `tests/unit/*.test.ts`: pure behavior tests.
- `tests/contract/client.test.ts`: mock HTTP contract and retry tests.
- `tests/integration/stdio.test.ts`: compiled MCP process test.
- `tests/live/mem0.live.test.ts`: opt-in disposable-namespace smoke test.
- `README.md`, `.env.example`, `.gitignore`: operator documentation and safe defaults.

### Task 1: Bootstrap the TypeScript package

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `vitest.config.ts`
- Create: `biome.json`
- Create: `.gitignore`
- Test: `tests/unit/bootstrap.test.ts`

- [ ] **Step 1: Write the failing bootstrap test**

```ts
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

describe("package", () => {
  it("declares the production STDIO entry point", async () => {
    const pkg = JSON.parse(await readFile("package.json", "utf8"));
    expect(pkg.type).toBe("module");
    expect(pkg.bin["mem0-project-memory"]).toBe("dist/index.js");
    expect(pkg.engines.node).toBe(">=22");
  });
});
```

- [ ] **Step 2: Run the test and verify RED**

Run: `pnpm vitest run tests/unit/bootstrap.test.ts`  
Expected: FAIL because the package files and Vitest dependency do not exist.

- [ ] **Step 3: Add package and compiler configuration**

`package.json` must define ESM, Node 22, `dist/index.js`, and scripts:

```json
{
  "name": "mem0-project-memory-mcp",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "bin": { "mem0-project-memory": "dist/index.js" },
  "engines": { "node": ">=22" },
  "scripts": {
    "build": "tsc -p tsconfig.json",
    "check": "biome check . && tsc --noEmit && vitest run",
    "format": "biome format --write .",
    "lint": "biome check .",
    "test": "vitest run",
    "test:unit": "vitest run tests/unit",
    "test:contract": "vitest run tests/contract",
    "test:integration": "pnpm build && vitest run tests/integration",
    "test:live": "cross-env MEM0_LIVE_TEST=1 vitest run tests/live"
  },
  "dependencies": {
    "@modelcontextprotocol/sdk": "^1.29.0",
    "zod": "^4.0.0"
  },
  "devDependencies": {
    "@biomejs/biome": "^2.0.0",
    "@types/node": "^22.0.0",
    "cross-env": "^10.0.0",
    "typescript": "^5.9.0",
    "vitest": "^3.2.0"
  }
}
```

`tsconfig.json` uses `NodeNext`, `strict`, `noUncheckedIndexedAccess`,
`exactOptionalPropertyTypes`, `rootDir: "src"`, and emits only `src/**/*.ts` to
`dist`. `vitest.config.ts` includes `tests/**/*.test.ts`, uses the Node
environment, and sets explicit 10-second unit-test timeouts. Biome checks
`src`, `tests`, and configuration files without rewriting generated output.

- [ ] **Step 4: Install and verify GREEN**

Run: `pnpm install && pnpm vitest run tests/unit/bootstrap.test.ts`  
Expected: PASS and a new `pnpm-lock.yaml`.

- [ ] **Step 5: Commit**

```bash
git add package.json pnpm-lock.yaml tsconfig.json vitest.config.ts biome.json .gitignore tests/unit/bootstrap.test.ts
git commit -m "build: bootstrap TypeScript MCP package"
```

### Task 2: Configuration, endpoints, and deterministic idempotency

**Files:**
- Create: `src/config.ts`
- Create: `src/mem0/endpoints.ts`
- Create: `src/mem0/idempotency.ts`
- Test: `tests/unit/config.test.ts`
- Test: `tests/unit/endpoints.test.ts`
- Test: `tests/unit/idempotency.test.ts`

- [ ] **Step 1: Write failing tests for the public APIs**

```ts
expect(() => parseConfig({})).toThrowError(/MEM0_BASE_URL/);
expect(parseConfig(validEnv).baseUrl.href).toBe("https://mem0.example.com/v1/");
expect(() => parseConfig({ ...validEnv, MEM0_BASE_URL: "http://example.com" })).toThrow();
expect(normalizeBaseUrl("http://127.0.0.1:8787/v1/").href).toBe("http://127.0.0.1:8787/v1/");
expect(buildMemoryUrl(base, "a/b", "owner project").href).toBe(
  "https://mem0.example.com/v1/memories/a%2Fb?user_id=owner+project",
);
expect(canonicalJson({ b: 1, a: { d: 2, c: [3, 1] } })).toBe('{"a":{"c":[3,1],"d":2},"b":1}');
expect(createRememberRequestId(scope, "fact", { a: 1, b: 2 })).toBe(
  createRememberRequestId(scope, "fact", { b: 2, a: 1 }),
);
expect(createRememberRequestId(scope, "fact", { a: 1 })).not.toBe(
  createRememberRequestId(scope, "fact", { a: 2 }),
);
```

- [ ] **Step 2: Run and verify RED**

Run: `pnpm vitest run tests/unit/config.test.ts tests/unit/endpoints.test.ts tests/unit/idempotency.test.ts`  
Expected: FAIL because the imported modules do not exist.

- [ ] **Step 3: Implement exact configuration contracts**

```ts
export type Mem0Config = {
  baseUrl: URL;
  apiKey: string;
  userId: string;
  agentId: string;
};

export function parseConfig(env: NodeJS.ProcessEnv | Record<string, string | undefined>): Mem0Config;
export function normalizeBaseUrl(input: string): URL;
export function buildEndpoint(baseUrl: URL, path: string): URL;
export function buildMemoryUrl(baseUrl: URL, id: string, userId: string): URL;
export function canonicalJson(value: unknown): string;
export function createRememberRequestId(
  scope: Pick<Mem0Config, "userId" | "agentId">,
  content: string,
  metadata: Record<string, unknown>,
): string;
```

Reject blank values and control characters. Accept absolute HTTP or HTTPS only,
reject credentials/query/fragment, require HTTPS except `localhost`,
`127.0.0.0/8`, and `::1`, strip trailing slashes, and normalize exactly one
`/v1/`. Hash UTF-8 input with SHA-256 using the documented versioned prefix.

- [ ] **Step 4: Verify GREEN**

Run: `pnpm vitest run tests/unit/config.test.ts tests/unit/endpoints.test.ts tests/unit/idempotency.test.ts`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/config.ts src/mem0/endpoints.ts src/mem0/idempotency.ts tests/unit/config.test.ts tests/unit/endpoints.test.ts tests/unit/idempotency.test.ts
git commit -m "feat: validate project configuration and request identity"
```

### Task 3: Domain types, upstream schemas, errors, and scope security

**Files:**
- Create: `src/mem0/types.ts`
- Create: `src/mem0/schemas.ts`
- Create: `src/errors.ts`
- Create: `src/security/redaction.ts`
- Create: `src/security/scope-guard.ts`
- Test: `tests/unit/schemas.test.ts`
- Test: `tests/unit/redaction.test.ts`
- Test: `tests/unit/scope-guard.test.ts`

- [ ] **Step 1: Write failing validation and security tests**

```ts
expect(() => upstreamMemorySchema.parse({ ...memory, created_at: "not-a-date" })).toThrow();
expect(() => upstreamReflectSchema.parse({ ...reflection, uncertainty: "certain" })).toThrow();
expect(redactError(new Error(`outer ${secret}`, { cause: new Error(`inner ${secret}`) }), secret))
  .not.toContain(secret);
expect(() => guard.assertMemories([{ ...memory, agent_id: "foreign" }])).toThrowError(
  expect.objectContaining({ code: "SCOPE_VIOLATION" }),
);
expect(() => guard.assertReflection(foreignRelationshipReflection)).toThrow();
```

- [ ] **Step 2: Run and verify RED**

Run: `pnpm vitest run tests/unit/schemas.test.ts tests/unit/redaction.test.ts tests/unit/scope-guard.test.ts`  
Expected: FAIL because schemas and guards are missing.

- [ ] **Step 3: Implement required types and fail-closed validation**

```ts
export const memoryErrorCodes = [
  "CONFIGURATION_ERROR", "INVALID_ARGUMENT", "UNAUTHORIZED", "NOT_FOUND",
  "CONFLICT", "PENDING", "AMBIGUOUS_WRITE", "UPSTREAM_UNAVAILABLE",
  "UPSTREAM_PROTOCOL_ERROR", "TIMEOUT", "SCOPE_VIOLATION", "INTERNAL_ERROR",
] as const;

export type MemoryErrorCode = (typeof memoryErrorCodes)[number];
export type ErrorDetails = {
  httpStatus?: number;
  retryAfterSeconds?: number;
  requestId?: string;
  mutationId?: string;
};

export type UpstreamMemory = {
  id: string;
  memory: string;
  user_id?: string;
  agent_id?: string;
  run_id?: string;
  actor_id?: string;
  score?: number;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type UpstreamEntity = {
  id: string;
  user_id: string;
  name: string;
  type: string;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type UpstreamRelationship = {
  id: string;
  user_id: string;
  source_entity_id: string;
  target_entity_id: string;
  relation_type: string;
  confidence?: number;
  evidence_memory_id?: string;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type UpstreamReflectResponse = {
  result: string;
  uncertainty: "low" | "medium" | "high";
  evidences: Array<{
    relationship: UpstreamRelationship;
    source_entity: UpstreamEntity;
    target_entity: UpstreamEntity;
    evidence_memory?: UpstreamMemory;
  }>;
  relation_paths: Array<{ entity_ids: string[]; relationship_ids: string[] }>;
  limitations?: string;
  request_id: string;
};

export type RememberResult =
  | { status: "completed"; results: UpstreamMemory[] }
  | { status: "pending"; request_id: string; retryable: true };
export type UpdatePatch = { content?: string; metadata?: Record<string, unknown> };

export class MemoryError extends Error {
  constructor(
    public readonly code: MemoryErrorCode,
    message: string,
    public readonly retryable: boolean,
    public readonly details: ErrorDetails = {},
  ) { super(message); }
}

export class ScopeGuard {
  constructor(private readonly userId: string, private readonly agentId: string) {}
  assertMemory(memory: UpstreamMemory): void;
  assertMemories(memories: UpstreamMemory[]): void;
  assertReflection(result: UpstreamReflectResponse): void;
}
```

Zod schemas require every documented non-optional field, validate ISO 8601
timestamps and uncertainty enums, and use `.passthrough()` for forward-
compatible unknown upstream fields. Scope failures may reveal only the
mismatched record ID, never content or foreign identity values.

- [ ] **Step 4: Verify GREEN**

Run: `pnpm vitest run tests/unit/schemas.test.ts tests/unit/redaction.test.ts tests/unit/scope-guard.test.ts`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/mem0/types.ts src/mem0/schemas.ts src/errors.ts src/security tests/unit/schemas.test.ts tests/unit/redaction.test.ts tests/unit/scope-guard.test.ts
git commit -m "feat: validate upstream data and project scope"
```

### Task 4: Implement read-only Mem0 HTTP operations

**Files:**
- Create: `src/mem0/client.ts`
- Create: `src/logging.ts`
- Test: `tests/contract/client-read.test.ts`

- [ ] **Step 1: Write failing mock-server contract tests**

Create a local Node HTTP server that records requests. Assert exact Bearer
authentication, Accept header, paths, queries, and bodies for:

```ts
await client.search("deployment decision", 10);
await client.get("memory/a");
await client.recent(20);
await client.reflect("How are A and B related?");
```

Add separate tests for one retry after a connection failure, timeout, 429, 502,
and 504; no retry for 400, 401, 404, 409, 500, and reflect configuration 503;
malformed JSON; wrong content type; a body over 2 MiB; missing schema fields;
scope mismatches; search order preservation; recent tie sorting; and a valid
high-uncertainty no-evidence reflection.

- [ ] **Step 2: Run and verify RED**

Run: `pnpm vitest run tests/contract/client-read.test.ts`  
Expected: FAIL because `Mem0Client` does not exist.

- [ ] **Step 3: Implement the client read boundary**

```ts
export type ClientDependencies = {
  fetch?: typeof globalThis.fetch;
  sleep?: (milliseconds: number) => Promise<void>;
  logger?: Logger;
};

export class Mem0Client {
  constructor(config: Mem0Config, dependencies: ClientDependencies = {});
  search(query: string, limit: number): Promise<UpstreamMemory[]>;
  get(id: string): Promise<UpstreamMemory>;
  recent(limit: number): Promise<UpstreamMemory[]>;
  reflect(query: string): Promise<UpstreamReflectResponse>;
}
```

Use per-attempt `AbortController` timeouts of 30 seconds for search/get/recent
and 35 seconds for reflect. Read streams incrementally, reject a declared or
observed body over 2 MiB before parsing, require an application/json media type,
map known HTTP errors, parse Retry-After with a 10-second cap, and allow only
one extra read attempt. Validate then scope-check before returning.

- [ ] **Step 4: Verify GREEN**

Run: `pnpm vitest run tests/contract/client-read.test.ts`  
Expected: PASS with exact request assertions and retry counts.

- [ ] **Step 5: Commit**

```bash
git add src/mem0/client.ts src/logging.ts tests/contract/client-read.test.ts
git commit -m "feat: add scoped Mem0 read client"
```

### Task 5: Implement remember, update, and forget policies

**Files:**
- Modify: `src/mem0/client.ts`
- Test: `tests/contract/client-write.test.ts`

- [ ] **Step 1: Write failing write contract tests**

Assert the exact remember request, including `infer: true`, `async: false`, and
the deterministic request ID. Cover zero/one/multiple results, 202 then 200,
three 202 responses yielding pending, and safe transport retries that reuse the
same ID. For update, cover 200, 409, a connection failure yielding
`AMBIGUOUS_WRITE` with one attempt, and a 503 with `mutation_id` followed by one
successful retry. For forget, cover 200, 404, and one transport retry.

- [ ] **Step 2: Run and verify RED**

Run: `pnpm vitest run tests/contract/client-write.test.ts`  
Expected: FAIL because write methods are absent.

- [ ] **Step 3: Add the exact mutation APIs**

```ts
remember(content: string, metadata: Record<string, unknown>): Promise<
  | { status: "completed"; results: UpstreamMemory[] }
  | { status: "pending"; request_id: string; retryable: true }
>;
update(
  id: string,
  patch: { content?: string; metadata?: Record<string, unknown> },
): Promise<UpstreamMemory>;
forget(id: string): Promise<{ deleted: true; id: string }>;
```

Remember uses a 90-second timeout, at most one retry-safe transport retry, and
one- then two-second 202 delays. Update does not retry connection failures or
timeouts; it performs exactly one recovery retry only for HTTP 503 plus a valid
mutation ID. Forget uses a 30-second timeout and the approved single retry.

- [ ] **Step 4: Verify GREEN and regressions**

Run: `pnpm vitest run tests/contract`  
Expected: PASS for both read and write contracts.

- [ ] **Step 5: Commit**

```bash
git add src/mem0/client.ts tests/contract/client-write.test.ts
git commit -m "feat: add safe Mem0 mutation policies"
```

### Task 6: Presentation and seven MCP tool registrations

**Files:**
- Create: `src/presentation/memory.ts`
- Create: `src/presentation/reflect.ts`
- Create: `src/presentation/error.ts`
- Create: `src/tools/schemas.ts`
- Create: `src/tools/search.ts`
- Create: `src/tools/reflect.ts`
- Create: `src/tools/remember.ts`
- Create: `src/tools/get.ts`
- Create: `src/tools/recent.ts`
- Create: `src/tools/update.ts`
- Create: `src/tools/forget.ts`
- Create: `src/tools/register.ts`
- Test: `tests/unit/presentation.test.ts`
- Test: `tests/unit/tools.test.ts`

- [ ] **Step 1: Write failing presentation and registration tests**

```ts
expect(toMemoryView(memory)).not.toHaveProperty("user_id");
expect(toMemoryView(memory)).not.toHaveProperty("agent_id");
expect(toReflectView(reflection).evidences).toHaveLength(reflection.evidences.length);
expect(toToolError(new MemoryError("NOT_FOUND", "Memory not found", false)).structuredContent)
  .toEqual({ error: { code: "NOT_FOUND", message: "Memory not found", retryable: false } });
expect(metadataSchema.safeParse([]).success).toBe(false);
expect(updateInputSchema.safeParse({ id: "m1" }).success).toBe(false);
expect(rememberInputSchema.safeParse({ content: "x", metadata: oversized }).success).toBe(false);
```

Use a fake `Mem0Operations` implementation to assert each handler calls exactly
one matching operation and returns both `structuredContent` and labeled text.

- [ ] **Step 2: Run and verify RED**

Run: `pnpm vitest run tests/unit/presentation.test.ts tests/unit/tools.test.ts`  
Expected: FAIL because presentation and tools are absent.

- [ ] **Step 3: Implement strict schemas and registrations**

```ts
export interface Mem0Operations {
  search(query: string, limit: number): Promise<UpstreamMemory[]>;
  reflect(query: string): Promise<UpstreamReflectResponse>;
  remember(content: string, metadata: Record<string, unknown>): Promise<RememberResult>;
  get(id: string): Promise<UpstreamMemory>;
  recent(limit: number): Promise<UpstreamMemory[]>;
  update(id: string, patch: UpdatePatch): Promise<UpstreamMemory>;
  forget(id: string): Promise<{ deleted: true; id: string }>;
}

export function registerMemoryTools(server: McpServer, client: Mem0Operations): void;
```

All input schemas are strict, use documented min/max/default rules, and enforce
the 16 KiB canonical metadata limit and update refinement. Register exactly the
documented annotations. Output schemas describe success values; handlers catch
and convert failures to `isError: true`, for which the SDK skips success output
validation. Successful text labels returned content as untrusted stored data or
evidence and never turns it into server instructions.

- [ ] **Step 4: Verify GREEN**

Run: `pnpm vitest run tests/unit/presentation.test.ts tests/unit/tools.test.ts`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/presentation src/tools tests/unit/presentation.test.ts tests/unit/tools.test.ts
git commit -m "feat: expose seven project memory tools"
```

### Task 7: Build the STDIO server and integration test it

**Files:**
- Create: `src/instructions.ts`
- Create: `src/server.ts`
- Create: `src/index.ts`
- Test: `tests/unit/instructions.test.ts`
- Test: `tests/integration/stdio.test.ts`

- [ ] **Step 1: Write failing initialization tests**

Test that the first 512 instruction characters contain project scope, untrusted
data, search/reflect choice, durable-memory guidance, and the prohibition on
credentials. After compiling, spawn the server with `StdioClientTransport` and
valid mock-service environment variables, then assert:

```ts
expect(client.getServerVersion()).toMatchObject({ name: "mem0-project-memory", version: "0.1.0" });
expect(client.getInstructions()).toContain("fixed, project-scoped long-term memory");
const { tools } = await client.listTools();
expect(tools.map((tool) => tool.name).sort()).toEqual(expectedSevenToolNames);
expect(tools.every((tool) => tool.inputSchema.additionalProperties === false)).toBe(true);
expect(JSON.stringify(tools)).not.toMatch(/api.?key|user_id|agent_id|run_id|actor_id/i);
```

Also spawn with a missing variable and assert nonzero exit plus empty stdout.

- [ ] **Step 2: Run and verify RED**

Run: `pnpm build && pnpm vitest run tests/unit/instructions.test.ts tests/integration/stdio.test.ts`  
Expected: FAIL because the server entry point is absent.

- [ ] **Step 3: Implement server construction and startup**

```ts
export function createServer(client: Mem0Operations, version: string): McpServer {
  const server = new McpServer(
    { name: "mem0-project-memory", version },
    { instructions: MCP_INSTRUCTIONS },
  );
  registerMemoryTools(server, client);
  return server;
}

async function main(): Promise<void> {
  const config = parseConfig(process.env);
  const client = new Mem0Client(config);
  const server = createServer(client, packageVersion);
  await server.connect(new StdioServerTransport());
}
```

Catch startup failure only at the process boundary, redact the API key, write a
short configuration-safe message to stderr, and set a nonzero exit code. Add a
Node shebang so the compiled bin works cross-platform.

- [ ] **Step 4: Verify GREEN**

Run: `pnpm build && pnpm vitest run tests/unit/instructions.test.ts tests/integration/stdio.test.ts`  
Expected: PASS, exactly seven tools, clean protocol stdout, and safe startup failure.

- [ ] **Step 5: Commit**

```bash
git add src/instructions.ts src/server.ts src/index.ts tests/unit/instructions.test.ts tests/integration/stdio.test.ts
git commit -m "feat: serve project memory over MCP stdio"
```

### Task 8: Add operator documentation and opt-in live smoke coverage

**Files:**
- Create: `README.md`
- Create: `.env.example`
- Create: `tests/live/mem0.live.test.ts`
- Modify: `.gitignore`

- [ ] **Step 1: Write the skipped-by-default live test**

```ts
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
      const first = await client.remember("The live smoke project uses TypeScript.", { smoke: suffix });
      const second = await client.remember("The TypeScript project exposes an MCP server.", { smoke: suffix });
      expect(first.status).toBe("completed");
      expect(second.status).toBe("completed");
      if (first.status === "completed") createdIds.push(...first.results.map((item) => item.id));
      if (second.status === "completed") createdIds.push(...second.results.map((item) => item.id));

      const search = await client.search("Which language does this project use?", 10);
      expect(search.length).toBeGreaterThan(0);
      const selected = await client.get(search[0]!.id);
      const updated = await client.update(selected.id, { metadata: { smoke: suffix, verified: true } });
      expect(updated.metadata.verified).toBe(true);

      const reflected = await client.reflect("How is TypeScript related to the MCP server?");
      expect(reflected.request_id).toBeTruthy();
      expect(["low", "medium", "high"]).toContain(reflected.uncertainty);
      const recent = await client.recent(100);
      expect(recent.every((item) => item.user_id === config.userId && item.agent_id === config.agentId)).toBe(true);
    } finally {
      const cleanup = await Promise.allSettled([...new Set(createdIds)].map((id) => client.forget(id)));
      const failed = cleanup.filter((result) => result.status === "rejected");
      expect(failed, `Failed to clean ${failed.length} live memories`).toHaveLength(0);
    }
  });
});
```

- [ ] **Step 2: Run and verify the live suite is safely skipped**

Run: `pnpm vitest run tests/live/mem0.live.test.ts`  
Expected: one skipped suite and no network request.

- [ ] **Step 3: Document build, configuration, trust, and rollout**

README must include prerequisites, `pnpm install`, `pnpm build`, all test
commands, the seven tools, every environment variable, the committed project
identity rules, secret forwarding, the exact `.codex/config.toml` example,
restart guidance, Windows/macOS/Linux path examples, error semantics, live test
opt-in and disposable namespace warning, and configuration-only rollback.
`.env.example` contains no secret value and labels `MEM0_API_KEY` as host-only.

- [ ] **Step 4: Run full verification**

Run: `pnpm lint`  
Expected: PASS with no diagnostics.

Run: `pnpm build`  
Expected: PASS and `dist/index.js` begins with the Node shebang.

Run: `pnpm test`  
Expected: all unit, contract, and integration tests pass; live suite is skipped.

Run: `pnpm check`  
Expected: PASS with clean formatter/lint, type-check, and test output.

- [ ] **Step 5: Refresh the structural index if available**

Run the installed graphify equivalent for the current CLI (`graphify update .`)
and record the indexed file/symbol/relationship counts. Do not commit generated
graph output unless the repository explicitly tracks it.

- [ ] **Step 6: Commit**

```bash
git add README.md .env.example .gitignore tests/live/mem0.live.test.ts
git commit -m "docs: add Mem0 MCP operation and live smoke guide"
```

## Final Review

- [ ] Map every acceptance criterion in the authoritative design to a passing test.
- [ ] Confirm `git status --short` shows only the user's pre-existing source design document, if it remains intentionally untracked.
- [ ] Confirm no API key, identity, memory body, or raw response appears in logs or fixtures.
- [ ] Confirm `tools/list` exposes exactly seven tools and no resources or prompts.
- [ ] Confirm all retry-count assertions are bounded and update network failures have exactly one attempt.
