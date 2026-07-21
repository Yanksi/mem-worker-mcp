export type JsonObject = Record<string, unknown>;

export type UpstreamMemory = {
  id: string;
  memory: string;
  user_id?: string;
  agent_id?: string;
  run_id?: string;
  actor_id?: string;
  score?: number;
  metadata: JsonObject;
  created_at: string;
  updated_at: string;
};

export type UpstreamEntity = {
  id: string;
  user_id: string;
  name: string;
  type: string;
  metadata: JsonObject;
  created_at: string;
  updated_at: string;
};

export type UpstreamRelationship = {
  id: string;
  user_id: string;
  source_entity_id: string;
  target_entity_id: string;
  relation_type: string;
  confidence?: number;
  evidence_memory_id?: string;
  metadata: JsonObject;
  created_at: string;
  updated_at: string;
};

export type UpstreamReflectEvidence = {
  relationship: UpstreamRelationship;
  source_entity: UpstreamEntity;
  target_entity: UpstreamEntity;
  evidence_memory?: UpstreamMemory;
};

export type RelationPath = {
  entity_ids: string[];
  relationship_ids: string[];
};

export type UpstreamReflectResponse = {
  result: string;
  uncertainty: "low" | "medium" | "high";
  evidences: UpstreamReflectEvidence[];
  relation_paths: RelationPath[];
  limitations?: string;
  request_id: string;
};

export type RememberResult =
  | { status: "completed"; results: UpstreamMemory[] }
  | { status: "pending"; request_id: string; retryable: true };

export type UpdatePatch = {
  content?: string;
  metadata?: JsonObject;
};

export type MemoryView = {
  id: string;
  memory: string;
  metadata: JsonObject;
  created_at: string;
  updated_at: string;
  score?: number;
};

export type EntityView = Omit<UpstreamEntity, "user_id">;
export type RelationshipView = Omit<UpstreamRelationship, "user_id">;
export type ReflectEvidenceView = {
  relationship: RelationshipView;
  source_entity: EntityView;
  target_entity: EntityView;
  evidence_memory?: MemoryView;
};

export type MemoryReflectResult = {
  result: string;
  uncertainty: "low" | "medium" | "high";
  evidences: ReflectEvidenceView[];
  relation_paths: RelationPath[];
  limitations?: string;
  request_id: string;
};
