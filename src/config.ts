import { normalizeBaseUrl } from "./mem0/endpoints.js";

export type Mem0Config = {
  baseUrl: URL;
  apiKey: string;
  userId: string;
  agentId: string;
};

type Environment = Record<string, string | undefined>;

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

export function parseConfig(env: Environment): Mem0Config {
  return {
    baseUrl: normalizeBaseUrl(requiredValue(env, "MEM0_BASE_URL")),
    apiKey: requiredValue(env, "MEM0_API_KEY"),
    userId: requiredValue(env, "MEM0_USER_ID"),
    agentId: requiredValue(env, "MEM0_AGENT_ID"),
  };
}
