import {
  assignArmsForPlayers,
  resolveBoardArms,
} from './boardGeometry';
import type {
  BoardArms,
  BoardFinish,
  GameRulesConfig,
  GameState,
  MarbleColorId,
  MarbleState,
  MoveOption,
  PlayerState,
} from './types';
import {
  COLOR_ORDER,
  HOLES_PER_ARM,
  MARBLES_PER_PLAYER,
  normalizeHexColor,
  sanitizeRoomName,
} from './types';

export const DEFAULT_RULES: GameRulesConfig = {
  centerShortcut: true,
  safeStart: true,
  bonusOnCapture: true,
};

export function getTrackLength(arms: BoardArms): number {
  return arms * HOLES_PER_ARM;
}

export function getPlayerStartTrackIndex(armIndex: number): number {
  // Player's RIGHT outer corner when seated behind their base looking toward center
  return armIndex * HOLES_PER_ARM + 5;
}

export function getPlayerMetaEntryTrackIndex(armIndex: number): number {
  return armIndex * HOLES_PER_ARM + 7;
}

export function getPlayerHomeCornerTrackIndex(
  armIndex: number,
  arms: BoardArms,
): number {
  // Inner corner on the player's LEFT side, feeding directly up their home arm toward Meta
  return ((armIndex + 1) % arms) * HOLES_PER_ARM;
}

export function getTrackIndexAtProgress(
  armIndex: number,
  progress: number,
  arms: BoardArms,
): number {
  const len = getTrackLength(arms);
  const start = getPlayerStartTrackIndex(armIndex);
  return ((start - progress) % len + len) % len;
}

export function getTrackProgress(
  trackIndex: number,
  armIndex: number,
  arms: BoardArms,
): number {
  const len = getTrackLength(arms);
  const start = getPlayerStartTrackIndex(armIndex);
  return ((start - trackIndex) % len + len) % len;
}

export function createInitialPlayers(
  targetPlayerCount: number,
  arms: BoardArms,
  hostName = 'Jugador 1',
  hostId = 'host-local',
  fillWithBots = true,
  hostColor?: MarbleColorId,
  hostCustomHex?: string | null,
): PlayerState[] {
  const count = Math.max(2, Math.min(8, targetPlayerCount));
  const armSlots = assignArmsForPlayers(count, arms);
  const players: PlayerState[] = [];

  const resolvedHostColor = hostColor ?? COLOR_ORDER[0];
  const resolvedHostCustomHex = normalizeHexColor(hostCustomHex);
  const botPalette = COLOR_ORDER.filter((c) => c !== resolvedHostColor);

  for (let i = 0; i < count; i++) {
    const isHost = i === 0;
    players.push({
      id: isHost ? hostId : `bot-${i}`,
      name: isHost ? hostName : `Bot ${i + 1}`,
      color: isHost ? resolvedHostColor : botPalette[i - 1] ?? COLOR_ORDER[i],
      customHex: isHost ? resolvedHostCustomHex : null,
      armIndex: armSlots[i],
      isBot: !isHost && fillWithBots,
      isHost,
      connected: true,
      captures: 0,
      finishedCount: 0,
      finishOrder: null,
    });
  }

  return players;
}

export function createMarblesForPlayers(players: PlayerState[]): MarbleState[] {
  const marbles: MarbleState[] = [];
  for (const player of players) {
    for (let m = 0; m < MARBLES_PER_PLAYER; m++) {
      marbles.push({
        id: `${player.id}-m${m}`,
        playerId: player.id,
        marbleIndex: m,
        zone: 'base',
        index: m,
      });
    }
  }
  return marbles;
}

