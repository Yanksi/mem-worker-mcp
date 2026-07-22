# Vectorize Live Test Consistency Design

## Context

The live MCP lifecycle test currently searches immediately after two successful
memory writes. Cloudflare Vectorize applies upserts asynchronously, so a write
can be durable in D1 before its vector is visible to queries. This caused the
live test to fail with an empty search result even though both memories were
created and subsequently cleaned up.

## Goal

Make the live test tolerate the documented Vectorize visibility delay while
still failing when a newly written, correctly scoped memory never becomes
searchable.

## Non-goals

- Do not change production MCP behavior.
- Do not make an ordinary empty memory search wait or retry.
- Do not change the Worker write response or wait for Vectorize control-plane
  mutation status.

## Design

Add a test-local bounded polling helper to `tests/live/mem0.live.test.ts`.
After the two `remember` calls, the test will:

1. Search with the existing query and limit.
2. Accept the result only when at least one memory has the unique live-test
   `smoke` metadata value.
3. Otherwise wait five seconds and search again.
4. Stop after 180 seconds and fail with a clear timeout assertion. The limit
   includes headroom above the 124-second visibility delay measured during the
   first post-migration live run.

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
