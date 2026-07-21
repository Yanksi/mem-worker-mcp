import type { MemoryView, UpstreamMemory } from "../mem0/types.js";

export function toMemoryView(memory: UpstreamMemory): MemoryView {
  return {
    id: memory.id,
    memory: memory.memory,
    metadata: memory.metadata,
    created_at: memory.created_at,
    updated_at: memory.updated_at,
    ...(memory.score === undefined ? {} : { score: memory.score }),
  };
}
