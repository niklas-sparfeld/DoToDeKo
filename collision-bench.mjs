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
