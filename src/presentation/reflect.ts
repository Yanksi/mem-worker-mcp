import type {
  EntityView,
  MemoryReflectResult,
  RelationshipView,
  UpstreamEntity,
  UpstreamReflectResponse,
  UpstreamRelationship,
} from "../mem0/types.js";
import { toMemoryView } from "./memory.js";

function toEntityView(entity: UpstreamEntity): EntityView {
  return {
    id: entity.id,
    name: entity.name,
    type: entity.type,
    metadata: entity.metadata,
    created_at: entity.created_at,
    updated_at: entity.updated_at,
  };
}

function toRelationshipView(
  relationship: UpstreamRelationship,
): RelationshipView {
  return {
    id: relationship.id,
    source_entity_id: relationship.source_entity_id,
    target_entity_id: relationship.target_entity_id,
    relation_type: relationship.relation_type,
    metadata: relationship.metadata,
    created_at: relationship.created_at,
    updated_at: relationship.updated_at,
    ...(relationship.confidence === undefined
      ? {}
      : { confidence: relationship.confidence }),
    ...(relationship.evidence_memory_id === undefined
      ? {}
      : { evidence_memory_id: relationship.evidence_memory_id }),
  };
}

export function toReflectView(
  reflection: UpstreamReflectResponse,
): MemoryReflectResult {
  return {
    result: reflection.result,
    uncertainty: reflection.uncertainty,
    evidences: reflection.evidences.map((evidence) => ({
      relationship: toRelationshipView(evidence.relationship),
      source_entity: toEntityView(evidence.source_entity),
      target_entity: toEntityView(evidence.target_entity),
      ...(evidence.evidence_memory === undefined
        ? {}
        : { evidence_memory: toMemoryView(evidence.evidence_memory) }),
    })),
    relation_paths: reflection.relation_paths.map((path) => ({
      entity_ids: [...path.entity_ids],
      relationship_ids: [...path.relationship_ids],
    })),
    ...(reflection.limitations === undefined
      ? {}
      : { limitations: reflection.limitations }),
    request_id: reflection.request_id,
  };
}
