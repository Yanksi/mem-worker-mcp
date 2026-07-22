import { describe, expect, it } from "vitest";

import {
  canonicalizeGithubRemote,
  deriveGithubIdentity,
} from "../../src/identity/github.js";

describe("GitHub project identity", () => {
  it.each([
    "git@github.com:Yanksi/mem-worker-mcp.git",
    "ssh://git@github.com/Yanksi/mem-worker-mcp.git",
    "https://github.com/Yanksi/mem-worker-mcp.git",
    "git://github.com/Yanksi/mem-worker-mcp.git",
    "ssh://git@ssh.github.com:443/Yanksi/mem-worker-mcp.git",
    "https://user:secret@www.github.com/Yanksi/mem-worker-mcp.git?token=ignored#fragment",
  ])("canonicalizes %s", (remote) => {
    expect(canonicalizeGithubRemote(remote)).toBe(
      "github.com/yanksi/mem-worker-mcp",
    );
  });

  it.each([
    "https://gitlab.com/Yanksi/mem-worker-mcp.git",
    "https://github.com/owner",
    "https://github.com/owner/repo/extra",
    "git@github.com:owner/",
    "not a remote",
  ])("rejects unsupported remote %s without echoing it", (remote) => {
    let message = "";
    try {
      canonicalizeGithubRemote(remote);
    } catch (error) {
      expect(error).toBeInstanceOf(Error);
      message = (error as Error).message;
    }
    expect(message).not.toBe("");
    expect(message).not.toContain(remote);
  });

  it("derives deterministic private identities below the metadata limit", () => {
    const first = deriveGithubIdentity(
      "github.com/yanksi/mem-worker-mcp",
    );
    const second = deriveGithubIdentity(
      "github.com/yanksi/mem-worker-mcp",
    );

    expect(first).toEqual(second);
    expect(first.userId).toMatch(/^mem0:gh:[A-Za-z0-9_-]{43}$/);
    expect(first.agentId).toMatch(/^codex:gh:[A-Za-z0-9_-]{43}$/);
    expect(Buffer.byteLength(first.userId, "utf8")).toBe(51);
    expect(Buffer.byteLength(first.agentId, "utf8")).toBe(52);
    expect(JSON.stringify(first)).not.toContain("yanksi");
    expect(JSON.stringify(first)).not.toContain("mem-worker-mcp");
  });

  it("isolates forks with different origin owners", () => {
    expect(
      deriveGithubIdentity("github.com/yanksi/mem-worker-mcp"),
    ).not.toEqual(
      deriveGithubIdentity("github.com/contributor/mem-worker-mcp"),
    );
  });
});
