// Preloaded only in the isolated benchmark server. Keep samples in memory
// so measuring a busy tick never adds synchronous disk IO to that tick.
import { writeFileSync } from 'node:fs'

// Time actual server encodes. Tick-bearing patches and full snapshots
// share the tick field. Saved run envelopes contain game and catalog.
const samples = [], encoding = []
const stringify = JSON.stringify
JSON.stringify = function (value, replacer, space) {
  const save = !!(value?.game && value.catalog)
  if (!save && !Number.isInteger(value?.tick)) return stringify(value, replacer, space)
  const start = performance.now()
  const result = stringify(value, replacer, space)
  encoding.push({ time: performance.timeOrigin + start, ms: performance.now() - start, save })
  return result
}

function sample() {
  const { active, idle } = performance.eventLoopUtilization()
  samples.push({ time: performance.timeOrigin + performance.now(), active, idle })
}
setInterval(sample, 10).unref()
process.on('exit', () => {
  sample()
  writeFileSync(process.env.BRAMBLEWATCH_STATE + '.loop', stringify({ samples, encoding }))
})
