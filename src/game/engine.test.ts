import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assignArmsForPlayers,
  buildBoardLayout,
  getRecommendedArms,
  resolveBoardArms,
} from './boardGeometry';
import {
  applyMoveInState,
  changeLobbySettings,
  chooseBotMove,
  createGameState,
  getDistinctTacticalMoves,
  getPlayerMetaEntryTrackIndex,
  getPlayerStartTrackIndex,
  getTrackLength,
  getValidMoves,
  rollDiceInState,
} from './engine';
import { HOLES_PER_ARM, MARBLES_PER_PLAYER } from './types';

test('board arm count adapts automatically to player count and supports independent override', () => {
  assert.equal(getRecommendedArms(2), 4);
  assert.equal(getRecommendedArms(4), 4);
  assert.equal(getRecommendedArms(5), 5);
  assert.equal(getRecommendedArms(6), 6);
  assert.equal(getRecommendedArms(7), 8);
  assert.equal(getRecommendedArms(8), 8);

  // Independent board override: 3 players can play on a 6-arm or 8-arm board
  assert.equal(resolveBoardArms(3, 6), 6);
  assert.equal(resolveBoardArms(2, 8), 8);
  // Cannot pick a board smaller than player count -> falls back to recommended
  assert.equal(resolveBoardArms(6, 4), 6);

  // Arm symmetry for 2 players on 6-arm board -> opposite arms [0, 3]
  assert.deepEqual(assignArmsForPlayers(2, 6), [0, 3]);
  assert.deepEqual(assignArmsForPlayers(4, 8), [0, 2, 4, 6]);
});

test('board geometry generates 14 track holes per arm (5 outer spaces in front of base) with zero NaN for 4, 5, 6, 8 arms', () => {
  assert.equal(HOLES_PER_ARM, 14);
  for (const arms of [4, 5, 6, 8] as const) {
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

  // Rolling 6 allows exiting base onto Salida (arm*14 + 9)
  const afterSix = rollDiceInState(state, 6);
  assert.equal(afterSix.turnPhase, 'choosing_move');
  assert.equal(afterSix.validMoves.length, MARBLES_PER_PLAYER);
  assert.equal(afterSix.validMoves[0].kind, 'exit_base');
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
});

test('capturing opponent marble returns victim to base and grants bonus turn', () => {
  let state = createGameState({
    roomCode: 'CAP01',
    targetPlayerCount: 2,
    status: 'playing',
  });
  const p1 = state.players[0];
  const p2 = state.players[1];

  // Place p1 marble at track 11 and p2 marble at track 15 (non-start tile)
  state.marbles = state.marbles.map((m) => {
    if (m.id === `${p1.id}-m0`) return { ...m, zone: 'track', index: 11 };
    if (m.id === `${p2.id}-m0`) return { ...m, zone: 'track', index: 15 };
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

test('center shortcut strictly requires standing on an inner corner and rolling 1 to enter, and strictly rolling 1 to exit', () => {
  let state = createGameState({
    roomCode: 'CTR01',
    targetPlayerCount: 4,
    status: 'playing',
  });
  const p1 = state.players[0];

  // 1. Approaching inner corner 14 from track 13 with a roll of 2 MUST NOT allow entering Centro
  state.marbles = state.marbles.map((m) =>
    m.id === `${p1.id}-m0` ? { ...m, zone: 'track', index: 13 } : m,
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

  // 5. Rolling 1 while in Centro allows exiting to home corner (0) first, plus other corners
  const exitMoves = getValidMoves(state, p1.id, 1).filter(
    (m) => m.kind === 'exit_center',
  );
  assert.equal(exitMoves.length, 4, 'Should offer all 4 inner corners on 4-arm board');
  assert.equal(exitMoves[0].toIndex, 0, 'Home inner corner must be listed first');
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
