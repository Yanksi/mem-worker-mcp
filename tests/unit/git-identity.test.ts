import { describe, expect, it, vi } from "vitest";

import { resolveGithubProjectIdentity } from "../../src/identity/git.js";

describe("Git repository identity discovery", () => {
  it("resolves origin from the repository root with argument vectors", async () => {
    const runGit = vi
      .fn()
      .mockResolvedValueOnce("C:/private/worktree\n")
      .mockResolvedValueOnce(
        "https://token@github.com/Yanksi/mem-worker-mcp.git\n",
      );

    const identity = await resolveGithubProjectIdentity({
      cwd: "C:/private/worktree/src",
      runGit,
    });

    expect(runGit).toHaveBeenNthCalledWith(1, [
      "-C",
      "C:/private/worktree/src",
      "rev-parse",
      "--show-toplevel",
    ]);
    expect(runGit).toHaveBeenNthCalledWith(2, [
      "-C",
      "C:/private/worktree",
      "remote",
      "get-url",
      "origin",
    ]);
    expect(identity.userId).toHaveLength(51);
    expect(identity.agentId).toHaveLength(52);
  });

  it("returns the same scope for main checkout and linked-worktree outputs", async () => {
    const main = await resolveGithubProjectIdentity({
      cwd: "C:/repo",
      runGit: vi
        .fn()
        .mockResolvedValueOnce("C:/repo\n")
        .mockResolvedValueOnce("git@github.com:Yanksi/project.git\n"),
    });
    const worktree = await resolveGithubProjectIdentity({
      cwd: "D:/worktrees/project",
      runGit: vi
        .fn()
        .mockResolvedValueOnce("D:/worktrees/project\n")
        .mockResolvedValueOnce("https://github.com/Yanksi/project.git\n"),
    });

    expect(worktree).toEqual(main);
  });

  it.each([
    ["repository", "C:/secret/project"],
    ["origin", "https://secret@github.com/owner/repo.git"],
  ])("redacts %s discovery failures", async (phase, secret) => {
    const runGit =
      phase === "repository"
        ? vi.fn().mockRejectedValue(new Error(secret))
        : vi
            .fn()
            .mockResolvedValueOnce("C:/repo\n")
            .mockRejectedValueOnce(new Error(secret));

    let message = "";
    try {
      await resolveGithubProjectIdentity({ cwd: "C:/secret/project", runGit });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).not.toBe("");
    expect(message).not.toContain(secret);
  });
});