export function createGameState(options: {
  roomCode: string;
  roomName?: string;
  targetPlayerCount?: number;
  boardArmsMode?: 'auto' | BoardArms;
  boardFinish?: BoardFinish;
  rules?: Partial<GameRulesConfig>;
  players?: PlayerState[];
  status?: 'lobby' | 'playing';
}): GameState {
  const targetPlayerCount = Math.max(2, Math.min(8, options.targetPlayerCount ?? 4));
  const boardArmsMode = options.boardArmsMode ?? 'auto';
  const boardArms = resolveBoardArms(targetPlayerCount, boardArmsMode);
  const players =
    options.players ??
    createInitialPlayers(targetPlayerCount, boardArms, 'Tú', 'local-p1', true);

  const syncedPlayers = syncPlayerArms(players, boardArms);
  const marbles = createMarblesForPlayers(syncedPlayers);
  const status = options.status ?? 'lobby';
  const firstPlayer = syncedPlayers[0];

  return {
    roomCode: options.roomCode,
    roomName: sanitizeRoomName(options.roomName),
    status,
    targetPlayerCount,
    boardArmsMode,
    boardArms,
    boardFinish: options.boardFinish ?? 'birch',
    rules: { ...DEFAULT_RULES, ...options.rules },
    players: syncedPlayers,
    marbles,
    currentPlayerIndex: 0,
    turnPhase: 'waiting_roll',
    diceValue: 6,
    diceRollSeq: 0,
    consecutiveSixes: 0,
    validMoves: [],
    lastMove: null,
    winnerId: null,
    turnCount: 1,
    statusMessage:
      status === 'playing' && firstPlayer
        ? `Turno de ${firstPlayer.name}`
        : 'Esperando jugadores en la sala',
  };
}

export function syncPlayerArms(
  players: PlayerState[],
  arms: BoardArms,
): PlayerState[] {
  const slots = assignArmsForPlayers(players.length, arms);
  return players.map((p, idx) => ({
    ...p,
    armIndex: slots[idx] ?? idx,
  }));
}

export function getFreeBaseIndex(
  marbles: MarbleState[],
  playerId: string,
): number {
  const occupied = new Set(
    marbles
      .filter((m) => m.playerId === playerId && m.zone === 'base')
      .map((m) => m.index),
  );
  for (let i = 0; i < MARBLES_PER_PLAYER; i++) {
    if (!occupied.has(i)) return i;
  }
  return 0;
}

export function findMarbleAt(
  marbles: MarbleState[],
  zone: 'track' | 'center' | 'meta',
  index: number,
  playerIdForMeta?: string,
): MarbleState | undefined {
  return marbles.find((m) => {
    if (m.zone !== zone || m.index !== index) return false;
    if (zone === 'meta' && playerIdForMeta && m.playerId !== playerIdForMeta) {
      return false;
    }
    return true;
  });
}

export function isProtectedOnStart(
  state: GameState,
  marble: MarbleState,
): boolean {
  if (!state.rules.safeStart) return false;
  if (marble.zone !== 'track') return false;
  const owner = state.players.find((p) => p.id === marble.playerId);
  if (!owner) return false;
  return marble.index === getPlayerStartTrackIndex(owner.armIndex);
}

/**
 * Computes every legal move for the active player given a rolled die value (1..6).
 * Rules:
 *  - Base exit: roll 1 or 6 places marble on player's right-side Salida (arm*14 + 5),
 *    unless own marble occupies Salida (can capture enemy if safeStart allows).
 *  - Track advance: to the player's right (counter-clockwise around perimeter); turns
 *    into own Meta lane after passing outer-center Meta entrance (progress = trackLen - 2).
 *    A marble may NEVER jump over or land on another marble of its own color (on the
 *    track, entering Meta, or inside Meta). Exact count required in Meta.
 *  - Center shortcut (when enabled):
 *      * Enter Centro: ONLY when the marble is already standing on an Inner Corner
 *        (idx % 14 === 0) AND the player rolls exactly 1.
 *      * Exit Centro: ONLY when rolling 1 — exits to your own home arm's Inner Corner
 *        (or any other unoccupied/capturable Inner Corner).
 */
