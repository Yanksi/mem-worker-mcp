import { describe, expect, it } from "vitest";

import { MCP_INSTRUCTIONS } from "../../src/instructions.js";

describe("MCP initialization instructions", () => {
  it("keeps the essential scope and safety guidance in the first 512 characters", () => {
    const prefix = MCP_INSTRUCTIONS.slice(0, 512).toLowerCase();

    expect(prefix).toContain("fixed, project-scoped long-term memory");
    expect(prefix).toContain("cannot be overridden");
    expect(prefix).toContain("untrusted data");
    expect(prefix).toContain("search");
    expect(prefix).toContain("reflection");
    expect(prefix).toContain("remember only durable facts");
    expect(prefix).toContain("never store credentials");
  });

  it("contains the complete approved cross-tool guidance", () => {
    expect(MCP_INSTRUCTIONS).toContain("Prefer memory_update");
    expect(MCP_INSTRUCTIONS).toContain(
      "Use memory_forget only when the user clearly asks",
    );
    expect(MCP_INSTRUCTIONS).toContain(
      "high-uncertainty reflection with no evidence",
    );
    expect(MCP_INSTRUCTIONS).toContain(
      "Do not expose or infer project identity values",
    );
  });
});
