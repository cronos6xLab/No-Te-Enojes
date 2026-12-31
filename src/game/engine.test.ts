import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assignArmsForPlayers,
  buildBoardLayout,
  getAllowedBoardArms,
  getRecommendedArms,
  resolveBoardArms,
} from './boardGeometry';
import {
  applyMoveInState,
  changeLobbySettings,
  chooseBotMove,
  createGameState,
  createInitialPlayers,
  getDistinctTacticalMoves,
  getPlayerHomeCornerTrackIndex,
  getPlayerMetaEntryTrackIndex,
  getPlayerStartTrackIndex,
  getTrackLength,
  getValidMoves,
  kickPlayerInState,
  reclaimSeatInPlayingState,
  rollDiceInState,
} from './engine';
import {
  BOARD_FINISH_OPTIONS,
  COLOR_ORDER,
  createCustomPaletteEntry,
  getCaptureVfxStyle,
  getPlayerColorKey,
  HOLES_PER_ARM,
  MARBLE_PALETTE,
  MARBLES_PER_PLAYER,
  normalizeHexColor,
  resolvePlayerPalette,
  sanitizeRoomName,
} from './types';
import { CaptureVfxManager } from '../scene/captureVfx';

test('board arm count adapts automatically to player count and supports independent override including 3B triangular board', () => {
  assert.equal(getRecommendedArms(2), 4);
  assert.equal(getRecommendedArms(3), 3);
  assert.equal(getRecommendedArms(4), 4);
  assert.equal(getRecommendedArms(5), 5);
  assert.equal(getRecommendedArms(6), 6);
  assert.equal(getRecommendedArms(7), 8);
  assert.equal(getRecommendedArms(8), 8);

  assert.deepEqual(getAllowedBoardArms(2), [3, 4, 5, 6, 8]);
  assert.deepEqual(getAllowedBoardArms(3), [3, 4, 5, 6, 8]);
  assert.deepEqual(getAllowedBoardArms(4), [4, 5, 6, 8]);

  // Independent board override: 2 players can pick triangular 3-arm board; 3 players can play on 6-arm or 8-arm
  assert.equal(resolveBoardArms(2, 3), 3);
  assert.equal(resolveBoardArms(3, 6), 6);
  assert.equal(resolveBoardArms(2, 8), 8);
  // Cannot pick a board smaller than player count -> falls back to recommended
  assert.equal(resolveBoardArms(4, 3), 4);
  assert.equal(resolveBoardArms(6, 4), 6);

  // Arm symmetry for 2 players on 6-arm board -> opposite arms [0, 3]
  assert.deepEqual(assignArmsForPlayers(2, 6), [0, 3]);
  assert.deepEqual(assignArmsForPlayers(3, 3), [0, 1, 2]);
  assert.deepEqual(assignArmsForPlayers(4, 8), [0, 2, 4, 6]);
});

test('board geometry generates 14 track holes per arm (5 outer spaces in front of base) with zero NaN and hub clearance for 3, 4, 5, 6, 8 arms', () => {
  assert.equal(HOLES_PER_ARM, 14);
  for (const arms of [3, 4, 5, 6, 8] as const) {
    const layout = buildBoardLayout(arms);
    assert.equal(layout.track.length, arms * 14);
    assert.equal(layout.base.length, arms);
    assert.equal(layout.meta.length, arms);
    assert.equal(layout.shortcutTrackIndices.length, arms);
    for (const pt of layout.track) {
      assert.equal(Number.isFinite(pt.x), true);
      assert.equal(Number.isFinite(pt.z), true);
    }
    // Verify the 5 outer track holes (5..9) align directly in front of the 5 base holes (0..4) on arm 0
    for (let c = 0; c < 5; c++) {
      const outerHole = layout.track[5 + c];
      const baseHole = layout.base[0][c];
      assert.ok(
        Math.abs(outerHole.x - baseHole.x) < 1e-6,
        `Outer track hole ${c} should align laterally with base hole ${c}`,
      );
    }
    // Verify deepest Meta hole keeps generous clearance from Centro hole (center medallion)
    const deepestMeta = layout.meta[0][MARBLES_PER_PLAYER - 1];
    const distFromCenter = Math.hypot(deepestMeta.x, deepestMeta.z);
    assert.ok(
      distFromCenter > layout.dims.holeRadius * 3.5,
      `Deepest Meta hole on ${arms}B must stay well clear of Centro hole`,
    );
  }
});