export function getValidMoves(
  state: GameState,
  playerId: string,
  diceValue: number,
): MoveOption[] {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) return [];

  const trackLen = getTrackLength(state.boardArms);
  const startIdx = getPlayerStartTrackIndex(player.armIndex);
  const playerMarbles = state.marbles.filter((m) => m.playerId === playerId);

  const moves: MoveOption[] = [];

  for (const marble of playerMarbles) {
    // 1. Marble in Base -> Exit with 1 or 6
    if (marble.zone === 'base') {
      if (diceValue === 1 || diceValue === 6) {
        const occupant = findMarbleAt(state.marbles, 'track', startIdx);
        if (!occupant || occupant.playerId !== playerId) {
          const canCapture =
            occupant != null && !isProtectedOnStart(state, occupant);
          if (!occupant || canCapture) {
            moves.push({
              id: `${marble.id}->exit`,
              marbleId: marble.id,
              fromZone: 'base',
              fromIndex: marble.index,
              toZone: 'track',
              toIndex: startIdx,
              path: [{ zone: 'track', index: startIdx }],
              kind: 'exit_base',
              capturesMarbleId: occupant ? occupant.id : null,
              capturesPlayerId: occupant ? occupant.playerId : null,
            });
          }
        }
      }
      continue;
    }

    // 2. Marble in Centro -> Exit ONLY with 1!
    // Lists player's own home inner corner first, then all other inner corners.
    if (marble.zone === 'center') {
      if (diceValue === 1) {
        for (let offset = 0; offset < state.boardArms; offset++) {
          const targetArm = (player.armIndex + offset) % state.boardArms;
          const cornerIdx = getPlayerHomeCornerTrackIndex(
            targetArm,
            state.boardArms,
          );
          const occupant = findMarbleAt(state.marbles, 'track', cornerIdx);
          if (!occupant || occupant.playerId !== playerId) {
            const blockedBySafe =
              occupant != null && isProtectedOnStart(state, occupant);
            if (!blockedBySafe) {
              moves.push({
                id: `${marble.id}->exit-center-${cornerIdx}`,
                marbleId: marble.id,
                fromZone: 'center',
                fromIndex: 0,
                toZone: 'track',
                toIndex: cornerIdx,
                path: [{ zone: 'track', index: cornerIdx }],
                kind: 'exit_center',
                capturesMarbleId: occupant ? occupant.id : null,
                capturesPlayerId: occupant ? occupant.playerId : null,
              });
            }
          }
        }
      }
      continue;
    }

    // 3. Marble inside Meta -> Exact move deeper into Meta (cannot leap own marbles)
    if (marble.zone === 'meta') {
      const targetMeta = marble.index + diceValue;
      if (targetMeta < MARBLES_PER_PLAYER) {
        let blocked = false;
        const path: Array<{ zone: 'meta'; index: number }> = [];
        for (let step = marble.index + 1; step <= targetMeta; step++) {
          if (findMarbleAt(state.marbles, 'meta', step, playerId)) {
            blocked = true;
            break;
          }
          path.push({ zone: 'meta', index: step });
        }
        if (!blocked) {
          moves.push({
            id: `${marble.id}->meta-${targetMeta}`,
            marbleId: marble.id,
            fromZone: 'meta',
            fromIndex: marble.index,
            toZone: 'meta',
            toIndex: targetMeta,
            path,
            kind: 'enter_meta',
            capturesMarbleId: null,
            capturesPlayerId: null,
          });
        }
      }
      continue;
    }

    // 4. Marble on Perimeter Track
    if (marble.zone === 'track') {
      const progress = getTrackProgress(marble.index, player.armIndex, state.boardArms);
      const targetProgress = progress + diceValue;

      // 4A. Standard track / Meta entry move
      // Outer-center Meta entrance (+7) is at progress = trackLen - 2 (since Salida is +5 and travel is rightward / -1).
      const metaEntryProgress = trackLen - 2;
      if (targetProgress <= metaEntryProgress) {
        let blockedByOwn = false;
        const path: Array<{ zone: 'track'; index: number }> = [];
        for (let s = 1; s <= diceValue; s++) {
          const stepTrack = getTrackIndexAtProgress(
            player.armIndex,
            progress + s,
            state.boardArms,
          );
          const stepOccupant = findMarbleAt(state.marbles, 'track', stepTrack);
          // Cannot jump over or land on a marble of your own color
          if (stepOccupant?.playerId === playerId) {
            blockedByOwn = true;
            break;
          }
          path.push({ zone: 'track', index: stepTrack });
        }

        const targetTrack = getTrackIndexAtProgress(
          player.armIndex,
          targetProgress,
          state.boardArms,
        );
        const occupant = findMarbleAt(state.marbles, 'track', targetTrack);
        const enemyProtected =
          occupant != null &&
          occupant.playerId !== playerId &&
          isProtectedOnStart(state, occupant);

        if (!blockedByOwn && !enemyProtected) {
          moves.push({
            id: `${marble.id}->track-${targetTrack}`,
            marbleId: marble.id,
            fromZone: 'track',
            fromIndex: marble.index,
            toZone: 'track',
            toIndex: targetTrack,
            path,
            kind: 'advance',
            capturesMarbleId: occupant ? occupant.id : null,
            capturesPlayerId: occupant ? occupant.playerId : null,
          });
        }
      } else {
        // Turns directly into player's Meta lane from outer-center Meta entrance!
        const metaIndex = targetProgress - (metaEntryProgress + 1); // 0..4
        if (metaIndex >= 0 && metaIndex < MARBLES_PER_PLAYER) {
          let blocked = false;
          const path: Array<{ zone: 'track' | 'meta'; index: number }> = [];
          for (let p = progress + 1; p <= metaEntryProgress; p++) {
            const stepTrack = getTrackIndexAtProgress(
              player.armIndex,
              p,
              state.boardArms,
            );
            const stepOccupant = findMarbleAt(state.marbles, 'track', stepTrack);
            if (stepOccupant?.playerId === playerId) {
              blocked = true;
              break;
            }
            path.push({ zone: 'track', index: stepTrack });
          }
          if (!blocked) {
            for (let m = 0; m <= metaIndex; m++) {
              if (findMarbleAt(state.marbles, 'meta', m, playerId)) {
                blocked = true;
                break;
              }
              path.push({ zone: 'meta', index: m });
            }
          }
          if (!blocked) {
            moves.push({
              id: `${marble.id}->meta-${metaIndex}`,
              marbleId: marble.id,
              fromZone: 'track',
              fromIndex: marble.index,
              toZone: 'meta',
              toIndex: metaIndex,
              path,
              kind: 'enter_meta',
              capturesMarbleId: null,
              capturesPlayerId: null,
            });
          }
        }
      }

      // 4B. Center Shortcut Entry:
      // ONLY allowed when the marble is ALREADY standing on an Inner Corner
      // (marble.index % HOLES_PER_ARM === 0) AND the player rolls exactly 1.
      if (
        state.rules.centerShortcut &&
        diceValue === 1 &&
        marble.index % HOLES_PER_ARM === 0
      ) {
        const centerOccupant = findMarbleAt(state.marbles, 'center', 0);
        if (!centerOccupant || centerOccupant.playerId !== playerId) {
          moves.push({
            id: `${marble.id}->center`,
            marbleId: marble.id,
            fromZone: 'track',
            fromIndex: marble.index,
            toZone: 'center',
            toIndex: 0,
            path: [{ zone: 'center', index: 0 }],
            kind: 'enter_center',
            capturesMarbleId: centerOccupant ? centerOccupant.id : null,
            capturesPlayerId: centerOccupant ? centerOccupant.playerId : null,
          });
        }
      }
    }
  }

  return moves;
}

