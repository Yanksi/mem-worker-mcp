import { describe, expect, it } from "vitest";

import { redactError, redactText } from "../../src/security/redaction.js";

describe("secret redaction", () => {
  const secret = "mem0-secret-token";

  it("redacts every exact secret occurrence from text", () => {
    expect(redactText(`Bearer ${secret}; repeated=${secret}`, secret)).toBe(
      "Bearer [REDACTED]; repeated=[REDACTED]",
    );
  });

  it("redacts nested Error causes", () => {
    const error = new Error(`outer ${secret}`, {
      cause: new Error(`inner ${secret}`),
    });
    const redacted = redactError(error, secret);

    expect(redacted).toContain("outer [REDACTED]");
    expect(redacted).toContain("inner [REDACTED]");
    expect(redacted).not.toContain(secret);
  });

  it("redacts aggregate and object-shaped errors without throwing", () => {
    const aggregate = new AggregateError(
      [
        new Error(secret),
        { message: `object ${secret}`, nested: { token: secret } },
      ],
      `aggregate ${secret}`,
    );
    expect(redactError(aggregate, secret)).not.toContain(secret);
  });

  it("handles an empty secret defensively", () => {
    expect(redactText("unchanged", "")).toBe("unchanged");
  });
});
