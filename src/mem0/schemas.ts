import { z } from "zod";

const identifierSchema = z.string().min(1);
const metadataSchema = z.record(z.string(), z.unknown());
const timestampSchema = z.iso.datetime({ offset: true });

export const upstreamMemorySchema = z
  .object({
    id: identifierSchema,
    memory: z.string(),
    user_id: z.string().optional(),
    agent_id: z.string().optional(),
    run_id: z.string().optional(),
    actor_id: z.string().optional(),
    score: z.number().optional(),
    metadata: metadataSchema,
    created_at: timestampSchema,
    updated_at: timestampSchema,
  })
  .passthrough();

export const upstreamEntitySchema = z
  .object({
    id: identifierSchema,
    user_id: z.string(),
    name: z.string(),
    type: z.string(),
    metadata: metadataSchema,
    created_at: timestampSchema,
    updated_at: timestampSchema,
  })
  .passthrough();

export const upstreamRelationshipSchema = z
  .object({
    id: identifierSchema,
    user_id: z.string(),
    source_entity_id: identifierSchema,
    target_entity_id: identifierSchema,
    relation_type: z.string(),
    confidence: z.number().optional(),
    evidence_memory_id: z.string().optional(),
    metadata: metadataSchema,
    created_at: timestampSchema,
    updated_at: timestampSchema,
  })
  .passthrough();

export const upstreamReflectEvidenceSchema = z
  .object({
    relationship: upstreamRelationshipSchema,
    source_entity: upstreamEntitySchema,
    target_entity: upstreamEntitySchema,
    evidence_memory: upstreamMemorySchema.optional(),
  })
  .passthrough();

export const relationPathSchema = z
  .object({
    entity_ids: z.array(identifierSchema),
    relationship_ids: z.array(identifierSchema),
  })
  .passthrough();

export const upstreamReflectSchema = z
  .object({
    result: z.string(),
    uncertainty: z.enum(["low", "medium", "high"]),
    evidences: z.array(upstreamReflectEvidenceSchema),
    relation_paths: z.array(relationPathSchema),
    limitations: z.string().optional(),
    request_id: identifierSchema,
  })
  .passthrough();

export const upstreamMemoryListSchema = z
  .object({ results: z.array(upstreamMemorySchema) })
  .passthrough();

export const upstreamRememberPendingSchema = z
  .object({ request_id: identifierSchema, status: z.literal("queued") })
  .passthrough();

export const upstreamDeleteSchema = z
  .object({ deleted: z.literal(true) })
  .passthrough();

export const upstreamErrorSchema = z
  .object({
    error: z.string(),
    mutation_id: z.string().min(1).optional(),
  })
  .passthrough();