test('exiting base requires rolling 1 or 6 and grants extra turn on 6', () => {
  const state = createGameState({
    roomCode: 'TEST1',
    targetPlayerCount: 4,
    status: 'playing',
  });
  const p1 = state.players[0];

  // Rolling 3 with all marbles in base yields no valid moves -> advances turn
  const afterThree = rollDiceInState(state, 3);
  assert.equal(afterThree.currentPlayerIndex, 1);
  assert.equal(afterThree.validMoves.length, 0);

  // Rolling 6 allows exiting base onto right-side Salida (arm*14 + 5)
  const afterSix = rollDiceInState(state, 6);
  assert.equal(afterSix.turnPhase, 'choosing_move');
  assert.equal(afterSix.validMoves.length, MARBLES_PER_PLAYER);
  assert.equal(afterSix.validMoves[0].kind, 'exit_base');
  assert.equal(afterSix.validMoves[0].toIndex, armStart(p1.armIndex));
  assert.equal(afterSix.validMoves[0].toIndex, getPlayerStartTrackIndex(p1.armIndex));
  // Distinct tactical moves collapse identical base exits into 1 clean choice
  assert.equal(getDistinctTacticalMoves(afterSix.validMoves).length, 1);

  const moved = applyMoveInState(afterSix, afterSix.validMoves[0].id);
  // Extra turn granted on 6!
  assert.equal(moved.currentPlayerIndex, 0);
  assert.equal(moved.turnPhase, 'waiting_roll');
  const marble = moved.marbles.find((m) => m.id === afterSix.validMoves[0].marbleId)!;
  assert.equal(marble.zone, 'track');
  assert.equal(marble.index, getPlayerStartTrackIndex(p1.armIndex));

  // Advancing from Salida moves to the player's right (5 -> 4 -> 3 -> 2 -> 1 -> 0 -> 55)
  const afterRollSix = rollDiceInState(moved, 6);
  const advanceMove = afterRollSix.validMoves.find(
    (m) => m.marbleId === marble.id && m.kind === 'advance',
  );
  assert.ok(advanceMove, 'Expected rightward advance from Salida');
  assert.equal(advanceMove.toIndex, 55);
  assert.deepEqual(
    advanceMove.path.map((p) => p.index),
    [4, 3, 2, 1, 0, 55],
  );
});

function armStart(armIndex: number): number {
  return armIndex * HOLES_PER_ARM + 5;
}

test('capturing opponent marble returns victim to base and grants bonus turn', () => {
  let state = createGameState({
    roomCode: 'CAP01',
    targetPlayerCount: 2,
    status: 'playing',
  });
  const p1 = state.players[0];
  const p2 = state.players[1];

  // Advancing rightward (-1): place p1 at track 25 and p2 at track 21 (non-start tile)
  state.marbles = state.marbles.map((m) => {
    if (m.id === `${p1.id}-m0`) return { ...m, zone: 'track', index: 25 };
    if (m.id === `${p2.id}-m0`) return { ...m, zone: 'track', index: 21 };
    return m;
  });

  state = rollDiceInState(state, 4);
  const captureMove = state.validMoves.find((m) => m.capturesMarbleId === `${p2.id}-m0`);
  assert.ok(captureMove, 'Expected capture move to be available');

  const afterCapture = applyMoveInState(state, captureMove.id);
  const victim = afterCapture.marbles.find((m) => m.id === `${p2.id}-m0`)!;
  assert.equal(victim.zone, 'base');
  assert.equal(afterCapture.players[0].captures, 1);
  // Bonus turn on capture enabled by default
  assert.equal(afterCapture.currentPlayerIndex, 0);
});

