import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

describe("package", () => {
  it("declares the production STDIO entry point", async () => {
    const packageJson = JSON.parse(await readFile("package.json", "utf8"));

    expect(packageJson.type).toBe("module");
    expect(packageJson.bin["mem0-project-memory"]).toBe("dist/index.js");
    expect(packageJson.engines.node).toBe(">=22");
  });
});
