// Appended only to the loopback browser response. Time real callbacks using
// wall time, including the wait for the next frame and the last measured gap.
const probe = window.probe = { app, net, view, frames: [], snapshots: [], impacts: [], tasks: [], heap: [] }
const seen = new Set()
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
  probe.snapshots.push(performance.now() - start)
  for (const burst of g.range?.[probe.key] ?? []) {
    if (seen.has(burst.id)) continue
    seen.add(burst.id)
    probe.impacts.push(Math.round(start - probe.start))
    performance.mark('impact-' + burst.id)
  }
}
if (PerformanceObserver.supportedEntryTypes.includes('longtask'))
  new PerformanceObserver(list => {
    for (const e of list.getEntries()) if (probe.start && e.startTime >= probe.start)
      probe.tasks.push({ at: Math.round(e.startTime - probe.start), ms: e.duration })
  }).observe({ type: 'longtask' })
