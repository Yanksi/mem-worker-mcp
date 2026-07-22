# Vectorize Live Test Consistency Design

## Context

The live MCP lifecycle test currently searches immediately after two successful
memory writes. Cloudflare Vectorize applies upserts asynchronously, so a write
can be durable in D1 before its vector is visible to queries. In addition,
Vectorize string metadata indexes retain only the first 64 bytes. The original
random live-test `agent_id` was 66 ASCII bytes, so exact scoped searches could
never match even after the vector mutation was processed.

## Goal

Use Vectorize-filterable live-test identity values and tolerate the documented
visibility delay while still failing when a newly written, correctly scoped
memory never becomes searchable.

## Non-goals

- Do not change production MCP behavior.
- Do not make an ordinary empty memory search wait or retry.
- Do not change the Worker write response or wait for Vectorize control-plane
  mutation status.

## Design

Generate the random suffix from a UUID with its hyphens removed. This keeps the
live-test `user_id` at 42 bytes and `agent_id` at 48 bytes, below Vectorize's
64-byte indexed-string boundary.

Add a test-local bounded polling helper to `tests/live/mem0.live.test.ts`.
After the two `remember` calls, the test will:

1. Search with the existing query and limit.
2. Accept the result only when at least one memory has the unique live-test
   `smoke` metadata value.
3. Otherwise wait five seconds and search again.
4. Stop after 180 seconds and fail with a clear timeout assertion. This remains
   a bounded guard for Vectorize's documented asynchronous visibility rather
   than an attempt to compensate for an unfilterable identity.

The helper will return the matching search result set so the remainder of the
existing get, update, reflect, recent, forget, and cleanup lifecycle stays
unchanged. Increase the overall test timeout from 300 seconds to 420 seconds so
the two model-backed writes, bounded visibility wait, and remaining lifecycle
have separate execution headroom.

## Failure and Cleanup Behavior

Search request errors continue to fail immediately rather than being hidden as
consistency delay. If visibility times out, the test fails and its existing
`finally` block deletes every memory ID returned by `remember`. No test data is
intentionally retained.

## Verification

- Re-run the live test against the deployed Worker and confirm the full
  lifecycle passes.
- Run the complete local `pnpm check` suite to confirm no production or
  contract behavior changed.
