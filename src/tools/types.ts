import type {
  RememberResult,
  UpdatePatch,
  UpstreamMemory,
  UpstreamReflectResponse,
} from "../mem0/types.js";

export interface Mem0Operations {
  search(query: string, limit: number): Promise<UpstreamMemory[]>;
  reflect(query: string): Promise<UpstreamReflectResponse>;
  remember(
    content: string,
    metadata: Record<string, unknown>,
  ): Promise<RememberResult>;
  get(id: string): Promise<UpstreamMemory>;
  recent(limit: number): Promise<UpstreamMemory[]>;
  update(id: string, patch: UpdatePatch): Promise<UpstreamMemory>;
  forget(id: string): Promise<{ deleted: true; id: string }>;
}
