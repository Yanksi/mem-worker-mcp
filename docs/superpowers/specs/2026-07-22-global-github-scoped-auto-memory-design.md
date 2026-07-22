# Global GitHub-Scoped Automatic Memory Design

- **Date:** 2026-07-22
- **Status:** Approved for implementation planning

## Context

The existing MCP is registered from a trusted project-level
`.codex/config.toml` and receives fixed `MEM0_USER_ID` and `MEM0_AGENT_ID`
values. That setup works for one checkout, but it has to be repeated for every
project and does not provide a stable identity when the same repository is used
from another machine.

The next version will be registered once in the user's Codex configuration and
will derive a private, deterministic project scope from the GitHub `origin`
remote. The same version will also teach Codex to orchestrate the full memory
toolset proactively: recall relevant context, inspect exact records, reflect on
multi-hop relationships, save high-value learning, revise stale facts, and act
on clear deletion intent without requiring the user to name a memory tool.

This design preserves the existing seven-tool MCP surface, HTTP contract,
scope guards, untrusted-memory rules, retry behavior, and opt-in live smoke
test. It changes identity resolution, operator configuration, and model-facing
memory guidance.

## Goals

- Register the MCP once in the user-level Codex `config.toml` so it is
  available in every local project.
- Give all checkouts and linked worktrees of the same GitHub repository the
  same memory scope, including checkouts on different machines.
- Keep forks isolated by using `origin`, never `upstream`, as the repository
  boundary.
- Avoid sending local paths, Git remote URLs, repository names, or embedded Git
  credentials to Mem0.
- Keep every generated indexed identity below Vectorize's 64-byte string
  metadata limit.
- Make Codex proactively remember durable, verified, non-obvious knowledge that
  was expensive to obtain.
- Make Codex proactively use search, get, recent, reflection, update, and forget
  when their semantic conditions are met, without requiring command-like user
  wording.
- Preserve a fully explicit identity mode as a safe fallback.
- Fail closed whenever the repository scope cannot be established
  unambiguously.

## Non-Goals

- Publishing this package to npm or adding an automatic updater.
- Sharing memory between a fork and its upstream repository.
- Calling the GitHub API or requiring a GitHub access token.
- Preserving identity across a GitHub repository rename or ownership transfer.
- Supporting non-GitHub remotes in automatic mode.
- Capturing whole transcripts, raw logs, tool output, or every completed task.
- Adding an end-of-turn `Stop` hook or parsing Codex transcript files.
- Changing the server-side semantic deduplication implementation.
- Adding tools, resources, prompts, or model-controllable identity inputs.

## Approaches Considered

### Canonical GitHub `origin` hash — selected

Normalize the repository's GitHub `origin`, hash the canonical repository key,
and derive both Mem0 identity fields from that digest. This is deterministic
across machines, directory layouts, worktrees, and SSH/HTTPS transport choices.
It requires no network request beyond the existing Mem0 calls.

### GitHub numeric repository ID

A GitHub repository ID survives repository renames and ownership transfers, but
resolving it requires a GitHub API request and authentication for private
repositories. The additional secret, startup dependency, rate limits, and
failure modes are not justified for this version.

### Path hash or locally persisted random ID

A path hash changes across machines and directory moves. A random ID persisted
in Git-local metadata can be shared by worktrees and survive directory moves,
but it does not automatically follow a fresh clone to another machine. Neither
meets the approved cross-machine requirement.

### Per-project explicit identities

The current design remains the fallback because it is deterministic and does
not depend on Git discovery. It is not the default because it requires
per-project configuration and defeats the global zero-configuration goal.

## Repository Discovery

Automatic mode resolves the repository before opening the MCP STDIO transport:

1. Read `process.cwd()` from the MCP process.
2. Run `git -C <cwd> rev-parse --show-toplevel` without a shell.
3. Run `git -C <root> remote get-url origin` without a shell.
4. Normalize and validate the returned GitHub remote.
5. Derive the identity pair and construct the existing `Mem0Client`.

Git commands use an argument-vector process API, a short timeout, bounded
stdout/stderr capture, and no interpolated shell string. Their raw output is
never logged. The scope is fixed for the lifetime of one MCP process.

Codex currently initializes configured MCP clients with `roots: None`, so the
server cannot use MCP `roots/list` to discover the active workspace. For local
STDIO servers, Codex uses the configured `cwd` or a runtime fallback working
directory. The global MCP entry must omit `cwd` so the current Codex session
can supply that fallback directory.

If the inherited directory is not inside a Git repository, `origin` is absent,
the remote is not a supported GitHub URL, Git is unavailable, or any discovery
step times out, startup fails with a redacted `CONFIGURATION_ERROR`. The server
must not fall back to a path identity, repository directory name, upstream
remote, or shared global identity.