test('cannot jump over or land on own-color marbles on track or when entering Meta, while jumping rivals stays legal', () => {
  const state = createGameState({
    roomCode: 'BLK01',
    targetPlayerCount: 2,
    status: 'playing',
  });
  const p1 = state.players[0];
  const p2 = state.players[1];

  // Put p1-m0 at 5 (Salida), p1-m1 at 3 (two steps right), and p2-m0 at 2 (rival)
  state.marbles = state.marbles.map((m) => {
    if (m.id === `${p1.id}-m0`) return { ...m, zone: 'track', index: 5 };
    if (m.id === `${p1.id}-m1`) return { ...m, zone: 'track', index: 3 };
    if (m.id === `${p2.id}-m0`) return { ...m, zone: 'track', index: 2 };
    return m;
  });

  // p1-m0 rolling 4 would jump over own marble p1-m1 at index 3 -> MUST BE BLOCKED!
  const moves4 = getValidMoves(state, p1.id, 4);
  assert.equal(
    moves4.some((m) => m.marbleId === `${p1.id}-m0`),
    false,
    'Must NOT jump over own marble on the track',
  );
  // p1-m1 rolling 4 jumps over rival p2-m0 at index 2 -> MUST BE ALLOWED (3 -> 2 -> 1 -> 0 -> 55)
  const m1JumpRival = moves4.find((m) => m.marbleId === `${p1.id}-m1`);
  assert.ok(m1JumpRival, 'Jumping over a rival marble should remain legal');
  assert.equal(m1JumpRival.toIndex, 55);

  // p1-m0 rolling 2 would land on own marble p1-m1 at index 3 -> MUST BE BLOCKED!
  const moves2 = getValidMoves(state, p1.id, 2);
  assert.equal(
    moves2.some((m) => m.marbleId === `${p1.id}-m0`),
    false,
    'Must NOT land on own marble',
  );

  // p1-m0 rolling 1 moves cleanly to index 4 (before own marble at 3)
  const moves1 = getValidMoves(state, p1.id, 1);
  assert.ok(
    moves1.some((m) => m.marbleId === `${p1.id}-m0` && m.toIndex === 4),
    'Advancing to an empty space before own marble should be allowed',
  );

  // Entering Meta: put p1-m0 at 9 and own p1-m1 blocking Meta entrance at 7 -> rolling 4 cannot jump over p1-m1 into Meta!
  state.marbles = state.marbles.map((m) => {
    if (m.id === `${p1.id}-m0`) return { ...m, zone: 'track', index: 9 };
    if (m.id === `${p1.id}-m1`) return { ...m, zone: 'track', index: 7 };
    return m;
  });
  const metaBlockedMoves = getValidMoves(state, p1.id, 4);
  assert.equal(
    metaBlockedMoves.some((m) => m.marbleId === `${p1.id}-m0`),
    false,
    'Must NOT jump over own marble on track when entering Meta',
  );
});

