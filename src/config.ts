import { resolveGithubProjectIdentity } from "./identity/git.js";
import type { ProjectIdentity } from "./identity/github.js";
import { normalizeBaseUrl } from "./mem0/endpoints.js";

export type Mem0Config = {
  baseUrl: URL;
  apiKey: string;
  userId: string;
  agentId: string;
};

type Environment = Record<string, string | undefined>;

type StartupConfig = Pick<Mem0Config, "baseUrl" | "apiKey"> & {
  identity:
    | ({ mode: "explicit" } & ProjectIdentity)
    | { mode: "github-origin" };
};

export type ResolveConfigOptions = {
  resolveIdentity?: () => Promise<ProjectIdentity>;
};

function containsControlCharacter(value: string): boolean {
  return [...value].some((character) => {
    const codePoint = character.codePointAt(0);
    return codePoint !== undefined && (codePoint <= 31 || codePoint === 127);
  });
}

function requiredValue(env: Environment, name: string): string {
  const rawValue = env[name];
  if (rawValue === undefined || rawValue.trim().length === 0) {
    throw new Error(`${name} is required and must not be blank`);
  }
  if (containsControlCharacter(rawValue)) {
    throw new Error(`${name} must not contain control characters`);
  }
  return rawValue.trim();
}

function parseStartupConfig(env: Environment): StartupConfig {
  const base = {
    baseUrl: normalizeBaseUrl(requiredValue(env, "MEM0_BASE_URL")),
    apiKey: requiredValue(env, "MEM0_API_KEY"),
  };
  const hasUserId = env.MEM0_USER_ID !== undefined;
  const hasAgentId = env.MEM0_AGENT_ID !== undefined;
  if (!hasUserId && !hasAgentId) {
    return { ...base, identity: { mode: "github-origin" } };
  }
  if (!hasUserId || !hasAgentId) {
    throw new Error(
      "MEM0_USER_ID and MEM0_AGENT_ID must be provided together or both omitted",
    );
  }
  return {
    ...base,
    identity: {
      mode: "explicit",
      userId: requiredValue(env, "MEM0_USER_ID"),
      agentId: requiredValue(env, "MEM0_AGENT_ID"),
    },
  };
}

function completeConfig(
  startup: StartupConfig,
  identity: ProjectIdentity,
): Mem0Config {
  return {
    baseUrl: startup.baseUrl,
    apiKey: startup.apiKey,
    userId: identity.userId,
    agentId: identity.agentId,
  };
}

export function parseConfig(env: Environment): Mem0Config {
  const startup = parseStartupConfig(env);
  if (startup.identity.mode !== "explicit") {
    throw new Error(
      "MEM0_USER_ID and MEM0_AGENT_ID are required for synchronous configuration",
    );
  }
  return completeConfig(startup, startup.identity);
}

export async function resolveConfig(
  env: Environment,
  options: ResolveConfigOptions = {},
): Promise<Mem0Config> {
  const startup = parseStartupConfig(env);
  const identity =
    startup.identity.mode === "explicit"
      ? startup.identity
      : await (options.resolveIdentity ?? resolveGithubProjectIdentity)();
  return completeConfig(startup, identity);
}