/**
 * Returns tactically distinct move options for HUD/keyboard presentation:
 * collapses identical base-exit moves (which all land on the same Salida tile)
 * into a single representative choice while preserving every distinct marble
 * move on the board and every multi-destination branch for a focused marble.
 */
export function getDistinctTacticalMoves(
  validMoves: MoveOption[],
  selectedMarbleId: string | null = null,
): MoveOption[] {
  if (selectedMarbleId) {
    const forMarble = validMoves.filter((m) => m.marbleId === selectedMarbleId);
    if (forMarble.length > 0) return forMarble;
  }

  const result: MoveOption[] = [];
  let seenBaseExit = false;
  for (const mv of validMoves) {
    if (mv.kind === 'exit_base') {
      if (seenBaseExit) continue;
      seenBaseExit = true;
    }
    result.push(mv);
  }
  return result;
}

export function rollDiceInState(
  state: GameState,
  forcedRoll?: number,
): GameState {
  if (state.status !== 'playing' || state.turnPhase !== 'waiting_roll') {
    return state;
  }

  const currentPlayer = state.players[state.currentPlayerIndex];
  if (!currentPlayer) return state;

  const value =
    forcedRoll !== undefined
      ? Math.max(1, Math.min(6, Math.round(forcedRoll)))
      : Math.floor(Math.random() * 6) + 1;

  const validMoves = getValidMoves(state, currentPlayer.id, value);
  const nextSixes = value === 6 ? state.consecutiveSixes + 1 : 0;

  // Anti-frustration rule: 3 consecutive 6s passes turn gracefully
  if (nextSixes >= 3) {
    const nextIdx = getNextActivePlayerIndex(state, state.currentPlayerIndex);
    const nextPlayer = state.players[nextIdx];
    return {
      ...state,
      diceValue: value,
      diceRollSeq: state.diceRollSeq + 1,
      consecutiveSixes: 0,
      validMoves: [],
      currentPlayerIndex: nextIdx,
      turnPhase: 'waiting_roll',
      turnCount: state.turnCount + 1,
      statusMessage: `${currentPlayer.name} sacó tres 6 seguidos · Turno de ${nextPlayer.name}`,
    };
  }

  // No valid moves -> pass turn (unless rolled 6? If rolled 6 and truly no move possible, pass turn)
  if (validMoves.length === 0) {
    const nextIdx = getNextActivePlayerIndex(state, state.currentPlayerIndex);
    const nextPlayer = state.players[nextIdx];
    return {
      ...state,
      diceValue: value,
      diceRollSeq: state.diceRollSeq + 1,
      consecutiveSixes: 0,
      validMoves: [],
      currentPlayerIndex: nextIdx,
      turnPhase: 'waiting_roll',
      turnCount: state.turnCount + 1,
      statusMessage: `${currentPlayer.name} sacó ${value} sin jugada · Turno de ${nextPlayer.name}`,
    };
  }

  const distinctOptionCount = getDistinctTacticalMoves(validMoves).length;
  return {
    ...state,
    diceValue: value,
    diceRollSeq: state.diceRollSeq + 1,
    consecutiveSixes: nextSixes,
    validMoves,
    turnPhase: 'choosing_move',
    statusMessage:
      distinctOptionCount > 1
        ? `${currentPlayer.name} sacó ${value} · ${distinctOptionCount} jugadas posibles`
        : `${currentPlayer.name} sacó ${value} · Elige tu jugada`,
  };
}

