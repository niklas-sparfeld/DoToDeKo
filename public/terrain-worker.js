import { configureWorld } from './world.js'
import { buildDetail } from './terrain-lod.js'

self.onmessage = ({ data: request }) => {
  if (request.terrain) configureWorld(request.terrain)
  const { data, transfer } = buildDetail(request)
  self.postMessage(data, transfer)
}
