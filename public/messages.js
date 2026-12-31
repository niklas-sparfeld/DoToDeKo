// Stable receiver-side formatting for action rejections, warnings and legacy
// English fallbacks. New server responses carry { code, params, error }.
import { t, content } from './i18n.js'
import { rules } from './config.js'

const exact = new Map([
  ['Missing player', 'missingPlayer'],
  ['Unknown character', 'unknownCharacter'],
  ['Unknown land', 'unknownLand'],
  ['Worker required', 'workerRequired'],
  ['Builder required', 'builderRequired'],
  ['Builder unavailable', 'builderUnavailable'],
  ['Choose a tower', 'chooseTower'],
  ['Choose a destination', 'chooseDestination'],
  ['A tower move is already in progress', 'towerMoveInProgress'],
  ['Selection changed', 'selectionChanged'],
  ['Fixed device', 'fixedDevice'],
  ['Towers in earlier lands stay on guard', 'earlierGuard'],
  ['Structures in earlier lands stay on guard', 'structuresEarlierGuard'],
  ['No combat moves left this wave', 'noCombatMoves'],
  ['Tower is still building', 'towerStillBuilding'],
  ['No construction here', 'noConstructionHere'],
  ['Explore this ground first', 'exploreGroundFirst'],
  ['Occupied tile', 'occupiedTile'],
  ['Need more gold', 'needGold'],
  ['Need 5 gold', 'need5Gold'],
  ['No route to tower', 'noRouteTower'],
  ['No route to destination', 'noRouteDestination'],
  ['No route to build site', 'noRouteBuildSite'],
  ['Route blocked', 'routeBlocked'],
  ['Rush interrupted', 'rushInterrupted'],
  ['Phase changed', 'phaseChanged'],
  ['Invalid selection', 'invalidSelection'],
  ['Tower is relocating', 'towerRelocating'],
  ['Maximum level', 'maxLevel'],
  ['Price changed', 'priceChanged'],
  ['Action unavailable', 'actionUnavailable'],
  ['Choose an unfinished tower', 'chooseUnfinishedTower'],
  ['Tower is already complete', 'towerComplete'],
  ['Another builder is already rushing this site', 'alreadyRushing'],
  ['Round over', 'roundOver'],
  ['Patrol secured', 'patrolSecured'],
  ['Trail locked', 'trailLocked'],
  ['Choose specialization', 'chooseSpecialization'],
  ['Unknown specialization', 'unknownSpecialization'],
  ['Unknown priority', 'unknownPriority'],
  ['Trade locked', 'tradeLocked'],
  ['Trade does not match this plan', 'tradeMismatch'],
  ['Unknown trade', 'unknownTrade'],
  ['Choose a trade first', 'chooseTradeFirst'],
  ['No road in reach', 'noRoadInReach'],
  ['No allied tower in reach', 'noAlliedTowerInReach'],
  ['No camp in Endless', 'noCampEndless'],
  ['No wave to start', 'noWaveStart'],
  ['Wave already started', 'waveStarted'],
  ['Watch the northern muster', 'westernMuster'],
  ['Unknown world', 'unknownWorld'],
  ['Unknown mode', 'unknownMode'],
  ['Unknown difficulty', 'unknownDifficulty'],
  ['Difficulty locked for this world', 'difficultyLocked'],
  ['Deploy first', 'deployFirst'],
  ['No discovery here', 'noDiscoveryHere'],
  ['Heroes only', 'heroesOnly'],
  ['Invalid action', 'invalidAction'],
  ['Skill maxed', 'skillMaxed'],
  ['No skill points', 'noSkillPoints'],
  ['Blueprint builder required', 'blueprintRequired'],
  ['Blueprint builder unavailable', 'blueprintUnavailable'],
  ['Invalid direction', 'invalidDirection'],
  ['Land changed', 'landChanged'],
  ['Not your plan', 'notYourPlan'],
  ['Choose plans to cancel', 'choosePlansCancel'],
  ['Unknown blueprint action', 'unknownBlueprintAction'],
  ['Follow target gone', 'followGone'],
  ['Follow target unavailable', 'followUnavailable'],
  ['Hero unavailable', 'heroUnavailable'],
  ['Invalid point', 'invalidPoint'],
  ['Choose open ground', 'chooseOpenGround'],
  ['Choose a damaged allied structure', 'chooseDamagedAlly'],
  ['Move closer to repair', 'moveCloserRepair'],
  ['Tower ID required', 'towerIdRequired'],
  ['Choose an enemy', 'chooseEnemy'],
  ['Target unavailable', 'targetUnavailable'],
  ['Use the tower planner', 'useTowerPlanner'],
  ['Cannot self-cast', 'cannotSelfCast'],
  ['Target gone', 'targetGone'],
  ['Target hidden', 'targetHidden'],
  ['Destroy the outer tower first', 'destroyOuterTower'],
  ['Shielded until two towers fall', 'shieldedUntilTwo'],
  ['Shielded until the winch', 'shieldedUntilWinch'],
  ['Skill on cooldown', 'skillOnCooldown'],
  ['Invalid item slot', 'invalidItemSlot'],
  ['No item in that slot', 'noItemSlot'],
  ['Item is passive', 'itemPassive'],
  ['Item on cooldown', 'itemCooldown'],
  ['Already at full health', 'fullHealth'],
  ['No item there', 'noItemThere'],
  ['Move closer to pick it up', 'moveCloserPickup'],
  ['Inventory full', 'inventoryFull'],
  ['Invalid recipient', 'invalidRecipient'],
  ['Choose another hero', 'chooseAnotherHero'],
  ['Hero not deployed', 'heroNotDeployed'],
  ['Move closer to give', 'moveCloserGive'],
  ['Out of range', 'outOfRange'],
  ['Aim away from hero', 'aimAway'],
  ['Cannot leap there', 'cannotLeap'],
  ['Command queue full', 'commandQueueFull'],
  ['Keep a path open', 'keepPathOpen'],
  ['Keep the clearing road open', 'keepClearingRoadOpen'],
  ['Keep the arena open', 'keepArenaOpen'],
  ['Keep the officer shortcut open', 'keepOfficerShortcutOpen'],
  ['Keep the patrol route open', 'keepPatrolRouteOpen'],
  ['Enemy crossing', 'enemyCrossing'],
  ['Ally crossing', 'allyCrossing'],
  ['No construction in this land', 'noConstructionLand'],
  ['Earlier lands keep their towers', 'earlierKeepTowers'],
  ['Redeploy first', 'redeployFirst'],
  ['Builder choice is locked during a wave', 'builderLockedWave'],
  ['Already taken', 'alreadyTaken'],
  ['Unlock heroes first', 'unlockHeroesFirst'],
  ['Choose an available character', 'chooseAvailableChar'],
  ['Unlock this tower first', 'unlockTowerFirst'],
  ['Unknown tower', 'unknownTower'],
  ['Choose a blueprint', 'chooseBlueprint'],
  ['Invalid blueprint', 'invalidBlueprint'],
  ['Conflicting cells', 'conflictingCells'],
  ['Building limit reached', 'buildingLimit'],
  ['Switch a Builder to a field role before the siege', 'switchBuilderBeforeSiege'],
  ['The Nexus falls · The Greatwood is secured', 'nexusFalls'],
  ['Both refuge roads are open', 'skillReadyRoads'],
  ['Rook is down', 'skillReadyRook'],
  ['Wait for the lamplighter', 'waitLamplighter'],
  ['Already owned', 'alreadyOwned'],
  ['Always carried', 'alwaysCarried'],
  ['Already carrying', 'alreadyCarryingGeneric'],
  ['Confirm swap', 'confirmSwap'],
  ['Return to spawn to buy', 'returnToSpawnBuy'],
  ['Not owned', 'notOwned'],
  ['Choose a slot', 'chooseSlot'],
  ['Invalid slot', 'invalidSlot'],
  ['Scope unavailable', 'scopeUnavailable'],
  ['Select a grenade', 'selectGrenade'],
  ['Rifleman controls only', 'rangerOnly'],
  ['Battle over', 'battleOver'],
  ['No bots on the range', 'rangeNoBots'],
  ['Choose Rifleman', 'chooseRifleman'],
  ['Squad full', 'squadFull'],
  ['Invalid controls', 'invalidControls'],
  ['Invalid aim', 'invalidAim'],
  ['Invalid grenade', 'invalidGrenade'],
  ['No battle', 'noBattle'],
  ['Wait for the battle', 'waitForBattle'],
  ['Unknown item', 'unknownItem'],
  ['No supply economy', 'noSupplyEconomy'],
  ['Launcher unavailable', 'launcherUnavailable'],
  ['Bad host', 'badHost'],
  ['Forbidden', 'forbidden'],
  ['Login required', 'loginRequired'],
  ['Invalid chat message', 'invalidChat'],
  ['Bad request', 'badRequest'],
  ['Missing run', 'missingRun'],
  ['Name required', 'nameRequired'],
  ['Reconnect to play', 'reconnectToPlay'],
  ['Learn this skill first', 'learnSkillFirst'],
  ['Run already started', 'runAlreadyStarted'],
  ['Timberwatch requires Rifleman', 'timberwatchRifleman'],
  ['Blueprint builder unavailable for this world', 'blueprintUnavailableWorld'],
  ['Config rejected · Keeping previous rules', 'configRejected'],
  ['Game updated · Refresh the page', 'gameUpdated'],
  ['Wrong password', 'wrongPassword'],
  ['Use the blueprint tool', 'useBlueprintTool'],
  ['Ravine floor · Build on the raised banks or grassy approaches', 'ravineFloorHint'],
  ['Next level locked', 'nextLevelLocked'],
  ['Blueprint crosses the map edge', 'blueprintCrossesEdge'],
  ['Invalid ping', 'invalidPing'],
  ['Too many attempts · Try again shortly', 'tooManyAttempts'],
  ['Choose a seat', 'chooseSeat'],
  ['Seat already has AI', 'seatAi'],
  ['Seat is occupied by a player', 'seatPlayer'],
  ['Choose an AI companion', 'chooseAi'],
  ['Cannot swap right now', 'cannotSwap'],
  ['Request expired', 'requestExpired'],
  ['Role changed', 'roleChanged'],
  ['Both players must be deployed and online', 'bothDeployed'],
  ['Swap already pending', 'swapPending'],
  ['Reconnect to start', 'reconnectStart'],
  ['Everyone must be ready first', 'everyoneReady'],
  ['Combined in a weapon', 'combinedWeapon'],
  ['Not your tower', 'notYourTower'],
  ['Plan only', 'planOnly'],
  ['Choose a square', 'chooseSquare'],
  ['Choose a recipe', 'chooseRecipe'],
  ['Unknown recipe', 'unknownRecipe'],
  ['Recipe already ordered', 'recipeAlreadyOrdered'],
  ['Proposal closed', 'proposalClosed'],
  ['No proposal', 'noProposal'],
  ['Not an owner', 'notAnOwner'],
  ['Choose a weapon', 'chooseWeapon'],
  ['Already combined', 'alreadyCombined'],
  ['Missing component', 'missingComponent'],
  ['Wrong tower in square', 'wrongTowerInSquare'],
  ['Round locked', 'roundLocked'],
  ['Resolve proposals', 'resolveProposals'],
  ['Deploy a builder', 'deployBuilder'],
  ['Leader only', 'leaderOnly'],
  ['Choose another player', 'chooseAnotherPlayer'],
  ['That player is not connected', 'targetConnected'],
  ['No destination available', 'noDestination'],
  ['Both players must be online', 'bothOnline'],
  ['Unknown fixture', 'unknownFixture'],
  ['Unknown destination', 'unknownDestination'],
  ['Destination locked', 'destinationLocked'],
  ['Attempt exists', 'attemptExists'],
  ['Invalid seed', 'invalidSeed'],
  ['Could not prepare destination', 'couldNotPrepare'],
  ['Stale attempt', 'staleAttempt'],
  ['No attempt', 'noAttempt'],
  ['Attempt is not resumable', 'attemptNotResumable'],
  ['Could not restore attempt', 'couldNotRestore'],
  ['No checkpoint', 'noCheckpoint'],
  ['Confirmation required', 'confirmationRequired'],
  ['Stale revision', 'staleRevision'],
])

