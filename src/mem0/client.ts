import type { z } from "zod";

import type { Mem0Config } from "../config.js";
import { MemoryError, type MemoryErrorDetails } from "../errors.js";
import { type Logger, silentLogger } from "../logging.js";
import { ScopeGuard } from "../security/scope-guard.js";
import { buildEndpoint, buildMemoryUrl } from "./endpoints.js";
import { createRememberRequestId } from "./idempotency.js";
import {
  upstreamDeleteSchema,
  upstreamErrorSchema,
  upstreamMemoryListSchema,
  upstreamMemorySchema,
  upstreamReflectSchema,
  upstreamRememberPendingSchema,
} from "./schemas.js";
import type {
  RememberResult,
  UpdatePatch,
  UpstreamMemory,
  UpstreamReflectResponse,
} from "./types.js";

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_RETRY_AFTER_MS = 10_000;
const WRITE_TIMEOUT_MS = 90_000;

type ReadOperation = "search" | "get" | "recent" | "reflect";
type Operation = ReadOperation | "remember" | "update" | "forget";

const READ_TIMEOUTS: Record<ReadOperation, number> = {
  search: 30_000,
  get: 30_000,
  recent: 30_000,
  reflect: 35_000,
};

export type ClientDependencies = {
  fetch?: typeof globalThis.fetch;
  sleep?: (milliseconds: number) => Promise<void>;
  logger?: Logger;
  now?: () => number;
};

type ErrorBody = {
  error: string;
  mutation_id?: string;
};

function defaultSleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function retryAfterMilliseconds(response: Response): number {
  const value = response.headers.get("retry-after");
  if (value === null) {
    return 0;
  }

  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
  }

  const date = Date.parse(value);
  if (Number.isNaN(date)) {
    return 0;
  }
  return Math.min(Math.max(date - Date.now(), 0), MAX_RETRY_AFTER_MS);
}

function errorDetails(response: Response, body: ErrorBody): MemoryErrorDetails {
  const details: MemoryErrorDetails = { httpStatus: response.status };
  const retryAfter = retryAfterMilliseconds(response);
  if (retryAfter > 0) {
    details.retryAfterSeconds = retryAfter / 1000;
  }
  if (body.mutation_id !== undefined) {
    details.mutationId = body.mutation_id;
  }
  return details;
}

function mapHttpError(response: Response, body: ErrorBody): MemoryError {
  const message = `Upstream request failed with HTTP ${response.status}`;
  const details = errorDetails(response, body);

  switch (response.status) {
    case 400:
      return new MemoryError("INVALID_ARGUMENT", message, false, details);
    case 401:
      return new MemoryError("UNAUTHORIZED", message, false, details);
    case 404:
      return new MemoryError("NOT_FOUND", message, false, details);
    case 409:
      return new MemoryError("CONFLICT", message, false, details);
    case 429:
    case 502:
      return new MemoryError("UPSTREAM_UNAVAILABLE", message, true, details);
    case 504:
      return new MemoryError("TIMEOUT", message, true, details);
    default:
      return new MemoryError("UPSTREAM_UNAVAILABLE", message, false, details);
  }
}

async function readResponseText(response: Response): Promise<string> {
  const contentType = response.headers.get("content-type");
  const mediaType = contentType?.split(";", 1)[0]?.trim().toLowerCase();
  if (mediaType !== "application/json") {
    throw new MemoryError(
      "UPSTREAM_PROTOCOL_ERROR",
      "Upstream response content type was not application/json",
      false,
      { httpStatus: response.status },
    );
  }

  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_RESPONSE_BYTES) {
    throw new MemoryError(
      "UPSTREAM_PROTOCOL_ERROR",
      "Upstream response exceeded the 2 MiB limit",
      false,
      { httpStatus: response.status },
    );
  }

  if (response.body === null) {
    return "";
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    length += value.byteLength;
    if (length > MAX_RESPONSE_BYTES) {
      await reader.cancel();
      throw new MemoryError(
        "UPSTREAM_PROTOCOL_ERROR",
        "Upstream response exceeded the 2 MiB limit",
        false,
        { httpStatus: response.status },
      );
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch (error) {
    throw new MemoryError(
      "UPSTREAM_PROTOCOL_ERROR",
      "Upstream response was not valid UTF-8",
      false,
      { httpStatus: response.status },
      { cause: error },
    );
  }
}

async function parseJson(response: Response): Promise<unknown> {
  const text = await readResponseText(response);
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new MemoryError(
      "UPSTREAM_PROTOCOL_ERROR",
      "Upstream response was not valid JSON",
      false,
      { httpStatus: response.status },
      { cause: error },
    );
  }
}

