export const memoryErrorCodes = [
  "CONFIGURATION_ERROR",
  "INVALID_ARGUMENT",
  "UNAUTHORIZED",
  "NOT_FOUND",
  "CONFLICT",
  "PENDING",
  "AMBIGUOUS_WRITE",
  "UPSTREAM_UNAVAILABLE",
  "UPSTREAM_PROTOCOL_ERROR",
  "TIMEOUT",
  "SCOPE_VIOLATION",
  "INTERNAL_ERROR",
] as const;

export type MemoryErrorCode = (typeof memoryErrorCodes)[number];

export type MemoryErrorDetails = {
  httpStatus?: number;
  retryAfterSeconds?: number;
  requestId?: string;
  mutationId?: string;
};

export class MemoryError extends Error {
  override readonly name = "MemoryError";

  constructor(
    readonly code: MemoryErrorCode,
    message: string,
    readonly retryable: boolean,
    readonly details: MemoryErrorDetails = {},
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

export function isMemoryError(error: unknown): error is MemoryError {
  return error instanceof MemoryError;
}
