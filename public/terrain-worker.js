import { configureWorld } from './world.js'
import { buildDetail, buildMedium } from './terrain-lod.js'

self.onmessage = ({ data: request }) => {
  if (request.terrain) configureWorld(request.terrain)
  const build = request.lod === 'medium' ? buildMedium : buildDetail
  const { data, transfer } = build(request)
  self.postMessage(data, transfer)
}
