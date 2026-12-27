import { rangeBlueprints } from './range-structure.js'
import { buildStructureChunkMesh } from './structure-mesh.js'

// Only the packed damage masks cross the thread boundary. The fixed layout
// is baked once here and output arrays transfer directly to WebGL.
self.onmessage = ({ data: { id, keys, removed, durability } }) => {
  const blueprint = rangeBlueprints().get(id)
  const owner = { blueprint, removed, durability }
  const chunks = [], transfer = []
  for (const key of keys) {
    const data = buildStructureChunkMesh(owner, key)
    chunks.push(data)
    transfer.push(data.positions.buffer, data.normals.buffer, data.colors.buffer, data.indices.buffer)
  }
  self.postMessage(chunks, transfer)
}
