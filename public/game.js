// Public simulation entry point. Most callers only need fresh/act/step; tests
// import the rest from here. Implementations live in focused modules:
// pathing.js (routes), state.js (runs, snapshots, checkpoints), units.js (shared
// hero helpers), actions.js (validated player actions, skills, towers), rewards.js
// (death payouts), sim.js (one 20 Hz tick).
export {
  W, H, START, END, x, y, rocks, position,
  localTile, areaOf, areaAt, sectorStart, sectorEnd, elevationAt,
} from './world.js'
export { distance } from './units.js'
export { route, playerRoute } from './pathing.js'
export {
  snapshotState, restoreState, fresh, location, depart, allowance, buildingCap, buildTime,
  builtBuilds, usedBuilds, modes, endlessAreas, endlessWorlds, endlessWorldName, resolveMode, worldDefFor,
  freshThreeWatches, enterThreeWatches, leaveThreeWatches,
  freshForkedPath, enterForkedPath, leaveForkedPath,
  freshIronwood, enterIronwood, leaveIronwood,
  freshGatheringStorm, enterGatheringStorm, leaveGatheringStorm,
} from './state.js'
export { preview, evaluateBlueprint, towerTotals, act, aim, relocatePreview, engineerRobotUsage } from './actions.js'
export { step } from './sim.js'
export {
  freshMaul, isMaulMatch, isMaulBoard, maulBoards, boardForSide, maulSeatSide, maulObservation,
  maulOrderCatalog, maulSlotUsage, maulSlotsAt, maulPreviewBuild, maulQueueOrder,
  maulCancelOrder, maulMoveOrder, maulClearOrders, maulCaptainPlan,
} from './maul.js'
