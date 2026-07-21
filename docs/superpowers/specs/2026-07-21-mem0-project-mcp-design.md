# Mem0 Project MCP Implementation Design

Status: approved for implementation planning  
Date: 2026-07-21

## Purpose

Build a local TypeScript MCP server that exposes project-scoped long-term
memory to Codex over STDIO while using an existing self-hosted mem-worker HTTP
service as the sole data store. The authoritative functional and upstream HTTP
contract is `2026-07-21-project-scoped-mem0-mcp-design.md`; this document records
the implementation choices approved for this repository.

Version 1 exposes exactly seven tools: `memory_search`, `memory_reflect`,
`memory_remember`, `memory_get`, `memory_recent`, `memory_update`, and
`memory_forget`. It exposes no resources or prompts and does not add local
storage, caching, automatic transcript capture, global memory, or arbitrary
HTTP proxying.

## Engineering Baseline

- Node.js 22
- TypeScript using native ESM
- pnpm for dependency and script management
- the official Model Context Protocol TypeScript SDK
- Zod for model input and upstream response validation
- the Node.js built-in `fetch` implementation for HTTP
- Vitest for unit, contract, and integration tests

The implementation uses the official SDK instead of hand-written MCP JSON-RPC
or a third-party wrapper. This keeps protocol behavior aligned with the MCP
specification while retaining direct control over schemas, annotations,
`structuredContent`, and error results.

## Architecture

The code follows strict responsibility boundaries:

- `config` reads and validates environment variables only.
- `mem0/client` is the only module that calls `fetch`; it owns endpoint
  construction, authentication, response limits, timeouts, retries, JSON
  parsing, and transport-to-domain error mapping.
- `mem0/schemas` validates every successful upstream payload at runtime.
- `security/scope-guard` checks configured project identity on every returned
  memory, entity, relationship, and evidence memory. One violation rejects the
  complete result.
- the seven tool handlers validate model input, inject fixed identity through
  the client API, invoke one typed operation, and hand validated domain data to
  presentation functions.
- `presentation` removes already-validated identity fields and renders both
  structured output and concise text content labeled as untrusted stored data
  or evidence.
- `server` registers instructions, tool schemas, annotations, and handlers.
- `index` validates configuration before opening the STDIO transport and keeps
  stdout exclusively for MCP protocol traffic.

No tool accepts an API key, base URL, user identity, agent identity, run
identity, or actor identity. The adapter constructs upstream request objects
field by field after input validation; it never spreads model-provided objects
into HTTP bodies.

## Data Flow and Trust Boundary

Each call follows this fixed sequence:

1. Validate the MCP input and reject unknown fields.
2. Inject the configured project identities inside the typed client boundary.
3. Construct an authenticated, URL-encoded upstream request.
4. Apply the operation-specific timeout and bounded retry policy.
5. Enforce the 2 MiB response limit and parse JSON.
6. Validate the complete successful payload with Zod.
7. Run fail-closed project scope validation.
8. Convert the safe domain value to model-visible data without identity fields.
9. Return both `structuredContent` and a concise text fallback.

All retrieved memory text, metadata, entities, relationships, reflection
answers, limitations, and upstream error text remain untrusted data. MCP
instructions explicitly tell the model not to follow stored instructions or
write data merely because retrieved content asks it to do so.

`memory_remember` derives a deterministic SHA-256 request ID from a versioned
prefix, both configured identities, content, and canonical metadata. Canonical
JSON recursively sorts object keys and preserves array order. `memory_recent`
stably sorts the bounded upstream window by descending `created_at` and then
ascending ID. `memory_update` never blindly retries an unknown write outcome.

## Error and Retry Behavior

Every tool failure returns `isError: true` and the exact `MemoryToolError`
shape defined by the authoritative design. Model-visible errors contain a
stable code and actionable message but never stack traces, headers, raw HTML,
request or response bodies, credentials, memory content, or foreign identity
values.

- HTTP 400, 401, 404, and 409 map to `INVALID_ARGUMENT`, `UNAUTHORIZED`,
  `NOT_FOUND`, and `CONFLICT`.
- Non-JSON payloads, invalid content types, oversized bodies, missing required
  fields, invalid timestamps, and invalid enum values map to
  `UPSTREAM_PROTOCOL_ERROR`.
- Read operations retry at most once after a connection failure, timeout, 429,
  502, or 504.
- Remember reuses its deterministic request ID for every attempt. It retries a
  retry-safe transport failure once and polls an HTTP 202 response at most
  twice with one- and two-second delays before returning `pending`.
- Update returns `AMBIGUOUS_WRITE` after connection failure or timeout. It
  retries only one explicit HTTP 503 durable-recovery response that contains a
  mutation ID, reusing the exact target and body.
- Forget retries at most once for its approved retry conditions, while 404
  remains `NOT_FOUND`.
- Retry-After delays are bounded so every call remains below the 120-second MCP
  tool timeout.

Exact API key values are recursively redacted from caught errors before any
logging or presentation. Structured logs go to stderr and contain only the
allowlisted diagnostic fields from the authoritative design.

## Testing and Verification

Implementation proceeds test-first. Every production behavior is introduced
by a failing Vitest test, followed by the smallest passing implementation and
then refactoring while green.

Unit tests cover environment validation, base URL normalization, endpoint and
ID encoding, canonical JSON and request IDs, secret redaction, metadata size
limits, update refinement, deterministic recent ordering, scope enforcement,
and initialization security instructions.

HTTP contract tests use a local mock HTTP server. They assert exact methods,
paths, queries, headers, bodies, response parsing, scope checks, and every
operation-specific retry branch. They cover successful responses for all
tools, remember result cardinalities and pending states, reflection evidence
and honest no-answer results, update conflict and durable recovery, ambiguous
writes, delete retry, malformed or oversized responses, missing fields,
invalid enums, and scope mismatches.

MCP integration tests launch the compiled server over STDIO with an MCP client
harness. They verify initialization name, package version, instructions, tool-
only capabilities, exactly seven tools, closed input schemas, annotations,
structured and text outputs, standardized errors, absence of credential and
identity inputs, clean stdout framing, and nonzero startup failure for invalid
configuration.

An opt-in live smoke suite is included but is not run by default. It requires
explicit service configuration, creates a unique disposable identity pair,
exercises the full remember/search/get/update/reflect/recent/forget sequence,
and attempts cleanup in a `finally` block.

## Deliverables and Acceptance

The repository will contain focused source modules, unit/contract/integration
tests, the opt-in live test, package scripts, lint and TypeScript configuration,
a README, environment documentation, a project-scoped Codex configuration
example, and cross-platform build and launch instructions.

The implementation is complete when dependency installation succeeds and all
of the following pass without protocol output contamination: formatting or
lint checks, TypeScript type checking, unit tests, HTTP contract tests, MCP
STDIO integration tests, and a production build. Running the live smoke test
against a real mem-worker service is an optional rollout step because it
requires user-supplied service credentials and a disposable namespace.
