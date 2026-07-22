import { describe, expect, it, vi } from "vitest";

import { parseConfig, resolveConfig } from "../../src/config.js";

const validEnv = {
  MEM0_BASE_URL: "https://mem0.example.com",
  MEM0_API_KEY: "test-secret",
  MEM0_USER_ID: "yanks:project:mem-worker",
  MEM0_AGENT_ID: "codex:project:mem-worker",
};

describe("project configuration", () => {
  it.each(["MEM0_BASE_URL", "MEM0_API_KEY"] as const)(
    "rejects a missing or blank %s in every mode",
    (name) => {
      expect(() => parseConfig({ ...validEnv, [name]: undefined })).toThrow(
        name,
      );
      expect(() => parseConfig({ ...validEnv, [name]: "  " })).toThrow(name);
    },
  );

  it("preserves trimmed explicit identity configuration", () => {
    expect(
      parseConfig({
        ...validEnv,
        MEM0_BASE_URL: "  https://mem0.example.com/v1/  ",
        MEM0_API_KEY: "  test-secret  ",
        MEM0_USER_ID: "  yanks:project:mem-worker  ",
        MEM0_AGENT_ID: "  codex:project:mem-worker  ",
      }),
    ).toEqual({
      baseUrl: new URL("https://mem0.example.com/v1/"),
      apiKey: "test-secret",
      userId: "yanks:project:mem-worker",
      agentId: "codex:project:mem-worker",
    });
  });

  it.each([
    [
      undefined,
      "codex:project:mem-worker",
      /MEM0_USER_ID.*MEM0_AGENT_ID/,
    ],
    [
      "yanks:project:mem-worker",
      undefined,
      /MEM0_USER_ID.*MEM0_AGENT_ID/,
    ],
    ["", "codex:project:mem-worker", /MEM0_USER_ID/],
    ["yanks:project:mem-worker", "", /MEM0_AGENT_ID/],
  ])("rejects a partial explicit identity", async (userId, agentId, error) => {
    const resolveIdentity = vi.fn();
    await expect(
      resolveConfig(
        {
          MEM0_BASE_URL: validEnv.MEM0_BASE_URL,
          MEM0_API_KEY: validEnv.MEM0_API_KEY,
          MEM0_USER_ID: userId,
          MEM0_AGENT_ID: agentId,
        },
        { resolveIdentity },
      ),
    ).rejects.toThrow(error);
    expect(resolveIdentity).not.toHaveBeenCalled();
  });

  it("derives both identities when both explicit values are absent", async () => {
    const resolveIdentity = vi.fn().mockResolvedValue({
      userId: "mem0:gh:derived",
      agentId: "codex:gh:derived",
    });

    await expect(
      resolveConfig(
        {
          MEM0_BASE_URL: validEnv.MEM0_BASE_URL,
          MEM0_API_KEY: validEnv.MEM0_API_KEY,
        },
        { resolveIdentity },
      ),
    ).resolves.toEqual({
      baseUrl: new URL("https://mem0.example.com/v1/"),
      apiKey: "test-secret",
      userId: "mem0:gh:derived",
      agentId: "codex:gh:derived",
    });
    expect(resolveIdentity).toHaveBeenCalledOnce();
  });

  it("rejects control characters in every explicit setting", () => {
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
