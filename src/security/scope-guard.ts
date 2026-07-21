import { MemoryError } from "../errors.js";
import type {
  UpstreamEntity,
  UpstreamMemory,
  UpstreamReflectResponse,
  UpstreamRelationship,
} from "../mem0/types.js";

export class ScopeGuard {
  constructor(
    private readonly userId: string,
    private readonly agentId: string,
  ) {}

  private violation(kind: string, id: string): never {
    throw new MemoryError(
      "SCOPE_VIOLATION",
      `Upstream ${kind} ${id} violated the configured project scope`,
      false,
    );
  }

  assertMemory(memory: UpstreamMemory): void {
    if (memory.user_id !== this.userId || memory.agent_id !== this.agentId) {
      this.violation("memory", memory.id);
    }
  }

  assertMemories(memories: UpstreamMemory[]): void {
    for (const memory of memories) {
      this.assertMemory(memory);
    }
  }

  private assertEntity(entity: UpstreamEntity): void {
    if (entity.user_id !== this.userId) {
      this.violation("entity", entity.id);
    }
  }

  private assertRelationship(relationship: UpstreamRelationship): void {
    if (relationship.user_id !== this.userId) {
      this.violation("relationship", relationship.id);
    }
  }

  assertReflection(reflection: UpstreamReflectResponse): void {
    for (const evidence of reflection.evidences) {
      this.assertRelationship(evidence.relationship);
      this.assertEntity(evidence.source_entity);
      this.assertEntity(evidence.target_entity);
      if (evidence.evidence_memory !== undefined) {
        this.assertMemory(evidence.evidence_memory);
      }
    }
  }
}
