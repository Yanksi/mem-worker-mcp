import { execFile } from "node:child_process";
import { promisify } from "node:util";

import {
  canonicalizeGithubRemote,
  deriveGithubIdentity,
  type ProjectIdentity,
} from "./github.js";

const execFileAsync = promisify(execFile);
const GIT_TIMEOUT_MS = 5_000;
const GIT_MAX_BUFFER_BYTES = 64 * 1024;

export type GitRunner = (args: readonly string[]) => Promise<string>;

async function runGit(args: readonly string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", [...args], {
    encoding: "utf8",
    timeout: GIT_TIMEOUT_MS,
    maxBuffer: GIT_MAX_BUFFER_BYTES,
    windowsHide: true,
  });
  return stdout;
}

export type ResolveGithubProjectIdentityOptions = {
  cwd?: string;
  runGit?: GitRunner;
};

export async function resolveGithubProjectIdentity(
  options: ResolveGithubProjectIdentityOptions = {},
): Promise<ProjectIdentity> {
  const cwd = options.cwd ?? process.cwd();
  const git = options.runGit ?? runGit;

  let root: string;
  try {
    root = (await git(["-C", cwd, "rev-parse", "--show-toplevel"])).trim();
  } catch {
    throw new Error("Automatic identity could not resolve a Git repository");
  }
  if (root.length === 0) {
    throw new Error("Automatic identity resolved an empty Git repository root");
  }

  let remote: string;
  try {
    remote = (
      await git(["-C", root, "remote", "get-url", "origin"])
    ).trim();
  } catch {
    throw new Error("Automatic identity could not resolve the origin remote");
  }

  try {
    return deriveGithubIdentity(canonicalizeGithubRemote(remote));
  } catch {
    throw new Error("Automatic identity requires a valid GitHub origin");
  }
}