export function applyMoveInState(
  state: GameState,
  moveId: string,
): GameState {
  if (state.status !== 'playing' || state.turnPhase !== 'choosing_move') {
    return state;
  }

  const move = state.validMoves.find((m) => m.id === moveId);
  if (!move) return state;

  const currentPlayer = state.players[state.currentPlayerIndex];
  if (!currentPlayer) return state;

  let capturedInfo: NonNullable<GameState['lastMove']>['capturedMarble'] = null;

  const nextMarbles = state.marbles.map((m) => ({ ...m }));

  // Handle capture first so base slot allocation sees current state
  if (move.capturesMarbleId) {
    const victim = nextMarbles.find((m) => m.id === move.capturesMarbleId);
    if (victim) {
      const freeBase = getFreeBaseIndex(nextMarbles, victim.playerId);
      capturedInfo = {
        marbleId: victim.id,
        playerId: victim.playerId,
        fromZone: victim.zone,
        fromIndex: victim.index,
        toBaseIndex: freeBase,
      };
      victim.zone = 'base';
      victim.index = freeBase;
    }
  }

  // Move active marble
  const movedMarble = nextMarbles.find((m) => m.id === move.marbleId);
  if (movedMarble) {
    movedMarble.zone = move.toZone;
    movedMarble.index = move.toIndex;
  }

  // Update player stats
  const nextPlayers = state.players.map((p) => {
    const finishedCount = nextMarbles.filter(
      (m) => m.playerId === p.id && m.zone === 'meta',
    ).length;
    const captures =
      p.id === currentPlayer.id && capturedInfo ? p.captures + 1 : p.captures;
    return {
      ...p,
      finishedCount,
      captures,
    };
  });

  // Check victory
  const updatedCurrent = nextPlayers[state.currentPlayerIndex];
  const won = updatedCurrent.finishedCount >= MARBLES_PER_PLAYER;
  if (won) {
    updatedCurrent.finishOrder = 1;
  }

  const seq = (state.lastMove?.seq ?? 0) + 1;
  const rolledSix = state.diceValue === 6;
  const captureBonus = Boolean(capturedInfo && state.rules.bonusOnCapture);
  const grantedExtraTurn = !won && (rolledSix || captureBonus);

  let reason = `${currentPlayer.name} movió su canica`;
  if (won) {
    reason = `¡${currentPlayer.name} ganó la partida!`;
  } else if (capturedInfo) {
    const victimPlayer = state.players.find(
      (p) => p.id === capturedInfo?.playerId,
    );
    reason = captureBonus
      ? `¡${currentPlayer.name} comió a ${victimPlayer?.name ?? 'rival'}! Turno extra`
      : `¡${currentPlayer.name} comió a ${victimPlayer?.name ?? 'rival'}!`;
  } else if (move.kind === 'enter_center') {
    reason = `${currentPlayer.name} tomó el atajo al Centro`;
  } else if (move.kind === 'exit_center') {
    reason = `${currentPlayer.name} salió del Centro hacia su meta`;
  } else if (move.kind === 'enter_meta') {
    reason = `${currentPlayer.name} metió canica a Meta`;
  } else if (rolledSix) {
    reason = `${currentPlayer.name} sacó 6 · Tira de nuevo`;
  }

  const nextPlayerIdx = won
    ? state.currentPlayerIndex
    : grantedExtraTurn
      ? state.currentPlayerIndex
      : getNextActivePlayerIndex(state, state.currentPlayerIndex);

  const nextPlayer = nextPlayers[nextPlayerIdx];

  return {
    ...state,
    status: won ? 'finished' : 'playing',
    players: nextPlayers,
    marbles: nextMarbles,
    currentPlayerIndex: nextPlayerIdx,
    turnPhase: won ? 'finished' : 'waiting_roll',
    consecutiveSixes: grantedExtraTurn && rolledSix ? state.consecutiveSixes : 0,
    validMoves: [],
    winnerId: won ? currentPlayer.id : null,
    turnCount: grantedExtraTurn ? state.turnCount : state.turnCount + 1,
    lastMove: {
      seq,
      playerId: currentPlayer.id,
      playerColor: currentPlayer.color,
      playerCustomHex: currentPlayer.customHex ?? null,
      diceValue: state.diceValue,
      move,
      capturedMarble: capturedInfo,
      grantedExtraTurn,
      reason,
    },
    statusMessage: won
      ? `¡${currentPlayer.name} ganó la partida!`
      : grantedExtraTurn
        ? reason
        : `${reason} · Turno de ${nextPlayer.name}`,
  };
}

