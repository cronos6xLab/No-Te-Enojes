import type { GameState } from '../game/types';

function getPhaseRank(phase: GameState['turnPhase']): number {
  switch (phase) {
    case 'waiting_roll':
      return 0;
    case 'rolling':
      return 0;
    case 'choosing_move':
      return 1;
    case 'finished':
      return 2;
    default:
      return 0;
  }
}

export function getRosterSignature(state: GameState): string {
  return state.players.map((p) => `${p.id}:${p.isBot ? 'B' : 'H'}`).join('|');
}

/**
 * Compares two active-match states on their monotonic turn progression tuple:
 *   (turnCount, diceRollSeq, lastMoveSeq, phaseRank)
 * Returns:
 *   < 0 if `a` is strictly older than `b`
 *   = 0 if same progression point
 *   > 0 if `a` is strictly newer than `b`
 */
export function compareTurnProgression(a: GameState, b: GameState): number {
  if (a.turnCount !== b.turnCount) return a.turnCount - b.turnCount;
  if (a.diceRollSeq !== b.diceRollSeq) return a.diceRollSeq - b.diceRollSeq;
  const aMoveSeq = a.lastMove?.seq ?? 0;
  const bMoveSeq = b.lastMove?.seq ?? 0;
  if (aMoveSeq !== bMoveSeq) return aMoveSeq - bMoveSeq;
  return getPhaseRank(a.turnPhase) - getPhaseRank(b.turnPhase);
}

/**
 * While a local optimistic roll/move write is in flight, ignores stale server
 * snapshots that lag behind our optimistic turn state so the board never
 * flickers backwards. Always lets roster changes (kicks/leaves), match restarts
 * (turnCount reset to 1 with lower diceRollSeq), or status changes pass through.
 */
export function shouldIgnoreStaleSnapshot(
  incoming: GameState,
  optimistic: GameState,
): boolean {
  if (optimistic.status !== 'playing' && optimistic.status !== 'finished') {
    return false;
  }
  // Never suppress roster changes (e.g. a player joined, left, or was kicked)
  if (getRosterSignature(incoming) !== getRosterSignature(optimistic)) {
    return false;
  }
  // Suppress lagging pre-start lobby echoes while our lobby->playing start write is in flight
  if (incoming.status === 'lobby' && optimistic.status === 'playing') {
    return true;
  }
  if (incoming.status !== 'playing') return false;
  // Never suppress an explicit host restart back to turn 1 / roll 0 from a later turn
  if (
    incoming.turnCount === 1 &&
    incoming.diceRollSeq === 0 &&
    incoming.lastMove === null &&
    optimistic.turnCount > 1
  ) {
    return false;
  }
  return compareTurnProgression(incoming, optimistic) < 0;
}
