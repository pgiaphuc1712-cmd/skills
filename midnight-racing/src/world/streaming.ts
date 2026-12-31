// world/streaming.ts — Chunk streaming: load/unload world chunks within view radius.
// Pure: no three.js. Manages chunk registry and load queue.

export type Biome = "urban" | "highway" | "canyon";

export interface ChunkId {
  biome: Biome;
  x: number;  // chunk grid coord
  z: number;
}

export interface Chunk {
  id: ChunkId;
  /** World-space bounding box (min corner). */
  boundsMin: { x: number; y: number; z: number };
  /** World-space bounding box (max corner). */
  boundsMax: { x: number; y: number; z: number };
  /** Loaded state. */
  status: "unloaded" | "loading" | "loaded" | "error";
  /** GLB path relative to assets/world/. */
  glbPath: string;
}

export interface StreamingState {
  chunks: Map<string, Chunk>;
  loadRadius: number;   // chunks
  unloadRadius: number;  // chunks
  playerChunk: ChunkId | null;
}

export function createStreamingState(loadRadius = 3, unloadRadius = 5): StreamingState {
  return {
    chunks: new Map(),
    loadRadius,
    unloadRadius,
    playerChunk: null,
  };
}

export function chunkKey(id: ChunkId): string {
  return `${id.biome}:${id.x}:${id.z}`;
}

/**
 * Update streaming state: mark chunks within loadRadius as "loading",
 * chunks beyond unloadRadius as "unloaded".
 */
export function updateStreaming(
  state: StreamingState,
  playerX: number,
  playerZ: number,
  chunkSize: number,
): StreamingState {
  const px = Math.floor(playerX / chunkSize);
  const pz = Math.floor(playerZ / chunkSize);
  const playerChunk: ChunkId = { biome: "urban", x: px, z: pz }; // biome determined by region (simplified)

  const chunks = new Map(state.chunks);

  // Load chunks within radius
  for (let dx = -state.loadRadius; dx <= state.loadRadius; dx++) {
    for (let dz = -state.loadRadius; dz <= state.loadRadius; dz++) {
      const id: ChunkId = { biome: playerChunk.biome, x: px + dx, z: pz + dz };
      const key = chunkKey(id);
      if (!chunks.has(key)) {
        chunks.set(key, {
          id,
          boundsMin: { x: id.x * chunkSize, y: 0, z: id.z * chunkSize },
          boundsMax: { x: (id.x + 1) * chunkSize, y: 100, z: (id.z + 1) * chunkSize },
          status: "loading",
          glbPath: `world/${id.biome}_${id.x}_${id.z}.glb`,
        });
      }
    }
  }

  // Unload chunks beyond radius
  for (const [key, chunk] of chunks) {
    const dist = Math.max(Math.abs(chunk.id.x - px), Math.abs(chunk.id.z - pz));
    if (dist > state.unloadRadius && chunk.status !== "loading") {
      chunks.set(key, { ...chunk, status: "unloaded" });
    }
  }

  return { ...state, chunks, playerChunk };
}

/**
 * Get chunks that need loading (status === "loading").
 */
export function getChunksToLoad(state: StreamingState): Chunk[] {
  return Array.from(state.chunks.values()).filter(c => c.status === "loading");
}

/**
 * Mark a chunk as loaded.
 */
export function markChunkLoaded(state: StreamingState, id: ChunkId): StreamingState {
  const key = chunkKey(id);
  const chunk = state.chunks.get(key);
  if (!chunk) return state;
  const chunks = new Map(state.chunks);
  chunks.set(key, { ...chunk, status: "loaded" });
  return { ...state, chunks };
}
