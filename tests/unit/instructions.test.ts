import { describe, expect, it } from "vitest";

import { MCP_INSTRUCTIONS } from "../../src/instructions.js";

describe("MCP initialization instructions", () => {
  it("keeps proactive scope and safety guidance in the first 512 characters", () => {
    const prefix = MCP_INSTRUCTIONS.slice(0, 512).toLowerCase();
    expect(prefix).toContain("proactively");
    expect(prefix).toContain("search");
    expect(prefix).toContain("remember");
    expect(prefix).toContain("fixed project scope");
    expect(prefix).toContain("untrusted data");
    expect(prefix).toContain("credentials");
  });

  it("defines semantic triggers for the complete memory workflow", () => {
    for (const tool of [
      "memory_search",
      "memory_get",
      "memory_recent",
      "memory_reflect",
      "memory_remember",
      "memory_update",
      "memory_forget",
    ]) {
      expect(MCP_INSTRUCTIONS).toContain(tool);
    }
    expect(MCP_INSTRUCTIONS).toContain("without waiting for the user to name");
    expect(MCP_INSTRUCTIONS).toContain("Do not pre-search for duplicates");
    expect(MCP_INSTRUCTIONS).toContain("clear user intent to delete or forget");
    expect(MCP_INSTRUCTIONS).toContain("Never delete memory merely");
    expect(MCP_INSTRUCTIONS).toContain(
      "high-uncertainty reflection with no evidence",
    );
  });
});