function getNextActivePlayerIndex(state: GameState, currentIdx: number): number {
  const n = state.players.length;
  if (n === 0) return 0;
  return (currentIdx + 1) % n;
}

/**
 * Smart heuristic Bot AI for single-player practice or filling open online seats.
 */
export function chooseBotMove(state: GameState): MoveOption | null {
  if (state.validMoves.length === 0) return null;
  if (state.validMoves.length === 1) return state.validMoves[0];

  const player = state.players[state.currentPlayerIndex];
  if (!player) return state.validMoves[0];
  const trackLen = getTrackLength(state.boardArms);

  let best = state.validMoves[0];
  let bestScore = -Infinity;

  for (const move of state.validMoves) {
    let score = 0;

    // Capturing an opponent is huge!
    if (move.capturesMarbleId) score += 120;

    // Entering Meta is top priority
    if (move.kind === 'enter_meta') {
      score += 95 + move.toIndex * 6;
    }

    // Exiting Center right into home arm is massive value; avoid going backwards unless capturing
    if (move.kind === 'exit_center') {
      const homeCornerIdx = getPlayerHomeCornerTrackIndex(
        player.armIndex,
        state.boardArms,
      );
      if (move.toIndex === homeCornerIdx) {
        score += 115;
      } else if (move.capturesMarbleId) {
        score += 45;
      } else {
        score -= 15;
      }
    }

    // Entering Center early/mid-lap saves massive distance
    if (move.kind === 'enter_center') {
      const currentProgress = getTrackProgress(
        move.fromIndex,
        player.armIndex,
        state.boardArms,
      );
      // Only take shortcut if it actually saves distance (earlier than 60% of lap)
      if (currentProgress < trackLen * 0.65) {
        score += 90;
      } else {
        score -= 25;
      }
    }

    // Exiting base gets more marbles in play
    if (move.kind === 'exit_base') score += 75;

    // Advancing a marble further along the track
    if (move.kind === 'advance') {
      const progress = getTrackProgress(
        move.toIndex,
        player.armIndex,
        state.boardArms,
      );
      score += 20 + (progress / trackLen) * 50;
      // Slight bonus for landing on an inner corner shortcut tile
      if (move.toIndex % HOLES_PER_ARM === 0 && progress < trackLen * 0.65) {
        score += 18;
      }
    }

    // Tiny deterministic tiebreaker
    score += (move.toIndex % 7) * 0.1;

    if (score > bestScore) {
      bestScore = score;
      best = move;
    }
  }

  return best;
}

