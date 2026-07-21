import type {
  UpstreamMemory,
  UpstreamReflectResponse,
} from "../../src/mem0/types.js";

export const projectScope = {
  userId: "yanks:project:mem-worker",
  agentId: "codex:project:mem-worker",
};

export function memoryFixture(
  overrides: Partial<UpstreamMemory> = {},
): UpstreamMemory {
  return {
    id: "memory-1",
    memory: "Use TypeScript for the adapter.",
    user_id: projectScope.userId,
    agent_id: projectScope.agentId,
    metadata: { kind: "decision" },
    created_at: "2026-07-21T18:00:00Z",
    updated_at: "2026-07-21T18:00:00Z",
    ...overrides,
  };
}

export function reflectionFixture(
  overrides: Partial<UpstreamReflectResponse> = {},
): UpstreamReflectResponse {
  return {
    result: "The adapter uses TypeScript because the project selected Node.js.",
    uncertainty: "low",
    evidences: [
      {
        relationship: {
          id: "relationship-1",
          user_id: projectScope.userId,
          source_entity_id: "entity-1",
          target_entity_id: "entity-2",
          relation_type: "implemented_with",
          confidence: 0.95,
          evidence_memory_id: "memory-1",
          metadata: {},
          created_at: "2026-07-21T18:00:00Z",
          updated_at: "2026-07-21T18:00:00Z",
        },
        source_entity: {
          id: "entity-1",
          user_id: projectScope.userId,
          name: "Mem0 MCP adapter",
          type: "project",
          metadata: {},
          created_at: "2026-07-21T18:00:00Z",
          updated_at: "2026-07-21T18:00:00Z",
        },
        target_entity: {
          id: "entity-2",
          user_id: projectScope.userId,
          name: "TypeScript",
          type: "technology",
          metadata: {},
          created_at: "2026-07-21T18:00:00Z",
          updated_at: "2026-07-21T18:00:00Z",
        },
        evidence_memory: memoryFixture(),
      },
    ],
    relation_paths: [
      {
        entity_ids: ["entity-1", "entity-2"],
        relationship_ids: ["relationship-1"],
      },
    ],
    request_id: "reflection-request-1",
    ...overrides,
  };
}
