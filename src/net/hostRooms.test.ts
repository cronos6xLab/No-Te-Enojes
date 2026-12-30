import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../game/engine';
import {
  loadSavedPlayerName,
  reconcileHydratedRooms,
  removeHostRoom,
  savePlayerName,
  syncHostRoomFromState,
  upsertHostRoom,
  type SavedHostRoom,
} from './hostRooms';

test('syncHostRoomFromState tracks multiple rooms created by host (including roomName) and ignores non-host rooms', () => {
  const hostId = 'p_host_1234';
  const guestId = 'p_guest_5678';

  const roomA = createGameState({
    roomCode: 'AAA11',
    roomName: 'Noche en familia',
    targetPlayerCount: 4,
    boardArmsMode: 4,
    status: 'lobby',
  });
  roomA.players[0] = { ...roomA.players[0], id: hostId, isHost: true, isBot: false };

  const roomB = createGameState({
    roomCode: 'BBB22',
    roomName: 'Torneo de primos',
    targetPlayerCount: 6,
    boardArmsMode: 6,
    status: 'playing',
  });
  roomB.players[0] = { ...roomB.players[0], id: hostId, isHost: true, isBot: false };
  roomB.turnCount = 4;

  const otherRoom = createGameState({
    roomCode: 'CCC33',
    targetPlayerCount: 4,
    boardArmsMode: 4,
    status: 'lobby',
  });
  otherRoom.players[0] = { ...otherRoom.players[0], id: guestId, isHost: true, isBot: false };
  otherRoom.players[1] = { ...otherRoom.players[1], id: hostId, isHost: false, isBot: false };

  let saved: SavedHostRoom[] = [];
  saved = syncHostRoomFromState(saved, roomA, hostId, 1000);
  saved = syncHostRoomFromState(saved, roomB, hostId, 2000);
  saved = syncHostRoomFromState(saved, otherRoom, hostId, 3000);

  assert.equal(saved.length, 2);
  assert.equal(saved[0].roomCode, 'BBB22');
  assert.equal(saved[0].roomName, 'Torneo de primos');
  assert.equal(saved[0].status, 'playing');
  assert.equal(saved[0].turnCount, 4);
  assert.equal(saved[1].roomCode, 'AAA11');
  assert.equal(saved[1].roomName, 'Noche en familia');
  assert.equal(saved[1].boardArms, 4);

  // Revisiting Room A updates its metadata & bubbles it to top while preserving original createdAt
  const roomAPlaying = { ...roomA, roomName: 'Revancha', status: 'playing' as const, turnCount: 2 };
  saved = syncHostRoomFromState(saved, roomAPlaying, hostId, 4000);
  assert.equal(saved[0].roomCode, 'AAA11');
  assert.equal(saved[0].roomName, 'Revancha');
  assert.equal(saved[0].createdAt, 1000);
  assert.equal(saved[0].lastVisitedAt, 4000);
  assert.equal(saved[0].status, 'playing');

  // Removing a room deletes only that entry
  saved = removeHostRoom(saved, 'BBB22');
  assert.deepEqual(
    saved.map((r) => r.roomCode),
    ['AAA11'],
  );
});

test('reconcileHydratedRooms updates live status/roomName and prunes deleted or non-host rooms', () => {
  const hostId = 'p_host_9999';
  let list: SavedHostRoom[] = [];
  list = upsertHostRoom(list, {
    roomCode: 'ROOM1',
    roomName: 'Nombre Viejo',
    boardArms: 4,
    targetPlayerCount: 4,
    humanCount: 1,
    status: 'lobby',
    turnCount: 1,
    createdAt: 100,
    lastVisitedAt: 100,
  });
  list = upsertHostRoom(list, {
    roomCode: 'ROOM2',
    boardArms: 6,
    targetPlayerCount: 6,
    humanCount: 1,
    status: 'lobby',
    turnCount: 1,
    createdAt: 200,
    lastVisitedAt: 200,
  });
  list = upsertHostRoom(list, {
    roomCode: 'ROOM3',
    boardArms: 8,
    targetPlayerCount: 8,
    humanCount: 1,
    status: 'lobby',
    turnCount: 1,
    createdAt: 300,
    lastVisitedAt: 300,
  });

  const liveRoom1 = createGameState({
    roomCode: 'ROOM1',
    roomName: 'Casa de la Abuela',
    targetPlayerCount: 4,
    boardArmsMode: 4,
    status: 'playing',
  });
  liveRoom1.players[0] = { ...liveRoom1.players[0], id: hostId, isHost: true, isBot: false };
  liveRoom1.players[1] = { ...liveRoom1.players[1], id: 'p_friend', isHost: false, isBot: false };
  liveRoom1.turnCount = 7;

  const liveRoom3OtherHost = createGameState({
    roomCode: 'ROOM3',
    targetPlayerCount: 8,
    boardArmsMode: 8,
    status: 'lobby',
  });

  const reconciled = reconcileHydratedRooms(
    list,
    {
      ROOM1: { state: liveRoom1, hostUid: hostId },
      ROOM2: null, // Deleted externally
      ROOM3: { state: liveRoom3OtherHost, hostUid: 'p_someone_else' },
    },
    hostId,
  );

  assert.equal(reconciled.length, 1);
  assert.equal(reconciled[0].roomCode, 'ROOM1');
  assert.equal(reconciled[0].roomName, 'Casa de la Abuela');
  assert.equal(reconciled[0].status, 'playing');
  assert.equal(reconciled[0].humanCount, 2);
  assert.equal(reconciled[0].turnCount, 7);
});

test('savePlayerName and loadSavedPlayerName persist and restore cached name cleanly', () => {
  const store = new Map<string, string>();
  const prevWindow = (globalThis as unknown as { window?: unknown }).window;
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    },
  };

  try {
    assert.equal(loadSavedPlayerName('Jugador 1'), 'Jugador 1');
    savePlayerName('  Mateo  ');
    assert.equal(loadSavedPlayerName('Jugador 1'), 'Mateo');
    savePlayerName('NombreMuyLargoDeVeinticincoLetras');
    assert.equal(loadSavedPlayerName('Jugador 1').length, 18);
    savePlayerName('   ');
    assert.equal(loadSavedPlayerName('Jugador 1'), 'Jugador 1');
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as unknown as { window?: unknown }).window;
    } else {
      (globalThis as unknown as { window?: unknown }).window = prevWindow;
    }
  }
});
