import { z } from "zod";

import { canonicalJson } from "../mem0/idempotency.js";

const MAX_METADATA_BYTES = 16 * 1024;

export const metadataSchema = z
  .record(z.string(), z.unknown())
  .superRefine((value, context) => {
    try {
      if (
        Buffer.byteLength(canonicalJson(value), "utf8") > MAX_METADATA_BYTES
      ) {
        context.addIssue({
          code: "custom",
          message: "metadata canonical JSON must not exceed 16 KiB",
        });
      }
    } catch {
      context.addIssue({
        code: "custom",
        message: "metadata must contain only JSON values",
      });
    }
  });

const querySchema = z.string().min(1).max(4000);
const idSchema = z.string().min(1).max(256);
const contentSchema = z.string().min(1).max(20_000);

export const searchInputSchema = z
  .object({
    query: querySchema,
    limit: z.number().int().min(1).max(50).default(10),
  })
  .strict();

export const reflectInputSchema = z.object({ query: querySchema }).strict();

export const rememberInputSchema = z
  .object({
    content: contentSchema,
    metadata: metadataSchema.default({}),
  })
  .strict();

export const getInputSchema = z.object({ id: idSchema }).strict();

export const recentInputSchema = z
  .object({ limit: z.number().int().min(1).max(100).default(20) })
  .strict();

export const updateInputSchema = z
  .object({
    id: idSchema,
    content: contentSchema.optional(),
    metadata: metadataSchema.optional(),
  })
  .strict()
  .refine(
    (value) => value.content !== undefined || value.metadata !== undefined,
    {
      message: "content or metadata must be present",
    },
  );

export const forgetInputSchema = z.object({ id: idSchema }).strict();

export const memoryViewSchema = z
  .object({
    id: z.string(),
    memory: z.string(),
    metadata: z.record(z.string(), z.unknown()),
    created_at: z.string(),
    updated_at: z.string(),
    score: z.number().optional(),
  })
  .strict();

const memoryToolErrorValueSchema = z
  .object({
    code: z.enum([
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
    ]),
    message: z.string(),
    retryable: z.boolean(),
    http_status: z.number().int().optional(),
    retry_after_seconds: z.number().optional(),
    request_id: z.string().optional(),
    mutation_id: z.string().optional(),
  })
  .strict();

export const memoryToolErrorSchema = z
  .object({ error: memoryToolErrorValueSchema })
  .strict();

const entityViewSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    type: z.string(),
    metadata: z.record(z.string(), z.unknown()),
    created_at: z.string(),
    updated_at: z.string(),
  })
  .strict();

const relationshipViewSchema = z
  .object({
    id: z.string(),
    source_entity_id: z.string(),
    target_entity_id: z.string(),
    relation_type: z.string(),
    confidence: z.number().optional(),
    evidence_memory_id: z.string().optional(),
    metadata: z.record(z.string(), z.unknown()),
    created_at: z.string(),
    updated_at: z.string(),
  })
  .strict();

export const reflectOutputSchema = z
  .object({
    result: z.string(),
    uncertainty: z.enum(["low", "medium", "high"]),
    evidences: z.array(
      z
        .object({
          relationship: relationshipViewSchema,
          source_entity: entityViewSchema,
          target_entity: entityViewSchema,
          evidence_memory: memoryViewSchema.optional(),
        })
        .strict(),
    ),
    relation_paths: z.array(
      z
        .object({
          entity_ids: z.array(z.string()),
          relationship_ids: z.array(z.string()),
        })
        .strict(),
    ),
    limitations: z.string().optional(),
    request_id: z.string(),
  })
  .strict();

export const searchOutputSchema = z
  .object({ results: z.array(memoryViewSchema) })
  .strict();
export const recentOutputSchema = z
  .object({
    results: z.array(memoryViewSchema),
    ordering: z.literal("created_at_desc_id_asc"),
    complete_history: z.literal(false),
  })
  .strict();
export const rememberOutputSchema = z.union([
  z
    .object({
      status: z.literal("completed"),
      results: z.array(memoryViewSchema),
    })
    .strict(),
  z
    .object({
      status: z.literal("pending"),
      request_id: z.string(),
      retryable: z.literal(true),
    })
    .strict(),
]);
export const forgetOutputSchema = z
  .object({ deleted: z.literal(true), id: z.string() })
  .strict();

export const getToolOutputSchema = z.union([
  memoryViewSchema,
  memoryToolErrorSchema,
]);
export const searchToolOutputSchema = z.union([
  searchOutputSchema,
  memoryToolErrorSchema,
]);
export const reflectToolOutputSchema = z.union([
  reflectOutputSchema,
  memoryToolErrorSchema,
]);
export const rememberToolOutputSchema = z.union([
  rememberOutputSchema,
  memoryToolErrorSchema,
]);
export const recentToolOutputSchema = z.union([
  recentOutputSchema,
  memoryToolErrorSchema,
]);
export const updateToolOutputSchema = z.union([
  memoryViewSchema,
  memoryToolErrorSchema,
]);
export const forgetToolOutputSchema = z.union([
  forgetOutputSchema,
  memoryToolErrorSchema,
]);