function parseSchema<T>(schema: z.ZodType, value: unknown, status: number): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new MemoryError(
      "UPSTREAM_PROTOCOL_ERROR",
      "Upstream response failed runtime schema validation",
      false,
      { httpStatus: status },
      { cause: parsed.error },
    );
  }
  return parsed.data as T;
}

function requestHeaders(apiKey: string, hasBody: boolean): Headers {
  const headers = new Headers({
    accept: "application/json",
    authorization: `Bearer ${apiKey}`,
  });
  if (hasBody) {
    headers.set("content-type", "application/json");
  }
  return headers;
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException
    ? error.name === "AbortError"
    : error instanceof Error && error.name === "AbortError";
}

export class Mem0Client {
  private readonly fetchImplementation: typeof globalThis.fetch;
  private readonly sleep: (milliseconds: number) => Promise<void>;
  private readonly logger: Logger;
  private readonly scopeGuard: ScopeGuard;
  private readonly now: () => number;

  constructor(
    private readonly config: Mem0Config,
    dependencies: ClientDependencies = {},
  ) {
    this.fetchImplementation = dependencies.fetch ?? globalThis.fetch;
    this.sleep = dependencies.sleep ?? defaultSleep;
    this.logger = dependencies.logger ?? silentLogger;
    this.scopeGuard = new ScopeGuard(config.userId, config.agentId);
    this.now = dependencies.now ?? Date.now;
  }

  private remainingWriteBudget(deadline: number, operation: string): number {
    const remaining = deadline - this.now();
    if (remaining <= 0) {
      throw new MemoryError(
        "TIMEOUT",
        `Upstream ${operation} request exceeded its 90-second budget`,
        true,
      );
    }
    return remaining;
  }

  private async sleepWithinWriteBudget(
    milliseconds: number,
    deadline: number,
    operation: string,
  ): Promise<void> {
    await this.sleep(
      Math.min(milliseconds, this.remainingWriteBudget(deadline, operation)),
    );
  }

  private logRetry(
    operation: Operation,
    attempt: number,
    error: MemoryError,
  ): void {
    this.logger.log({
      event: "upstream.retry",
      tool: operation,
      latency_ms: 0,
      attempt,
      ...(error.details.httpStatus === undefined
        ? {}
        : { http_status: error.details.httpStatus }),
      error_code: error.code,
    });
  }

