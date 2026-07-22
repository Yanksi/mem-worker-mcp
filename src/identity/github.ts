import { createHash } from "node:crypto";

export type ProjectIdentity = {
  userId: string;
  agentId: string;
};

const SUPPORTED_SCHEMES = new Set(["git:", "https:", "ssh:"]);
const GITHUB_HOSTS = new Set([
  "github.com",
  "www.github.com",
  "ssh.github.com",
]);
const SEGMENT_PATTERN = /^[A-Za-z0-9_.-]+$/;

function normalizeHost(host: string): string {
  const normalized = host.toLowerCase();
  if (!GITHUB_HOSTS.has(normalized)) {
    throw new Error("Automatic identity requires a supported GitHub origin");
  }
  return "github.com";
}

function repositoryPath(remote: string): { host: string; path: string } {
  if (/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(remote)) {
    let url: URL;
    try {
      url = new URL(remote);
    } catch {
      throw new Error("GitHub origin is malformed");
    }
    if (!SUPPORTED_SCHEMES.has(url.protocol)) {
      throw new Error("GitHub origin transport is unsupported");
    }
    let path: string;
    try {
      path = decodeURIComponent(url.pathname);
    } catch {
      throw new Error("GitHub origin path is malformed");
    }
    return { host: url.hostname, path };
  }

  const scp = /^(?:[^@\s/]+@)?([^:\s/]+):(.+)$/.exec(remote);
  if (scp !== null) {
    const host = scp[1];
    const path = scp[2];
    if (host === undefined || path === undefined) {
      throw new Error("GitHub origin is malformed");
    }
    return { host, path: path.split(/[?#]/, 1)[0] ?? "" };
  }
  throw new Error("GitHub origin is malformed");
}

export function canonicalizeGithubRemote(rawRemote: string): string {
  if (
    rawRemote.trim().length === 0 ||
    [...rawRemote].some((character) => {
      const codePoint = character.codePointAt(0);
      return codePoint !== undefined && (codePoint <= 31 || codePoint === 127);
    })
  ) {
    throw new Error("GitHub origin is invalid");
  }

  const { host, path } = repositoryPath(rawRemote.trim());
  const segments = path
    .replace(/^\/+|\/+$/g, "")
    .split("/")
    .filter((segment) => segment.length > 0);
  if (segments.length !== 2) {
    throw new Error("GitHub origin must identify one owner and repository");
  }

  const owner = segments[0];
  const rawRepository = segments[1];
  if (owner === undefined || rawRepository === undefined) {
    throw new Error("GitHub origin path is incomplete");
  }
  const repository = rawRepository.replace(/\.git$/i, "");
  if (
    owner.length === 0 ||
    repository.length === 0 ||
    !SEGMENT_PATTERN.test(owner) ||
    !SEGMENT_PATTERN.test(repository)
  ) {
    throw new Error("GitHub origin owner or repository is invalid");
  }

  return `${normalizeHost(host)}/${owner.toLowerCase()}/${repository.toLowerCase()}`;
}

export function deriveGithubIdentity(
  canonicalRepository: string,
): ProjectIdentity {
  const digest = createHash("sha256")
    .update(canonicalRepository, "utf8")
    .digest("base64url");
  return {
    userId: `mem0:gh:${digest}`,
    agentId: `codex:gh:${digest}`,
  };
}