test('center shortcut strictly requires standing on an inner corner and rolling 1 to enter, and strictly rolling 1 to exit', () => {
  let state = createGameState({
    roomCode: 'CTR01',
    targetPlayerCount: 4,
    status: 'playing',
  });
  const p1 = state.players[0];

  // 1. Approaching inner corner 14 from track 15 (moving rightward) with a roll of 2 MUST NOT allow entering Centro
  state.marbles = state.marbles.map((m) =>
    m.id === `${p1.id}-m0` ? { ...m, zone: 'track', index: 15 } : m,
  );
  const approachingMoves = getValidMoves(state, p1.id, 2);
  assert.equal(
    approachingMoves.some((m) => m.kind === 'enter_center'),
    false,
    'Must not enter Centro while passing a corner with a roll > 1',
  );

  // 2. Standing ON inner corner 14 and rolling 2 MUST NOT allow entering Centro
  state.marbles = state.marbles.map((m) =>
    m.id === `${p1.id}-m0` ? { ...m, zone: 'track', index: 14 } : m,
  );
  const roll2OnCorner = getValidMoves(state, p1.id, 2);
  assert.equal(
    roll2OnCorner.some((m) => m.kind === 'enter_center'),
    false,
    'Must not enter Centro from corner with roll 2',
  );

  // 3. Standing ON inner corner 14 and rolling 1 offers BOTH advancing along track AND entering Centro!
  const roll1OnCorner = getValidMoves(state, p1.id, 1);
  const enterCenter = roll1OnCorner.find((m) => m.kind === 'enter_center');
  const advanceFromCorner = roll1OnCorner.find(
    (m) => m.marbleId === `${p1.id}-m0` && m.kind === 'advance',
  );
  assert.ok(enterCenter, 'Should offer entering Centro when on inner corner with roll 1');
  assert.ok(advanceFromCorner, 'Should also offer normal 1-step advance along track');
  assert.equal(advanceFromCorner.toIndex, 13, 'Advancing rightward from corner 14 moves to 13');

  state = rollDiceInState(state, 1);
  state = applyMoveInState(state, enterCenter.id);
  const inCenter = state.marbles.find((m) => m.id === `${p1.id}-m0`)!;
  assert.equal(inCenter.zone, 'center');

  // 4. Rolling 6 while in Centro MUST NOT allow exiting Centro
  const roll6InCenter = getValidMoves(state, p1.id, 6);
  assert.equal(
    roll6InCenter.some((m) => m.kind === 'exit_center'),
    false,
    'Must NOT exit Centro with 6 (only with 1)',
  );

  // 5. Rolling 1 while in Centro allows exiting to home corner (14 for arm 0 on 4-arm board) first, plus other corners
  const exitMoves = getValidMoves(state, p1.id, 1).filter(
    (m) => m.kind === 'exit_center',
  );
  assert.equal(exitMoves.length, 4, 'Should offer all 4 inner corners on 4-arm board');
  assert.equal(
    exitMoves[0].toIndex,
    getPlayerHomeCornerTrackIndex(p1.armIndex, state.boardArms),
    'Home inner corner must be listed first',
  );
  assert.equal(exitMoves[0].toIndex, 14);
});

test('exact Meta entry triggers victory on 5th marble', () => {
  let state = createGameState({
    roomCode: 'WIN01',
    targetPlayerCount: 2,
    status: 'playing',
  });
  const p1 = state.players[0];
  const metaEntry = getPlayerMetaEntryTrackIndex(p1.armIndex);

  // Put 4 marbles already in meta[1..4], and 5th marble right at metaEntry
  state.marbles = state.marbles.map((m) => {
    if (m.playerId !== p1.id) return m;
    if (m.marbleIndex === 0) return { ...m, zone: 'track', index: metaEntry };
    return { ...m, zone: 'meta', index: m.marbleIndex };
  });

  // Roll 1 enters meta[0] and wins!
  state = rollDiceInState(state, 1);
  assert.equal(state.validMoves.length, 1);
  const finished = applyMoveInState(state, state.validMoves[0].id);
  assert.equal(finished.status, 'finished');
  assert.equal(finished.winnerId, p1.id);
  assert.equal(finished.players[0].finishedCount, MARBLES_PER_PLAYER);
});

test('lobby settings change updates board arms and player count cleanly', () => {
  let lobby = createGameState({ roomCode: 'LOB01', targetPlayerCount: 4, status: 'lobby' });
  assert.equal(lobby.boardArms, 4);

  lobby = changeLobbySettings(lobby, { targetPlayerCount: 6 });
  assert.equal(lobby.boardArms, 6);
  assert.equal(lobby.players.length, 6);

  // Choose 8-arm board independently for 3 players
  lobby = changeLobbySettings(lobby, { targetPlayerCount: 3, boardArmsMode: 8 });
  assert.equal(lobby.players.length, 3);
  assert.equal(lobby.boardArms, 8);
  assert.equal(getTrackLength(lobby.boardArms), 112);

  // Bot move selector always returns a valid move when available
  const playing = rollDiceInState({ ...lobby, status: 'playing' }, 6);
  const pick = chooseBotMove(playing);
  assert.ok(pick);
});

