import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMoveInState, createGameState, kickPlayerInState, rollDiceInState } from '../game/engine';
import { compareTurnProgression, shouldIgnoreStaleSnapshot } from './syncUtils';

test('stale snapshots behind an in-flight optimistic roll or move are suppressed', () => {
  const initial = createGameState({
    roomCode: 'OPT01',
    targetPlayerCount: 2,
    status: 'playing',
  });

  const afterRoll = rollDiceInState(initial, 6);
  assert.ok(compareTurnProgression(afterRoll, initial) > 0);
  assert.equal(shouldIgnoreStaleSnapshot(initial, afterRoll), true);
  assert.equal(shouldIgnoreStaleSnapshot(afterRoll, afterRoll), false);

  const afterMove = applyMoveInState(afterRoll, afterRoll.validMoves[0].id);
  assert.ok(compareTurnProgression(afterMove, afterRoll) > 0);
  assert.equal(shouldIgnoreStaleSnapshot(afterRoll, afterMove), true);
  assert.equal(shouldIgnoreStaleSnapshot(initial, afterMove), true);
  assert.equal(shouldIgnoreStaleSnapshot(afterMove, afterMove), false);
});

test('roster changes (kick/leave) and match restarts are never suppressed by optimistic guard', () => {
  const initial = createGameState({
    roomCode: 'OPT02',
    targetPlayerCount: 2,
    status: 'playing',
  });
  initial.players[1] = {
    ...initial.players[1],
    id: 'seat-guest',
    name: 'Invitado',
    isBot: false,
  };

  const afterRoll = rollDiceInState(initial, 6);
  const afterMove = {
    ...applyMoveInState(afterRoll, afterRoll.validMoves[0].id),
    turnCount: 3,
  };

  // Kicking a player changes roster -> must NOT be ignored even if turn looks older
  const kicked = kickPlayerInState(initial, 'seat-guest', 'bot-kicked-1')!.state;
  assert.equal(shouldIgnoreStaleSnapshot(kicked, afterMove), false);

  // Explicit match restart resets turnCount=1, diceRollSeq=0, lastMove=null -> must NOT be ignored
  const restarted = createGameState({
    roomCode: 'OPT02',
    targetPlayerCount: 2,
    status: 'playing',
    players: initial.players,
  });
  assert.equal(shouldIgnoreStaleSnapshot(restarted, afterMove), false);
});

test('stale pre-start lobby echoes are suppressed during optimistic start unless roster changed', () => {
  const lobby = createGameState({
    roomCode: 'OPT03',
    targetPlayerCount: 4,
    status: 'lobby',
  });
  const optimisticPlaying = createGameState({
    roomCode: 'OPT03',
    targetPlayerCount: 4,
    status: 'playing',
    players: lobby.players,
  });

  // Same roster lobby echo arriving behind our start write -> ignored
  assert.equal(shouldIgnoreStaleSnapshot(lobby, optimisticPlaying), true);

  // Lobby snapshot with a newly joined human player -> never ignored
  const lobbyWithGuest = {
    ...lobby,
    players: lobby.players.map((p, idx) =>
      idx === 1 ? { ...p, id: 'seat-new-guest', name: 'Ana', isBot: false } : p,
    ),
  };
  assert.equal(shouldIgnoreStaleSnapshot(lobbyWithGuest, optimisticPlaying), false);
});