const patterns = [
  [/^Need (\d+(?:\.5)?) more gold$/, 'needMoreGold', m => ({ amount: Number(m[1]) })],
  [/^Keep (.+) reachable$/, 'keepReachable', m => ({ name: m[1] })],
  [/^Keep (.+) connected$/, 'keepConnected', m => ({ name: m[1] })],
  [/^(.+) unlocks at level (\d+)$/, 'unlockLevel', m => ({ name: m[1], level: Number(m[2]) })],
  [/^(.+) rank (\d+) unlocks at level (\d+)$/, 'rankUnlock', m => ({
    name: m[1], rank: Number(m[2]), level: Number(m[3]),
  })],
  [/^Learn (.+) first$/, 'learnFirst', m => ({ name: m[1] })],
  [/^Batch too large \(max (\d+) cells\)$/, 'batchTooLarge', m => ({ max: Number(m[1]) })],
  [/^Already carrying (.+)$/, 'alreadyCarrying', m => ({ item: m[1] })],
  [/^No (.+)$/, 'noGrenade', m => ({ item: m[1] })],
  [/^Choose at most (\d+) ghosts to remove$/, 'chooseAtMostGhosts', m => ({ max: Number(m[1]) })],
  [/^(.+) crossing$/, 'crossing', m => ({ name: m[1] })],
]

