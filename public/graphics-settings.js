export const CLAY_PREFERENCE = 'bramblewatch.clay'

export function createGraphicsSettings() {
  let clay = true
  try {
    const saved = JSON.parse(globalThis.localStorage.getItem(CLAY_PREFERENCE))
    if (typeof saved === 'boolean') clay = saved
  } catch {
    // Storage can be blocked even when the browser exposes localStorage.
  }
  return {
    clay: () => clay,
    setClay(enabled) {
      clay = enabled
      try {
        globalThis.localStorage.setItem(CLAY_PREFERENCE, JSON.stringify(enabled))
      } catch {
        // Keep the new setting for this page.
      }
    },
  }
}

export const graphicsSettings = createGraphicsSettings()