test('kicking a non-host human replaces them with a Bot in lobby and mid-game without stalling turns', () => {
  const lobby = createGameState({
    roomCode: 'KICK1',
    targetPlayerCount: 4,
    status: 'lobby',
  });
  // Seat a second human player ("Primo") in slot 1
  lobby.players[1] = {
    ...lobby.players[1],
    id: 'seat-primo',
    name: 'Primo',
    isBot: false,
    isHost: false,
  };
  lobby.marbles = lobby.marbles.map((m) =>
    m.playerId === 'bot-1' ? { ...m, playerId: 'seat-primo' } : m,
  );

  // Guardrails: cannot kick host or an existing bot
  assert.equal(kickPlayerInState(lobby, lobby.players[0].id), null);
  assert.equal(kickPlayerInState(lobby, lobby.players[2].id), null);

  // Kick Primo in Lobby -> slot becomes Bot, host can now shrink room down to 2 players
  const kickedLobby = kickPlayerInState(lobby, 'seat-primo', 'bot-kicked-primo');
  assert.ok(kickedLobby);
  assert.equal(kickedLobby.state.players[1].isBot, true);
  assert.equal(kickedLobby.state.players[1].id, 'bot-kicked-primo');
  assert.match(kickedLobby.state.statusMessage, /Primo fue expulsado/);
  const shrunk = changeLobbySettings(kickedLobby.state, { targetPlayerCount: 2 });
  assert.equal(shrunk.players.length, 2);

  // Mid-game kick WHILE it is Primo's turn in choosing_move phase!
  let activeMatch = createGameState({
    roomCode: 'KICK2',
    targetPlayerCount: 2,
    status: 'playing',
  });
  activeMatch.players[1] = {
    ...activeMatch.players[1],
    id: 'seat-primo',
    name: 'Primo',
    isBot: false,
    isHost: false,
  };
  activeMatch.marbles = activeMatch.marbles.map((m) =>
    m.playerId === 'bot-1'
      ? { ...m, id: `seat-primo-m${m.marbleIndex}`, playerId: 'seat-primo' }
      : m,
  );
  // Advance to Primo's turn and roll a 6 so Primo is stuck in choosing_move
  activeMatch = { ...activeMatch, currentPlayerIndex: 1 };
  activeMatch = rollDiceInState(activeMatch, 6);
  assert.equal(activeMatch.turnPhase, 'choosing_move');
  assert.equal(activeMatch.validMoves.length, MARBLES_PER_PLAYER);

  const kickedMidTurn = kickPlayerInState(
    activeMatch,
    'seat-primo',
    'bot-kicked-mid',
  );
  assert.ok(kickedMidTurn);
  assert.equal(kickedMidTurn.state.players[1].isBot, true);
  assert.equal(kickedMidTurn.state.players[1].id, 'bot-kicked-mid');
  // Replacement bot can immediately pick and apply the pending move cleanly!
  const botPick = chooseBotMove(kickedMidTurn.state);
  assert.ok(botPick);
  const afterBotMove = applyMoveInState(kickedMidTurn.state, botPick.id);
  assert.equal(afterBotMove.turnPhase, 'waiting_roll');
  const movedMarble = afterBotMove.marbles.find((m) => m.id === botPick.marbleId)!;
  assert.equal(movedMarble.playerId, 'bot-kicked-mid');
  assert.equal(movedMarble.zone, 'track');
});

test('3-arm triangular board plays full turn, center shortcut with 3 corners, and Meta entry cleanly', () => {
  let state = createGameState({
    roomCode: 'TRI03',
    targetPlayerCount: 3,
    boardArmsMode: 'auto',
    boardFinish: 'emerald',
    status: 'playing',
  });
  assert.equal(state.boardArms, 3);
  assert.equal(getTrackLength(state.boardArms), 42);
  assert.equal(state.players.length, 3);

  const p1 = state.players[0];
  // Exit base on 6 -> lands at 5, extra turn granted
  state = rollDiceInState(state, 6);
  const exitMove = state.validMoves.find((m) => m.kind === 'exit_base')!;
  state = applyMoveInState(state, exitMove.id);
  assert.equal(state.currentPlayerIndex, 0);

  // Move 6 steps rightward from 5 -> wraps 42-hole track cleanly onto 41!
  state = rollDiceInState(state, 6);
  const wrapAdvance = state.validMoves.find((m) => m.kind === 'advance')!;
  assert.equal(wrapAdvance.toIndex, 41);

  // Place marble in Centro -> rolling 1 offers all 3 inner corners (14, 28, 0) with home corner 14 first
  state = {
    ...state,
    turnPhase: 'waiting_roll',
    marbles: state.marbles.map((m) =>
      m.id === `${p1.id}-m0` ? { ...m, zone: 'center', index: 0 } : m,
    ),
  };
  const centerExits = getValidMoves(state, p1.id, 1).filter(
    (m) => m.kind === 'exit_center',
  );
  assert.equal(centerExits.length, 3);
  assert.equal(centerExits[0].toIndex, 14);
});