export function actionErrorInfo(error) {
  if (typeof error !== 'string') return null
  const code = exact.get(error)
  if (code) return { code, params: {} }
  for (const [pattern, name, params] of patterns) {
    const match = pattern.exec(error)
    if (match) return { code: name, params: params(match) }
  }
  return null
}

function localizeParam(key, value) {
  if (typeof value !== 'string') return value
  if (key !== 'name') return value
  const siteSlugs = {
    Winch: 'winch', Ferry: 'ferry', 'Crank 1': 'crank-1', 'Crank 2': 'crank-2', 'Crank 3': 'crank-3',
    'North barricade': 'north-barricade', 'Camp barricade': 'camp-barricade', 'East barricade': 'east-barricade',
  }
  if (siteSlugs[value]) {
    const localized = content('site', siteSlugs[value], 'name', '')
    if (localized) return localized
  }
  const skills = rules?.loadouts?.skills ?? {}
  for (const [id, skill] of Object.entries(skills)) {
    if (skill.name === value) return content('skill', id, 'name', value)
  }
  for (const [index, tower] of (rules?.towers ?? []).entries()) {
    if (tower.name === value) return content('tower', tower.id ?? index, 'name', value)
  }
  for (const recipe of rules?.wave?.ironwood?.recipes ?? []) {
    if (recipe.name === value) return content('recipe', recipe.id, 'name', value)
  }
  for (const hero of rules?.loadouts?.heroes ?? []) {
    if (hero.name === value) return content('hero', hero.id, 'name', value)
  }
  for (const [id, enemy] of Object.entries(rules?.wave?.enemies ?? {})) {
    if (enemy.name === value) return content('enemy', id, 'name', value)
  }
  if (value === 'Builder') return t('character.builder')
  if (value === 'Rifleman') return t('character.ranger')
  return value
}

export function reasonText(error, fallback = '') {
  if (error == null || error === '') return fallback
  if (typeof error === 'object') {
    if (typeof error.code === 'string') {
      const key = error.code.startsWith('error.') ? error.code : 'error.' + error.code
      const params = {}
      for (const [name, value] of Object.entries(error.params ?? {})) params[name] = localizeParam(name, value)
      return t(key, params, error.error ?? fallback)
    }
    return reasonText(error.error, fallback)
  }
  const info = actionErrorInfo(String(error))
  if (info) {
    const params = {}
    for (const [key, value] of Object.entries(info.params ?? {})) params[key] = localizeParam(key, value)
    return t('error.' + info.code, params, fallback || String(error))
  }
  return fallback || String(error)
}

export function translateServerMessage(message, fallback = '') {
  if (typeof message !== 'string' || !message) return fallback
  return reasonText(message, fallback)
}

export function serverErrorPayload(error) {
  const info = actionErrorInfo(error)
  return info ? { error, ...info } : { error }
}
