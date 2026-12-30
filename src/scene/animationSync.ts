import type { GameState, MarbleColorId } from '../game/types';

export interface AnimationTrackerState {
  initialized: boolean;
  sessionKey: string;
  lastStatus: GameState['status'];
  lastDiceSeq: number;
  lastMoveSeq: number;
  lastActivePlayerId: string | null;
  lastActiveColor: MarbleColorId;
  lastActiveCustomHex: string | null;
  lastActiveArmIndex: number;
}

export interface DiceRollAnimationTrigger {
  value: number;
  rollerColor: MarbleColorId;
  rollerCustomHex: string | null;
  rollerArmIndex: number;
  seq: number;
}

export interface AnimationSyncResult {
  nextTracker: AnimationTrackerState;
  resetAnimations: boolean;
  triggerDiceRoll: DiceRollAnimationTrigger | null;
  triggerMove: GameState['lastMove'];
}

export function createInitialAnimationTracker(): AnimationTrackerState {
  return {
    initialized: false,
    sessionKey: '',
    lastStatus: 'lobby',
    lastDiceSeq: 0,
    lastMoveSeq: 0,
    lastActivePlayerId: null,
    lastActiveColor: 'red',
    lastActiveCustomHex: null,
    lastActiveArmIndex: 0,
  };
}

function makeSessionKey(state: GameState): string {
  return `${state.roomCode}|${state.boardArms}`;
}

/**
 * Pure, deterministic animation trigger resolver shared across all board sizes
 * (4B, 5B, 6B, 8B), local quick play, restarts, and remote online multiplayer snapshots.
 *
 * Prevents stuck sequence counters (`lastDiceSeq` / `lastMoveSeq`) from suppressing
 * 3D dice tosses and marble hop animations after switching boards, changing rooms,
 * starting a new match, or restarting an active match.
 */
export function computeAnimationEvents(
  tracker: AnimationTrackerState,
  state: GameState,
): AnimationSyncResult {
  const sessionKey = makeSessionKey(state);
  const currentMoveSeq = state.lastMove?.seq ?? 0;
  const activePlayer = state.players[state.currentPlayerIndex] ?? state.players[0];
  const activeColor: MarbleColorId = activePlayer?.color ?? 'red';
  const activeCustomHex: string | null = activePlayer?.customHex ?? null;
  const activeArmIndex = activePlayer?.armIndex ?? 0;

  const baseNextTracker = (): AnimationTrackerState => ({
    initialized: true,
    sessionKey,
    lastStatus: state.status,
    lastDiceSeq: state.diceRollSeq,
    lastMoveSeq: currentMoveSeq,
    lastActivePlayerId: activePlayer?.id ?? null,
    lastActiveColor: activeColor,
    lastActiveCustomHex: activeCustomHex,
    lastActiveArmIndex: activeArmIndex,
  });

  // First sync on mount: establish baseline without playing historical animations
  if (!tracker.initialized) {
    return {
      nextTracker: baseNextTracker(),
      resetAnimations: false,
      triggerDiceRoll: null,
      triggerMove: null,
    };
  }

  // Switched rooms, switched board geometry (4B/5B/6B/8B), or returned to Lobby:
  // always clear any in-flight animations and re-baseline counters so roll #1 & move #1 fire!
  const sessionChanged = sessionKey !== tracker.sessionKey;
  const enteredLobby = state.status === 'lobby';
  const startedFreshFromLobby =
    tracker.lastStatus === 'lobby' && state.status === 'playing';

  if (sessionChanged || enteredLobby) {
    return {
      nextTracker: baseNextTracker(),
      resetAnimations: true,
      triggerDiceRoll: null,
      triggerMove: null,
    };
  }

  // Active match restarted (same room & boardArms, counters reset backwards)
  const diceResetBackwards = state.diceRollSeq < tracker.lastDiceSeq;
  const moveResetBackwards = currentMoveSeq < tracker.lastMoveSeq;
  const restarted = diceResetBackwards || moveResetBackwards;

  const effectiveLastDiceSeq =
    startedFreshFromLobby || restarted ? 0 : tracker.lastDiceSeq;
  const effectiveLastMoveSeq =
    startedFreshFromLobby || restarted ? 0 : tracker.lastMoveSeq;

  let triggerDiceRoll: DiceRollAnimationTrigger | null = null;
  if (state.status !== 'lobby' && state.diceRollSeq > effectiveLastDiceSeq) {
    // If turn already passed after a roll with 0 legal moves (or three 6s),
    // attribute the 3D die color & wedge to the player who actually rolled it.
    const turnPassedOnRoll =
      state.turnPhase === 'waiting_roll' &&
      tracker.lastActivePlayerId !== null &&
      activePlayer?.id !== tracker.lastActivePlayerId;

    const rollerPlayer = turnPassedOnRoll
      ? state.players.find((p) => p.id === tracker.lastActivePlayerId)
      : activePlayer;

    triggerDiceRoll = {
      value: state.diceValue,
      rollerColor: rollerPlayer?.color ?? tracker.lastActiveColor ?? activeColor,
      rollerCustomHex:
        rollerPlayer !== undefined
          ? (rollerPlayer.customHex ?? null)
          : tracker.lastActiveCustomHex,
      rollerArmIndex:
        rollerPlayer?.armIndex ?? tracker.lastActiveArmIndex ?? activeArmIndex,
      seq: state.diceRollSeq,
    };
  }

  let triggerMove: GameState['lastMove'] = null;
  if (
    state.status !== 'lobby' &&
    state.lastMove &&
    state.lastMove.seq > effectiveLastMoveSeq
  ) {
    triggerMove = state.lastMove;
  }

  return {
    nextTracker: baseNextTracker(),
    resetAnimations: startedFreshFromLobby || restarted,
    triggerDiceRoll,
    triggerMove,
  };
}
