import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

import { isMemoryError, MemoryError } from "../errors.js";

export type MemoryToolError = {
  error: {
    code: MemoryError["code"];
    message: string;
    retryable: boolean;
    http_status?: number;
    retry_after_seconds?: number;
    request_id?: string;
    mutation_id?: string;
  };
};

export function toToolError(error: unknown): CallToolResult {
  const safeError = isMemoryError(error)
    ? error
    : new MemoryError(
        "INTERNAL_ERROR",
        "The memory tool failed unexpectedly",
        false,
      );
  const structuredContent: MemoryToolError = {
    error: {
      code: safeError.code,
      message: safeError.message,
      retryable: safeError.retryable,
      ...(safeError.details.httpStatus === undefined
        ? {}
        : { http_status: safeError.details.httpStatus }),
      ...(safeError.details.retryAfterSeconds === undefined
        ? {}
        : { retry_after_seconds: safeError.details.retryAfterSeconds }),
      ...(safeError.details.requestId === undefined
        ? {}
        : { request_id: safeError.details.requestId }),
      ...(safeError.details.mutationId === undefined
        ? {}
        : { mutation_id: safeError.details.mutationId }),
    },
  };

  return {
    content: [
      {
        type: "text",
        text: `${safeError.code}: ${safeError.message}`,
      },
    ],
    structuredContent,
    isError: true,
  };
}
