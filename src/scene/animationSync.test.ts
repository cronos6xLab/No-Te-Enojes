import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMoveInState, createGameState, rollDiceInState } from '../game/engine';
import type { BoardArms } from '../game/types';
import {
  computeAnimationEvents,
  createInitialAnimationTracker,
} from './animationSync';

test('dice and marble animations fire across 4B, 5B, 6B, and 8B boards even after previous matches had higher sequence numbers', () => {
  let tracker = createInitialAnimationTracker();

  // Play an initial 4B match up to a high diceRollSeq and lastMoveSeq
  let state4 = createGameState({
    roomCode: 'LOCAL',
    targetPlayerCount: 4,
    boardArmsMode: 4,
    status: 'playing',
  });
  tracker = computeAnimationEvents(tracker, state4).nextTracker;

  state4 = { ...rollDiceInState(state4, 6), diceRollSeq: 18 };
  const r1 = computeAnimationEvents(tracker, state4);
  assert.ok(r1.triggerDiceRoll);
  assert.equal(r1.triggerDiceRoll?.value, 6);
  tracker = r1.nextTracker;

  state4 = applyMoveInState(state4, state4.validMoves[0].id);
  state4 = {
    ...state4,
    lastMove: state4.lastMove ? { ...state4.lastMove, seq: 14 } : null,
  };
  const m1 = computeAnimationEvents(tracker, state4);
  assert.ok(m1.triggerMove);
  tracker = m1.nextTracker;

  // Now switch sequentially to 5B, 6B, and 8B fresh matches (diceRollSeq starts at 0 -> 1!)
  for (const arms of [5, 6, 8] as BoardArms[]) {
    const fresh = createGameState({
      roomCode: `RM${arms}B1`,
      targetPlayerCount: arms === 5 ? 5 : 4,
      boardArmsMode: arms,
      status: 'playing',
    });
    const initRes = computeAnimationEvents(tracker, fresh);
    assert.equal(initRes.resetAnimations, true);
    assert.equal(initRes.triggerDiceRoll, null);
    assert.equal(initRes.triggerMove, null);
    tracker = initRes.nextTracker;

    // Roll 6 on the new board -> MUST trigger dice animation!
    const rolled = rollDiceInState(fresh, 6);
    const rollRes = computeAnimationEvents(tracker, rolled);
    assert.ok(
      rollRes.triggerDiceRoll,
      `Dice animation must fire on ${arms}B board`,
    );
    assert.equal(rollRes.triggerDiceRoll?.value, 6);
    tracker = rollRes.nextTracker;

    // Move marble on the new board -> MUST trigger marble hop animation!
    const moved = applyMoveInState(rolled, rolled.validMoves[0].id);
    const moveRes = computeAnimationEvents(tracker, moved);
    assert.ok(
      moveRes.triggerMove,
      `Marble hop animation must fire on ${arms}B board`,
    );
    tracker = moveRes.nextTracker;
  }
});

test('restarting the same room resets counters and fires roll #1 & move #1 animations cleanly', () => {
  let tracker = createInitialAnimationTracker();

  let state = createGameState({
    roomCode: 'SAME1',
    targetPlayerCount: 4,
    boardArmsMode: 6,
    status: 'playing',
  });
  tracker = computeAnimationEvents(tracker, state).nextTracker;

  // Advance to high counters
  state = { ...rollDiceInState(state, 6), diceRollSeq: 12 };
  tracker = computeAnimationEvents(tracker, state).nextTracker;
  state = applyMoveInState(state, state.validMoves[0].id);
  tracker = computeAnimationEvents(tracker, state).nextTracker;

  // Host clicks Reiniciar partida -> counters reset to 0 in same room & same 6B board
  const restarted = createGameState({
    roomCode: 'SAME1',
    targetPlayerCount: 4,
    boardArmsMode: 6,
    status: 'playing',
    players: state.players,
  });
  const restartRes = computeAnimationEvents(tracker, restarted);
  assert.equal(restartRes.resetAnimations, true);
  tracker = restartRes.nextTracker;

  // Roll #1 after restart -> MUST animate!
  const rolled1 = rollDiceInState(restarted, 1);
  const rollRes = computeAnimationEvents(tracker, rolled1);
  assert.ok(rollRes.triggerDiceRoll);
  assert.equal(rollRes.triggerDiceRoll?.value, 1);
  tracker = rollRes.nextTracker;

  // Move #1 after restart -> MUST animate!
  const moved1 = applyMoveInState(rolled1, rolled1.validMoves[0].id);
  const moveRes = computeAnimationEvents(tracker, moved1);
  assert.ok(moveRes.triggerMove);
});

test('when a player rolls a non-moving number and turn passes immediately, die animation keeps the roller color and arm', () => {
  let tracker = createInitialAnimationTracker();

  const initial = createGameState({
    roomCode: 'PASS1',
    targetPlayerCount: 4,
    boardArmsMode: 4,
    status: 'playing',
  });
  tracker = computeAnimationEvents(tracker, initial).nextTracker;

  const p0 = initial.players[0];
  // Rolling 3 with all marbles in base immediately passes turn to player 1
  const afterPassRoll = rollDiceInState(initial, 3);
  assert.equal(afterPassRoll.currentPlayerIndex, 1);

  const res = computeAnimationEvents(tracker, afterPassRoll);
  assert.ok(res.triggerDiceRoll);
  assert.equal(res.triggerDiceRoll?.value, 3);
  assert.equal(res.triggerDiceRoll?.rollerColor, p0.color);
  assert.equal(res.triggerDiceRoll?.rollerArmIndex, p0.armIndex);
});
