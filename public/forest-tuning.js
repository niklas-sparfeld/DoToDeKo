import { rules } from './config.js'
import { rebalancedForest } from './forest-layout.js'

export function forestTuning(g, key) {
  const legacy = rules.wave[key] ?? {}
  return rebalancedForest(g) ? { ...legacy, ...rules.wave.forestRebalance?.[key] } : legacy
}
