// Run from the checkout being measured. The optional argument selects another
// checkout for a before/after comparison using this same workload.
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const { fresh, act, step } = await import(pathToFileURL(resolve(process.argv[2] ?? '.', 'public/game.js')))
const times = []
for (const seed of [7, 42, 93]) {
  const g = fresh('camp', 1, seed)
  const error = act(g, { kind: 'deploy', type: 'ranger' }, undefined, 1)
  if (error) throw Error(error)
  for (let i = 0; i < 550 && g.camp.winner == null; i++) {
    const start = performance.now()
    step(g)
    const elapsed = performance.now() - start
    if (i >= 100) times.push(elapsed)
    else if (!i && seed === 7) console.log('Cold first tick (ms)', elapsed.toFixed(3))
  }
}
times.sort((a, b) => a - b)
console.log(times.length, 'Timberwatch ticks (ms)')
for (const p of [50, 95, 99]) console.log('p' + p, times[Math.floor(times.length * p / 100)].toFixed(3))

// Exercise every column centre in one wooded Journey sector, including
// both trail bands. Force GC outside timed regions for retained-size deltas.
const load = name => import(pathToFileURL(resolve(process.argv[2] ?? '.', 'public/' + name + '.js')))
const { onward } = await load('state')
const { W, H, WOODS, mapAt, worldCell } = await load('world')
const { topAt, raycast } = await load('voxel-world')
const journey = fresh('journey', 1, 93)
onward(journey)
mapAt(journey, 0)
function bytes() {
  global.gc?.()
  const { heapUsed, arrayBuffers } = process.memoryUsage()
  return heapUsed + arrayBuffers
}
const before = bytes()
const samples = []
for (let b = -WOODS; b < H + WOODS; b++) for (let a = 0; a < W; a++) {
  if (worldCell(journey, a, b) == null) continue
  const start = performance.now()
  topAt(journey, a, b, 0.16)
  samples.push(performance.now() - start)
}
const used = bytes() - before
samples.sort((a, b) => a - b)
console.log(samples.length, 'Journey tile first touches (ms), median/p95/max',
  ...[0.5, 0.95, 1].map(p => samples[Math.floor((samples.length - 1) * p)].toFixed(3)))
console.log('Journey heap + buffers delta (MiB)', (used / 2 ** 20).toFixed(2),
  global.gc ? 'after GC' : '(noisy, use --expose-gc)')
const dense = []
for (let tick = 0; tick < 550; tick++) {
  const start = performance.now()
  for (let n = 0; n < 10; n++) {
    const a = (tick * 0.15 + n * 3) % (W - 1), b = (tick + n * 7) % H
    topAt(journey, a, b, 0.16, 0.66)
    raycast(journey, { a, b, z: 0.53 }, { a: W - 1 - a, b: H - 1 - b, z: 0.4 })
  }
  if (tick >= 100) dense.push(performance.now() - start)
}
dense.sort((a, b) => a - b)
console.log('10 Journey footprints + 10 rays p95 (ms)', dense[Math.floor(dense.length * 0.95)].toFixed(3))

// A repeatable blocked-target workload. Keep the column stationary and
// alive so different combat outcomes do not change the measured load.
const defense = fresh('forest', 1, 7)
defense.phase = 'play'
defense.spawned = 1000
for (const row of [8, 9, 11, 12]) {
  for (let col = 11; col < 17; col++) {
    defense.towers.push({ i: row*W + col, type: (col+row)%4, level: 2, ready: 0 })
  }
}
for (let i = 0; i < 32; i++) {
  const tile = 10*W + 10 + Math.floor(i/4)
  defense.units.push({ id: i, i: tile, to: tile+1, p: i%4/4, pause: 2000, hp: 1e6, max: 1e6, type: 'raider' })
}
const combat = []
for (let i = 0; i < 1200; i++) {
  const start = performance.now()
  step(defense)
  if (i >= 200) combat.push(performance.now()-start)
}
combat.sort((a,b) => a-b)
console.log('24 towers and 32 raiders p50/p95/p99 (ms)',
  ...[0.5, 0.95, 0.99].map(p => combat[Math.floor(combat.length*p)].toFixed(3)))