test('expanded 14 marble colors, 7 board finishes, and custom hex palette contrast work cleanly', () => {
  assert.equal(COLOR_ORDER.length, 14);
  assert.equal(Object.keys(MARBLE_PALETTE).length, 14);
  assert.equal(BOARD_FINISH_OPTIONS.length, 7);

  assert.equal(normalizeHexColor(' #ff2a85 '), '#FF2A85');
  assert.equal(normalizeHexColor('00c896'), '#00C896');
  assert.equal(normalizeHexColor('not-a-hex'), null);

  const darkCustom = createCustomPaletteEntry('#1E1B4B');
  assert.equal(darkCustom.hex, '#1E1B4B');
  assert.equal(darkCustom.pipHex, '#FFFFFF');
  assert.equal(darkCustom.textOnColor, '#FFFFFF');

  const lightCustom = createCustomPaletteEntry('#FDE047');
  assert.equal(lightCustom.hex, '#FDE047');
  assert.equal(lightCustom.pipHex, '#1C1917');
  assert.equal(lightCustom.textOnColor, '#1C1917');

  const players = createInitialPlayers(3, 3, 'Ana', 'seat-1', true, 'turquoise', '#FF2A85');
  assert.equal(players[0].color, 'turquoise');
  assert.equal(players[0].customHex, '#FF2A85');
  assert.equal(resolvePlayerPalette(players[0]).hex, '#FF2A85');
  assert.equal(getPlayerColorKey(players[0]), 'custom:#FF2A85');
  assert.notEqual(players[1].color, 'turquoise');
});

test('roomName is sanitized and updated cleanly through createGameState and changeLobbySettings', () => {
  assert.equal(sanitizeRoomName('  Noche   en   familia  '), 'Noche en familia');
  assert.equal(sanitizeRoomName('A'.repeat(50)).length, 28);

  let lobby = createGameState({
    roomCode: 'NAM01',
    roomName: '  Mesa   Familiar  ',
    targetPlayerCount: 4,
    status: 'lobby',
  });
  assert.equal(lobby.roomName, 'Mesa Familiar');

  lobby = changeLobbySettings(lobby, { roomName: 'Torneo de Domingo' });
  assert.equal(lobby.roomName, 'Torneo de Domingo');

  // Changing unrelated setting preserves roomName
  lobby = changeLobbySettings(lobby, { boardFinish: 'walnut' });
  assert.equal(lobby.roomName, 'Torneo de Domingo');
});

test('each main marble color has a distinct capture animation style and CaptureVfxManager spawns and disposes cleanly', () => {
  assert.equal(getCaptureVfxStyle('yellow'), 'lightning');
  assert.equal(getCaptureVfxStyle('red'), 'flame');
  assert.equal(getCaptureVfxStyle('blue'), 'tidal');
  assert.equal(getCaptureVfxStyle('green'), 'vine');
  assert.equal(getCaptureVfxStyle('purple'), 'void');
  assert.equal(getCaptureVfxStyle('orange'), 'solar');
  assert.equal(getCaptureVfxStyle('turquoise'), 'frost');
  assert.equal(getCaptureVfxStyle('pink'), 'nova');
  assert.equal(getCaptureVfxStyle('white'), 'celestial');
  assert.equal(getCaptureVfxStyle('black'), 'eclipse');
  // Custom hex colors get a custom-tinted lightning strike
  assert.equal(getCaptureVfxStyle('red', '#00FFAA'), 'lightning');

  // Verify CaptureVfxManager can spawn, step to completion, and clean up every color cleanly
  const mgr = new CaptureVfxManager(false);
  for (const color of COLOR_ORDER) {
    mgr.spawn(1.5, 0.5, -2.0, color, null, 1.0);
  }
  mgr.spawn(0, 0.5, 0, 'red', '#FF00CC', 1.0);
  assert.equal(mgr.group.children.length, COLOR_ORDER.length + 1);

  assert.equal(mgr.update(0.25), true);
  assert.equal(mgr.update(0.8), false);
  assert.equal(mgr.group.children.length, 0);
  mgr.dispose();
});