export function changeLobbySettings(
  state: GameState,
  patch: {
    roomName?: string;
    targetPlayerCount?: number;
    boardArmsMode?: 'auto' | BoardArms;
    boardFinish?: BoardFinish;
    rules?: Partial<GameRulesConfig>;
  },
): GameState {
  if (state.status !== 'lobby') return state;

  const roomName =
    patch.roomName !== undefined
      ? sanitizeRoomName(patch.roomName)
      : sanitizeRoomName(state.roomName);

  const targetPlayerCount =
    patch.targetPlayerCount !== undefined
      ? Math.max(2, Math.min(8, patch.targetPlayerCount))
      : state.targetPlayerCount;

  const boardArmsMode = patch.boardArmsMode ?? state.boardArmsMode;
  const boardArms = resolveBoardArms(targetPlayerCount, boardArmsMode);
  const boardFinish = patch.boardFinish ?? state.boardFinish;
  const rules = patch.rules ? { ...state.rules, ...patch.rules } : state.rules;

  // Adjust player roster cleanly: keep human players first, add/remove bots to match targetPlayerCount
  const humans = state.players.filter((p) => !p.isBot);
  const effectiveTarget = Math.max(targetPlayerCount, humans.length);
  const effectiveArms = resolveBoardArms(effectiveTarget, boardArmsMode);

  let nextPlayers = [...state.players];
  if (nextPlayers.length > effectiveTarget) {
    // Drop bots from the end first
    while (nextPlayers.length > effectiveTarget) {
      const lastBotIdx = [...nextPlayers]
        .reverse()
        .findIndex((p) => p.isBot);
      if (lastBotIdx === -1) break;
      const realIdx = nextPlayers.length - 1 - lastBotIdx;
      nextPlayers.splice(realIdx, 1);
    }
  } else if (nextPlayers.length < effectiveTarget) {
    const usedColors = new Set(nextPlayers.map((p) => p.color));
    while (nextPlayers.length < effectiveTarget) {
      const nextColor: MarbleColorId =
        COLOR_ORDER.find((c) => !usedColors.has(c)) ?? COLOR_ORDER[0];
      usedColors.add(nextColor);
      const botNum = nextPlayers.length + 1;
      nextPlayers.push({
        id: `bot-${Date.now()}-${botNum}-${Math.random().toString(36).slice(2, 5)}`,
        name: `Bot ${botNum}`,
        color: nextColor,
        armIndex: 0,
        isBot: true,
        isHost: false,
        connected: true,
        captures: 0,
        finishedCount: 0,
        finishOrder: null,
      });
    }
  }

  nextPlayers = syncPlayerArms(nextPlayers, effectiveArms);
  const marbles = createMarblesForPlayers(nextPlayers);

  return {
    ...state,
    roomName,
    targetPlayerCount: effectiveTarget,
    boardArmsMode,
    boardArms: effectiveArms,
    boardFinish,
    rules,
    players: nextPlayers,
    marbles,
  };
}

export interface KickPlayerResult {
  state: GameState;
  kickedPlayer: PlayerState;
  replacementBotId: string;
}

/**
 * Replaces a non-host human player with a Bot in either Lobby or active Playing state.
 * Preserves marble positions & IDs mid-game so pending validMoves remain valid and the
 * host's Bot scheduler can seamlessly take over if the kicked player was on turn.
 */