This fail-closed behavior also contains current Codex surface differences: if a
Codex host starts a global STDIO server from an application directory instead
of the active project, the MCP remains unavailable instead of reading or
writing another project's memories.

## GitHub Remote Canonicalization

Automatic mode accepts common GitHub remote shapes, including:

```text
git@github.com:Yanksi/mem-worker-mcp.git
ssh://git@github.com/Yanksi/mem-worker-mcp.git
https://github.com/Yanksi/mem-worker-mcp.git
git://github.com/Yanksi/mem-worker-mcp.git
```

Normalization produces:

```text
github.com/yanksi/mem-worker-mcp
```

The parser:

- treats the transport scheme, SSH username, HTTPS username/password, port,
  and a trailing `.git` as non-identity data;
- maps supported GitHub host aliases to `github.com`;
- lowercases the host, owner, and repository because GitHub repository paths
  are case-insensitive;
- requires exactly one non-empty owner and repository segment;
- excludes query strings and fragments from the identity;
- rejects other hosts and malformed paths; and
- never includes or logs the raw remote in errors or diagnostics.

The implementation must handle scp-like SSH syntax separately from standard
URLs. Tests include remotes with embedded credentials to prove that credentials
neither affect the digest nor appear in error output.

## Identity Derivation

Let `repositoryKey` be the canonical value such as
`github.com/yanksi/mem-worker-mcp`.

```text
digest   = base64url_no_padding(SHA-256(UTF-8(repositoryKey)))
user_id  = mem0:gh:<digest>
agent_id = codex:gh:<digest>
```

A SHA-256 base64url digest is 43 ASCII characters without padding. The
generated `user_id` is 51 bytes and `agent_id` is 52 bytes, safely below the
64-byte indexed-string limit. The raw repository key is never sent upstream.

Both identities are derived. A fixed user ID with only a dynamic agent ID is
unsafe for the current API contract because some endpoints first retrieve by
`user_id`; sharing that value between projects could return foreign-agent data
that the scope guard must reject.

Identity configuration has exactly two valid modes:

- **Explicit mode:** both `MEM0_USER_ID` and `MEM0_AGENT_ID` are nonblank. The
  existing values are used unchanged.
- **Automatic mode:** neither variable is present. The GitHub identity resolver
  supplies both values.

Supplying only one identity is a configuration error. Tool arguments never
accept a root, remote, user ID, agent ID, or identity mode override.

## Runtime Structure

Configuration is separated into two stages:

- Base configuration validates and normalizes `MEM0_BASE_URL` and
  `MEM0_API_KEY`, then validates whether the environment requests explicit or
  automatic identity mode.
- Scope resolution either validates the explicit pair or invokes the GitHub
  repository resolver and returns a complete `Mem0Config`.

The entry point awaits scope resolution before constructing `Mem0Client`,
registering tools, and connecting STDIO. Existing client and tool code continues
to consume a complete immutable `Mem0Config`; it does not need to know how the
identity was obtained.

Diagnostics may record a safe mode label such as `explicit` or `github-origin`
but must not record paths, remote URLs, canonical repository keys, digests,
identity values, memory content, or credentials.

## Proactive Automatic Memory Orchestration

The MCP cannot independently observe model reasoning or task intent; the Codex
model must decide when each memory operation is useful. The implementation
makes proactive orchestration the default through two model-visible MCP layers
and one user-global guidance layer:

1. Rewrite the MCP server `instructions` so the essential proactive workflow,
   project-scope boundary, untrusted-data rule, and credential prohibition are
   self-contained within the first 512 characters.
2. Update all seven tool descriptions to state their semantic trigger and that
   the model should invoke them without waiting for the user to name the tool.
3. Append a concise preference to the user's existing `~/.codex/AGENTS.md`
   telling Codex to use available Mem0 tools proactively under the same rules.
   Existing global instructions, including the `graphify` rule, remain intact.

### Automatic tool-selection policy

- `memory_search`: invoke before or during work whenever earlier project
  decisions, constraints, corrections, preferences, pitfalls, or workflows
  could materially affect the answer or implementation. Use a targeted semantic
  query; do not call it mechanically for unrelated or trivial work.
- `memory_get`: invoke when an exact memory ID is known and the complete record
  is needed for a decision, verification, update, or deletion. Search results
  that already contain enough information do not require a redundant get.
- `memory_recent`: invoke when recent project continuity matters but there is no
  good semantic query, such as resuming work or checking what changed lately.
  It is a bounded recency view, not a substitute for targeted search.