test('players who leave or are replaced mid-game can rejoin and reclaim their exact seat, marbles, and turn with the room code', () => {
  let state = createGameState({
    roomCode: 'REJ01',
    targetPlayerCount: 4,
    status: 'playing',
  });
  // Seat two human players: Host (slot 0) and Sofia (slot 1), plus two bots (slots 2 & 3)
  state.players[1] = {
    ...state.players[1],
    id: 'seat-sofia',
    name: 'Sofia',
    isBot: false,
    isHost: false,
  };
  state.marbles = state.marbles.map((m) =>
    m.playerId === 'bot-1'
      ? { ...m, id: `sofia-m${m.marbleIndex}`, playerId: 'seat-sofia' }
      : m,
  );
  // Advance one of Sofia's marbles onto the track so we verify exact marble state survives leave -> rejoin
  state.marbles = state.marbles.map((m) =>
    m.id === 'sofia-m0' ? { ...m, zone: 'track', index: 22 } : m,
  );

  // 1. Sofia leaves / is replaced by a Bot mid-game -> formerPlayerId & formerPlayerName preserved
  const kicked = kickPlayerInState(state, 'seat-sofia', 'bot-left-sofia');
  assert.ok(kicked);
  assert.equal(kicked.state.players[1].isBot, true);
  assert.equal(kicked.state.players[1].formerPlayerId, 'seat-sofia');
  assert.equal(kicked.state.players[1].formerPlayerName, 'Sofia');

  // 2. Sofia rejoins from the SAME browser (matching formerPlayerId) -> reclaims exact slot 1 & marble on track[22]
  const sameDevice = reclaimSeatInPlayingState(kicked.state, 'seat-sofia', 'Sofia');
  assert.ok(sameDevice);
  assert.equal(sameDevice.seatIndex, 1);
  assert.equal(sameDevice.reclaimedOwnSeat, true);
  assert.equal(sameDevice.state.players[1].id, 'seat-sofia');
  assert.equal(sameDevice.state.players[1].isBot, false);
  assert.equal(sameDevice.state.players[1].color, state.players[1].color);
  const reclaimedMarble = sameDevice.state.marbles.find((m) => m.id === 'sofia-m0')!;
  assert.equal(reclaimedMarble.playerId, 'seat-sofia');
  assert.equal(reclaimedMarble.zone, 'track');
  assert.equal(reclaimedMarble.index, 22);
  assert.match(sameDevice.state.statusMessage, /Sofia volvió a la partida/);

  // 3. Sofia switches to another browser/phone (new seat ID) but enters her name "sofia" -> still reclaims slot 1!
  const newDevice = reclaimSeatInPlayingState(kicked.state, 'seat-sofia-phone', '  sofia  ');
  assert.ok(newDevice);
  assert.equal(newDevice.seatIndex, 1);
  assert.equal(newDevice.reclaimedOwnSeat, true);
  assert.equal(newDevice.state.players[1].id, 'seat-sofia-phone');
  assert.equal(
    newDevice.state.marbles.filter((m) => m.playerId === 'seat-sofia-phone').length,
    MARBLES_PER_PLAYER,
  );

  // 4. Another family member ("Luis") enters the code while Bot slots remain -> takes over an available Bot seat
  const luisJoin = reclaimSeatInPlayingState(sameDevice.state, 'seat-luis', 'Luis');
  assert.ok(luisJoin);
  assert.equal(luisJoin.seatIndex, 2);
  assert.equal(luisJoin.reclaimedOwnSeat, false);
  assert.equal(luisJoin.state.players[2].isBot, false);
  assert.match(luisJoin.state.statusMessage, /Luis se unió a la partida/);

  // 5. Fill the last Bot slot -> subsequent rejoin returns null (match is full)
  const fourthJoin = reclaimSeatInPlayingState(luisJoin.state, 'seat-elena', 'Elena');
  assert.ok(fourthJoin);
  assert.equal(reclaimSeatInPlayingState(fourthJoin.state, 'seat-extra', 'Extra'), null);
});