  private async readRequest<T>(
    operation: ReadOperation,
    url: URL,
    init: Omit<RequestInit, "signal">,
    schema: z.ZodType,
  ): Promise<T> {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(
        () => controller.abort(),
        READ_TIMEOUTS[operation],
      );
      try {
        const response = await this.fetchImplementation(url, {
          ...init,
          signal: controller.signal,
        });
        const value = await parseJson(response);
        if (!response.ok) {
          const body = parseSchema<ErrorBody>(
            upstreamErrorSchema,
            value,
            response.status,
          );
          const mapped = mapHttpError(response, body);
          const canRetry =
            attempt === 1 && [429, 502, 504].includes(response.status);
          if (canRetry) {
            this.logRetry(operation, attempt, mapped);
            await this.sleep(retryAfterMilliseconds(response));
            continue;
          }
          throw mapped;
        }
        return parseSchema<T>(schema, value, response.status);
      } catch (error) {
        if (error instanceof MemoryError) {
          throw error;
        }
        const mapped = isAbortError(error)
          ? new MemoryError(
              "TIMEOUT",
              "Upstream request timed out",
              true,
              {},
              {
                cause: error,
              },
            )
          : new MemoryError(
              "UPSTREAM_UNAVAILABLE",
              "Upstream service was unavailable",
              true,
              {},
              { cause: error },
            );
        if (attempt === 1) {
          this.logRetry(operation, attempt, mapped);
          continue;
        }
        throw mapped;
      } finally {
        clearTimeout(timeout);
      }
    }
    throw new MemoryError(
      "INTERNAL_ERROR",
      "Read retry loop exhausted unexpectedly",
      false,
    );
  }

  async search(query: string, limit: number): Promise<UpstreamMemory[]> {
    const url = buildEndpoint(this.config.baseUrl, "memories/search");
    const results = await this.readRequest<{ results: UpstreamMemory[] }>(
      "search",
      url,
      {
        method: "POST",
        headers: requestHeaders(this.config.apiKey, true),
        body: JSON.stringify({
          query,
          user_id: this.config.userId,
          agent_id: this.config.agentId,
          limit,
          filters: {},
        }),
      },
      upstreamMemoryListSchema,
    );
    this.scopeGuard.assertMemories(results.results);
    return results.results;
  }

  async get(id: string): Promise<UpstreamMemory> {
    const url = buildMemoryUrl(this.config.baseUrl, id, this.config.userId);
    const memory = await this.readRequest<UpstreamMemory>(
      "get",
      url,
      { method: "GET", headers: requestHeaders(this.config.apiKey, false) },
      upstreamMemorySchema,
    );
    this.scopeGuard.assertMemory(memory);
    return memory;
  }

  async recent(limit: number): Promise<UpstreamMemory[]> {
    const url = buildEndpoint(this.config.baseUrl, "memories");
    url.searchParams.set("user_id", this.config.userId);
    url.searchParams.set("limit", String(limit));
    const results = await this.readRequest<{ results: UpstreamMemory[] }>(
      "recent",
      url,
      { method: "GET", headers: requestHeaders(this.config.apiKey, false) },
      upstreamMemoryListSchema,
    );
    this.scopeGuard.assertMemories(results.results);
    return [...results.results].sort((left, right) => {
      const timeDifference =
        Date.parse(right.created_at) - Date.parse(left.created_at);
      if (timeDifference !== 0) {
        return timeDifference;
      }
      return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
    });
  }

  async reflect(query: string): Promise<UpstreamReflectResponse> {
    const url = buildEndpoint(this.config.baseUrl, "reflect");
    const reflection = await this.readRequest<UpstreamReflectResponse>(
      "reflect",
      url,
      {
        method: "POST",
        headers: requestHeaders(this.config.apiKey, true),
        body: JSON.stringify({
          query,
          user_id: this.config.userId,
          agent_id: this.config.agentId,
        }),
      },
      upstreamReflectSchema,
    );
    this.scopeGuard.assertReflection(reflection);
    return reflection;
  }

  async remember(
    content: string,
    metadata: Record<string, unknown>,
  ): Promise<RememberResult> {
    const url = buildEndpoint(this.config.baseUrl, "memories");
    const requestId = createRememberRequestId(this.config, content, metadata);
    const body = JSON.stringify({
      request_id: requestId,
      messages: [{ role: "user", content }],
      user_id: this.config.userId,
      agent_id: this.config.agentId,
      metadata,
      infer: true,
      async: false,
    });
    let retryUsed = false;
    let pendingPolls = 0;
    let attempt = 0;
    const deadline = this.now() + WRITE_TIMEOUT_MS;

    while (true) {
      attempt += 1;
      const controller = new AbortController();
      const timeout = setTimeout(
        () => controller.abort(),
        this.remainingWriteBudget(deadline, "remember"),
      );
      try {
        const response = await this.fetchImplementation(url, {
          method: "POST",
          headers: requestHeaders(this.config.apiKey, true),
          body,
          signal: controller.signal,
        });
        const value = await parseJson(response);

        if (response.status === 202) {
          const pending = parseSchema<{
            request_id: string;
            status: "queued";
          }>(upstreamRememberPendingSchema, value, response.status);
          if (pendingPolls < 2) {
            pendingPolls += 1;
            await this.sleepWithinWriteBudget(
              pendingPolls * 1000,
              deadline,
              "remember",
            );
            continue;
          }
          return {
            status: "pending",
            request_id: pending.request_id,
            retryable: true,
          };
        }

        if (!response.ok) {
          const errorBody = parseSchema<ErrorBody>(
            upstreamErrorSchema,
            value,
            response.status,
          );
          const mapped = mapHttpError(response, errorBody);
          if (!retryUsed && [429, 502, 504].includes(response.status)) {
            retryUsed = true;
            this.logRetry("remember", attempt, mapped);
            await this.sleepWithinWriteBudget(
              retryAfterMilliseconds(response),
              deadline,
              "remember",
            );
            continue;
          }
          throw mapped;
        }

        const result = parseSchema<{ results: UpstreamMemory[] }>(
          upstreamMemoryListSchema,
          value,
          response.status,
        );
        this.scopeGuard.assertMemories(result.results);
        return { status: "completed", results: result.results };
      } catch (error) {
        if (error instanceof MemoryError) {
          throw error;
        }
        const mapped = isAbortError(error)
          ? new MemoryError(
              "TIMEOUT",
              "Upstream remember request timed out",
              true,
              {},
              { cause: error },
            )
          : new MemoryError(
              "UPSTREAM_UNAVAILABLE",
              "Upstream service was unavailable during remember",
              true,
              {},
              { cause: error },
            );
        if (!retryUsed) {
          retryUsed = true;
          this.logRetry("remember", attempt, mapped);
          continue;
        }
        throw mapped;
      } finally {
        clearTimeout(timeout);
      }
    }
  }

  async update(id: string, patch: UpdatePatch): Promise<UpstreamMemory> {
    const url = buildMemoryUrl(this.config.baseUrl, id, this.config.userId);
    const request: { memory?: string; metadata?: Record<string, unknown> } = {};
    if (patch.content !== undefined) {
      request.memory = patch.content;
    }
    if (patch.metadata !== undefined) {
      request.metadata = patch.metadata;
    }
    const body = JSON.stringify(request);
    let recoveryUsed = false;
    let recoveryMutationId: string | undefined;
    let attempt = 0;
    const deadline = this.now() + WRITE_TIMEOUT_MS;

    while (true) {
      attempt += 1;
      const controller = new AbortController();
      const timeout = setTimeout(
        () => controller.abort(),
        this.remainingWriteBudget(deadline, "update"),
      );
      try {
        const response = await this.fetchImplementation(url, {
          method: "PATCH",
          headers: requestHeaders(this.config.apiKey, true),
          body,
          signal: controller.signal,
        });
        const value = await parseJson(response);
        if (!response.ok) {
          const errorBody = parseSchema<ErrorBody>(
            upstreamErrorSchema,
            value,
            response.status,
          );
          const mapped = mapHttpError(response, errorBody);
          if (
            response.status === 503 &&
            errorBody.mutation_id !== undefined &&
            !recoveryUsed
          ) {
            recoveryUsed = true;
            recoveryMutationId = errorBody.mutation_id;
            this.logRetry("update", attempt, mapped);
            await this.sleepWithinWriteBudget(
              retryAfterMilliseconds(response),
              deadline,
              "update",
            );
            continue;
          }
          throw mapped;
        }

        const memory = parseSchema<UpstreamMemory>(
          upstreamMemorySchema,
          value,
          response.status,
        );
        this.scopeGuard.assertMemory(memory);
        return memory;
      } catch (error) {
        if (error instanceof MemoryError) {
          throw error;
        }
        const details: MemoryErrorDetails = {};
        if (recoveryMutationId !== undefined) {
          details.mutationId = recoveryMutationId;
        }
        throw new MemoryError(
          "AMBIGUOUS_WRITE",
          "Update outcome is unknown; call memory_get before deciding whether to retry",
          false,
          details,
          { cause: error },
        );
      } finally {
        clearTimeout(timeout);
      }
    }
  }

  async forget(id: string): Promise<{ deleted: true; id: string }> {
    const url = buildMemoryUrl(this.config.baseUrl, id, this.config.userId);

    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 30_000);
      try {
        const response = await this.fetchImplementation(url, {
          method: "DELETE",
          headers: requestHeaders(this.config.apiKey, false),
          signal: controller.signal,
        });
        const value = await parseJson(response);
        if (!response.ok) {
          const errorBody = parseSchema<ErrorBody>(
            upstreamErrorSchema,
            value,
            response.status,
          );
          if (response.status === 409) {
            throw new MemoryError(
              "SCOPE_VIOLATION",
              `Upstream delete for memory ${id} violated the configured project scope`,
              false,
              { httpStatus: response.status },
            );
          }
          const mapped = mapHttpError(response, errorBody);
          if (attempt === 1 && [429, 502, 504].includes(response.status)) {
            this.logRetry("forget", attempt, mapped);
            await this.sleep(retryAfterMilliseconds(response));
            continue;
          }
          throw mapped;
        }

        parseSchema(upstreamDeleteSchema, value, response.status);
        return { deleted: true, id };
      } catch (error) {
        if (error instanceof MemoryError) {
          throw error;
        }
        const mapped = isAbortError(error)
          ? new MemoryError(
              "TIMEOUT",
              "Upstream forget request timed out",
              true,
              {},
              { cause: error },
            )
          : new MemoryError(
              "UPSTREAM_UNAVAILABLE",
              "Upstream service was unavailable during forget",
              true,
              {},
              { cause: error },
            );
        if (attempt === 1) {
          this.logRetry("forget", attempt, mapped);
          continue;
        }
        throw mapped;
      } finally {
        clearTimeout(timeout);
      }
    }
    throw new MemoryError(
      "INTERNAL_ERROR",
      "Forget retry loop exhausted unexpectedly",
      false,
    );
  }
}
