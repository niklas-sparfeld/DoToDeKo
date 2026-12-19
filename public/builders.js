// Two builder variants share the Builder seat. Worker (-1) remains the default
// for old saves, bots and Journey; Blueprint (-2) is opt-in practice construction.
export const WORKER = -1
export const BLUEPRINT = -2
export const isBuilderType = type => type === WORKER || type === BLUEPRINT
export const isBlueprintType = type => type === BLUEPRINT
export const builderName = type => type === BLUEPRINT ? 'Blueprint' : 'Builder'
export const builderColor = type => type === BLUEPRINT ? '#7fe9ff' : '#e6aa36'
