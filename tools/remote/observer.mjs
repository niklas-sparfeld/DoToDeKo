// Preloaded only in the isolated benchmark server. Keep samples in memory
// so measuring a busy tick never adds synchronous disk IO to that tick.
import { writeFileSync } from 'node:fs'

const samples = []
function sample() {
  const { active, idle } = performance.eventLoopUtilization()
  samples.push({ time: performance.timeOrigin + performance.now(), active, idle })
}
setInterval(sample, 10).unref()
process.on('exit', () => {
  sample()
  writeFileSync(process.env.BRAMBLEWATCH_STATE + '.loop', JSON.stringify(samples))
})
