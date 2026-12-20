// Two builder variants share the Builder seat. Worker (-1) remains the default
// for old saves, bots and Journey; Blueprint (-2) paints layouts.
export const WORKER = -1
export const BLUEPRINT = -2
export const isBuilderType = type => type === WORKER || type === BLUEPRINT
export const isBlueprintType = type => type === BLUEPRINT
export const builderName = type => type === BLUEPRINT ? 'Blueprint' : 'Builder'
export const builderColor = type => type === BLUEPRINT ? '#7fe9ff' : '#e6aa36'

// Each Engineer directs a world-scaled fleet of construction robots. Journey
// uses the run's unlocked frontier; Endless uses its current world depth.
export function engineerRobotLimit(g) {
  const world = g?.mode === 'journey' ? g.frontier : (g?.depth ?? 1)
  return world >= 6 ? 4 : world >= 3 ? 3 : 2
}
