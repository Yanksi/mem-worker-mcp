import { describe, expect, it } from "vitest";

import { parseConfig } from "../../src/config.js";

const validEnv = {
  MEM0_BASE_URL: "https://mem0.example.com",
  MEM0_API_KEY: "test-secret",
  MEM0_USER_ID: "yanks:project:mem-worker",
  MEM0_AGENT_ID: "codex:project:mem-worker",
};

describe("parseConfig", () => {
  it.each([
    "MEM0_BASE_URL",
    "MEM0_API_KEY",
    "MEM0_USER_ID",
    "MEM0_AGENT_ID",
  ] as const)("rejects a missing or blank %s", (name) => {
    expect(() => parseConfig({ ...validEnv, [name]: undefined })).toThrow(name);
    expect(() => parseConfig({ ...validEnv, [name]: "  " })).toThrow(name);
  });

  it("normalizes and trims valid settings", () => {
    const config = parseConfig({
      ...validEnv,
      MEM0_BASE_URL: "  https://mem0.example.com/v1/  ",
      MEM0_API_KEY: "  test-secret  ",
      MEM0_USER_ID: "  yanks:project:mem-worker  ",
      MEM0_AGENT_ID: "  codex:project:mem-worker  ",
    });

    expect(config).toEqual({
      baseUrl: new URL("https://mem0.example.com/v1/"),
      apiKey: "test-secret",
      userId: "yanks:project:mem-worker",
      agentId: "codex:project:mem-worker",
    });
  });

  it("rejects control characters in every setting", () => {
    for (const name of Object.keys(validEnv)) {
      expect(() =>
        parseConfig({
          ...validEnv,
          [name]: `${validEnv[name as keyof typeof validEnv]}\nleak`,
        }),
      ).toThrow(name);
    }
  });
});
