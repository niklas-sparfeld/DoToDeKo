// Appended only to the loopback browser response. Time real callbacks using
// wall time, including the wait for the next frame and the last measured gap.
const probe = window.probe = { app, net, view, frames: [], snapshots: [], impacts: [], tasks: [], heap: [] }
probe.graphics = () => ({ ...renderWorld.info(), heap: performance.memory?.usedJSHeapSize })
const seen = new Set()
probe.hits = []
probe.mesh = (generation, owner) => {
  if (!probe.start || owner.id !== 'tree:0') return
  const hit = probe.hits.find(h => h.generation === generation && h.revision === owner.revision)
  if (hit) hit.meshMs = Math.round(performance.now() - probe.start - hit.at)
}
function measuredRender(now) {
  const start = performance.now()
  render(now)
  const end = performance.now()
  if (!probe.start) return
  const at = Math.round(start - probe.start)
  if (probe.last) probe.frames.push({ ...probe.last, gap: at - probe.last.at })
  probe.last = { at, render: +(end - start).toFixed(2) }
  if (performance.memory && at >= probe.heap.length * 500)
    probe.heap.push([at, performance.memory.usedJSHeapSize])
}
function measuredSnapshot(g) {
  const start = performance.now()
  handleSnapshot(g)
  if (!probe.start) return
  const snapshotMs = performance.now() - start
  probe.snapshots.push(snapshotMs)
  probe.ticks += g.tick >= probe.tick ? g.tick - probe.tick : g.tick
  probe.tick = g.tick
  for (const burst of g.range?.[probe.key] ?? []) {
    const generation = g.range.generation
    const key = generation + '-' + burst.id
    if (seen.has(key)) continue
    seen.add(key)
    const at = Math.round(start - probe.start)
    probe.impacts.push(at)
    performance.mark('impact-' + key)
    if (probe.trees) {
      const owner = g.structureState.ownerAt('tree:0')
      const total = owner.removed?.size ?? 0
      const previous = probe.hits.at(-1)
      const removed = total - (previous?.generation === generation ? previous.total : 0)
      probe.hits.push({ at, generation, revision: owner.revision, removed, total,
        remaining: owner.blueprint.cells.size - total, snapshotMs: +snapshotMs.toFixed(2) })
    }
  }
}
if (PerformanceObserver.supportedEntryTypes.includes('longtask'))
  new PerformanceObserver(list => {
    for (const e of list.getEntries()) if (probe.start && e.startTime >= probe.start)
      probe.tasks.push({ at: Math.round(e.startTime - probe.start), ms: e.duration })
  }).observe({ type: 'longtask' })