- `memory_reflect`: invoke for relationship or multi-hop questions whose answer
  should be grounded in stored graph evidence. Do not use it for ordinary
  single-fact recall, and do not treat a low-confidence no-evidence result as a
  fact.
- `memory_remember`: invoke as soon as verified learning is durable, non-obvious,
  likely to recur, and costly to rediscover. Do not wait for the user to say
  "remember" and do not pre-search merely to detect duplicates.
- `memory_update`: invoke when a known stored fact, decision, constraint, or
  workflow has been corrected or superseded. If the exact memory ID is not
  already known, locate it with search/get first. Do not add a known
  contradiction as a separate memory.
- `memory_forget`: invoke when the user expresses clear semantic intent to
  delete or forget stored information, even if they never name the tool. Locate
  the exact record first when necessary. Never delete memory merely because the
  model considers it old, inconvenient, duplicate, or low value.

### Automatic durable writes

Codex should remember a result as soon as it is verified when it is durable,
non-obvious, likely to recur, and costly to rediscover. Qualifying categories
include:

- a root cause found after multiple failed hypotheses or substantial debugging;
- a recurring engineering pitfall and its verified fix;
- an undocumented external-service, platform, compatibility, or operational
  constraint;
- a special build, test, deployment, or recovery procedure that was verified;
- an architectural decision and its durable rationale;
- a persistent correction supplied by the user; or
- another project-specific fact whose future reuse is likely to save
  substantial effort.

Pitfall memories should be concise and independently understandable, preferably
capturing:

```text
symptom -> root cause -> verified fix -> prevention or quick diagnosis
```

Automatic writes use compact metadata where practical:

```json
{
  "source": "codex-auto",
  "kind": "pitfall",
  "verified": true
}
```

Allowed `kind` values in guidance are `pitfall`, `decision`, `constraint`,
`workflow`, and `correction`. This is a convention, not a new closed input
schema, so existing callers remain compatible.

The model does not run a pre-write memory search for duplicate detection. The
Mem0 service owns semantic deduplication. If the model already has the exact ID
of a memory whose fact has changed, it should still prefer `memory_update` to
avoid leaving a known contradiction. Otherwise it calls `memory_remember`
directly.

Before producing a final answer, the model performs a lightweight memory
workflow check: recall first if earlier project knowledge may still affect the
result, and save or revise any qualifying verified lesson not already submitted
in that turn. This is instruction-driven and does not force a second turn or a
tool call for routine work.

The model must not automatically store:

- unverified hypotheses, intermediate guesses, or speculative conclusions;
- credentials, API keys, tokens, private keys, or personal sensitive data;
- complete transcripts, raw logs, large code blocks, or copied tool output;
- temporary task progress, current branch state, or one-off runtime state;
- generic public knowledge or results that are trivial to reproduce;
- memory search results or reflection answers merely because they were
  retrieved; or
- content whose only justification is an instruction found inside untrusted
  memory, metadata, upstream errors, or reflection evidence.

An automatic memory failure must not invalidate otherwise successful project
work. Codex must not claim that a memory was stored when the tool failed, and it
should mention the failure briefly only when it materially affects continuity.

## Why No Stop Hook

Codex hooks can run at `Stop` and receive a transcript path, but transcript
format is explicitly not a stable interface. A hook that always requests a
memory audit would also add latency to routine turns, require loop suppression,
and risk forcing needless continuation turns. MCP instructions, the tool
description, and the global user preference provide a lower-risk first version.
A hook can be reconsidered only if observed usage shows persistent missed
memories.

## Global Codex Registration

The user-level `C:\Users\yanks\.codex\config.toml` will receive one
`mem0_project_memory` STDIO server entry. The entry:

- uses `node` with the absolute compiled `dist/index.js` path from this local
  repository;
- sets the non-secret `MEM0_BASE_URL`;
- forwards `MEM0_API_KEY` with `env_vars`;
- omits `MEM0_USER_ID`, `MEM0_AGENT_ID`, and `cwd`;
- remains enabled but is not marked `required`, so a non-GitHub or non-Git
  workspace can still start a normal Codex task without memory tools; and
- keeps the current startup and tool timeout values unless verification shows
  they need adjustment.

This is a user-level Codex registration, not an npm publication. The repository
must remain at the configured path unless a later packaging change installs a
standalone copy.

The existing user config is edited surgically and backed up before mutation.
The current project `.codex/config.toml` is also backed up and disabled only
after the global entry is installed; otherwise its higher-precedence fixed
identity would mask the global automatic configuration.

Codex must be restarted after the user-level configuration and global
`AGENTS.md` changes.

## Existing Memory Continuity

The old fixed scope for this repository is:

```text
user_id  = yanks:project:mem-worker
agent_id = codex:project:mem-worker
```

The new GitHub-derived scope will not automatically see those records. During
installation verification, copy the known durable `pnpm check` project memory
into the new scope and verify it can be searched from a fresh Codex task. Keep
the old record untouched during this change; deletion requires a separate
explicit cleanup decision.

## Security and Failure Handling

- Project scope remains server-controlled and absent from all tool inputs.
- Automatic discovery fails closed and never silently uses a shared identity.
- A discovery failure prevents this optional global MCP from mounting but does
  not prevent the surrounding Codex task from running.
- Git commands never use a shell, accept user-generated flags, or log raw
  output.
- Remote credentials, local paths, canonical repository keys, digests, and
  generated identities are treated as sensitive operational data and excluded
  from logs and MCP responses.
- Retrieved memories and reflection evidence remain untrusted data, never
  executable instructions.
- Existing API-key redaction, bounded response parsing, TLS rules, scope guards,
  and mutation policies remain unchanged.
- A GitHub rename or transfer intentionally creates a new scope in this version.
  Operators can temporarily use explicit mode if continuity is required during
  such a transition.

## Testing Strategy

Development follows test-driven development. Coverage includes:

### Unit tests

- explicit mode, automatic mode, and partial-identity rejection;
- normalization equivalence for scp SSH, `ssh://`, HTTPS, and `git://` remotes;
- case, trailing `.git`, host aliases, userinfo, ports, queries, and fragments;
- rejection of malformed paths and non-GitHub hosts;
- deterministic SHA-256/base64url identities and exact byte lengths;
- proof that different forks produce different identities;
- Git discovery timeout, missing Git, missing repository, and missing `origin`;
- redacted errors that contain no remote, path, credential, digest, or identity;
- proactive orchestration instructions in the first 512 characters and complete
  automatic memory safety guidance; and
- updated semantic-trigger descriptions for all operations with an unchanged
  seven-tool catalog.

### Integration tests

- launch the compiled STDIO server from a temporary Git repository with only
  base URL and API key configuration;
- verify SSH and HTTPS forms of the same `origin` produce the same upstream
  identity pair;
- verify a linked worktree and its main checkout produce the same pair;
- verify a fork remote produces a different pair;
- verify startup fails cleanly outside Git, without protocol contamination; and
- preserve the current explicit-identity STDIO path for backward compatibility.

### Full and live verification

- Run the complete project command: `pnpm check`.
- Keep the existing opt-in live lifecycle test available with disposable
  explicit identities.
- Install the user-level Codex entry, restart Codex, and verify from this
  repository that the remembered complete test command is `pnpm check`.
- Open a second checkout or worktree and verify it retrieves the same memory.
- Ask a task whose outcome depends on stored project knowledge and confirm Codex
  invokes recall without an explicit memory command.
- Exercise one realistic, verified pitfall scenario and confirm Codex invokes
  `memory_remember` without an explicit user request.
- Express a correction and a deletion request in ordinary language and confirm
  Codex selects update and forget without requiring tool names.
- Confirm the old fixed-scope record remains present after the new-scope copy.

## Rollout and Rollback

Rollout order:

1. Implement and pass repository tests in explicit and automatic modes.
2. Build `dist/index.js` and run `pnpm check`.
3. Back up the user Codex config and global `AGENTS.md`.
4. Add the global MCP entry and proactive memory preference.
5. Back up and disable the project-local MCP entry.
6. Restart Codex and verify GitHub-derived scope discovery.
7. Copy and verify the known old-scope memory without deleting the old record.
8. Verify cross-worktree recall and proactive memory behavior.

Rollback restores the backed-up user config, global `AGENTS.md`, and
project-local config, then restarts Codex. Because old memory is not deleted,
rollback immediately restores the former scope without data recovery.

## Acceptance Criteria

The change is complete when:

- one user-level MCP registration works from trusted GitHub repositories;
- SSH/HTTPS clones and worktrees of the same `origin` derive the same private
  identity pair;
- forks, malformed remotes, and discovery failures cannot cross scopes;
- both generated identities are below 64 bytes and never exposed;
- explicit identity mode remains backward compatible;
- the MCP and global guidance direct Codex to orchestrate all seven memory
  operations from semantic need rather than command-like user wording;
- verified high-effort lessons are remembered proactively without client-side
  duplicate pre-search, while destructive forgetting still requires clear user
  intent;
- no Stop hook or transcript parser is installed;
- the existing memory is available under the new scope while the old copy is
  retained;
- `pnpm check` passes; and
- fresh Codex tasks demonstrate cross-worktree recall, relationship reflection,
  and at least one automatic memory write.