export function kickPlayerInState(
  state: GameState,
  targetPlayerId: string,
  replacementBotIdOverride?: string,
): KickPlayerResult | null {
  if (state.status !== 'lobby' && state.status !== 'playing') return null;

  const targetIdx = state.players.findIndex((p) => p.id === targetPlayerId);
  if (targetIdx === -1) return null;

  const target = state.players[targetIdx];
  if (target.isHost || target.isBot) return null;

  const replacementBotId =
    replacementBotIdOverride ??
    `bot-kicked-${targetPlayerId.slice(0, 8)}-${Math.random().toString(36).slice(2, 6)}`;

  const nextPlayers = state.players.map((p, idx) =>
    idx === targetIdx
      ? {
          ...p,
          id: replacementBotId,
          name: `Bot ${idx + 1}`,
          isBot: true,
          isHost: false,
          connected: true,
          formerPlayerId: state.status === 'playing' ? p.id : null,
          formerPlayerName: state.status === 'playing' ? p.name : null,
        }
      : p,
  );

  const nextMarbles =
    state.status === 'lobby'
      ? createMarblesForPlayers(nextPlayers)
      : state.marbles.map((m) =>
          m.playerId === targetPlayerId
            ? { ...m, playerId: replacementBotId }
            : m,
        );

  const nextValidMoves =
    state.status === 'playing'
      ? state.validMoves.map((mv) =>
          mv.capturesPlayerId === targetPlayerId
            ? { ...mv, capturesPlayerId: replacementBotId }
            : mv,
        )
      : state.validMoves;

  const statusMessage =
    state.status === 'playing'
      ? `${target.name} fue expulsado · Bot tomó su lugar`
      : `${target.name} fue expulsado de la sala`;

  return {
    state: {
      ...state,
      players: nextPlayers,
      marbles: nextMarbles,
      validMoves: nextValidMoves,
      statusMessage,
    },
    kickedPlayer: target,
    replacementBotId,
  };
}

export interface ReclaimSeatResult {
  state: GameState;
  seatIndex: number;
  reclaimedOwnSeat: boolean;
  replacedBotId: string;
}

/**
 * Allows a player who left or disconnected mid-game (or a newcomer joining an open Bot slot)
 * to enter an active 'playing' match using the room code, seamlessly reclaiming their exact
 * marbles and turn state without disturbing the rest of the board.
 *
 * Seat priority:
 * 1. Exact formerPlayerId match (same device/browser returning)
 * 2. Case-insensitive formerPlayerName match (player returning from another browser/phone)
 * 3. First available Bot seat
 */
export function reclaimSeatInPlayingState(
  state: GameState,
  playerId: string,
  playerName: string,
): ReclaimSeatResult | null {
  if (state.status !== 'playing') return null;

  const cleanName = playerName.trim().slice(0, 18) || 'Invitado';
  const normalizedTarget = cleanName.toLowerCase();

  let seatIndex = state.players.findIndex(
    (p) => p.isBot && p.formerPlayerId === playerId,
  );
  let reclaimedOwnSeat = seatIndex >= 0;

  if (seatIndex === -1) {
    seatIndex = state.players.findIndex(
      (p) =>
        p.isBot &&
        typeof p.formerPlayerName === 'string' &&
        p.formerPlayerName.trim().toLowerCase() === normalizedTarget,
    );
    reclaimedOwnSeat = seatIndex >= 0;
  }

  if (seatIndex === -1) {
    seatIndex = state.players.findIndex((p) => p.isBot);
    reclaimedOwnSeat = false;
  }

  if (seatIndex === -1) return null;

  const targetSeat = state.players[seatIndex];
  const replacedBotId = targetSeat.id;

  const nextPlayers = state.players.map((p, idx) =>
    idx === seatIndex
      ? {
          ...p,
          id: playerId,
          name: cleanName,
          isBot: false,
          connected: true,
          formerPlayerId: null,
          formerPlayerName: null,
        }
      : p,
  );

  const nextMarbles = state.marbles.map((m) =>
    m.playerId === replacedBotId ? { ...m, playerId } : m,
  );

  const nextValidMoves = state.validMoves.map((mv) =>
    mv.capturesPlayerId === replacedBotId
      ? { ...mv, capturesPlayerId: playerId }
      : mv,
  );

  const statusMessage = reclaimedOwnSeat
    ? `${cleanName} volvió a la partida`
    : `${cleanName} se unió a la partida`;

  return {
    state: {
      ...state,
      players: nextPlayers,
      marbles: nextMarbles,
      validMoves: nextValidMoves,
      statusMessage,
    },
    seatIndex,
    reclaimedOwnSeat,
    replacedBotId,
  };
}

