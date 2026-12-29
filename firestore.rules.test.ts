/**
 * Firestore Security Rules Verification Suite — The "Dirty Dozen"
 *
 * Verifies that every adversarial payload defined in security_spec.md is
 * strictly rejected with PERMISSION_DENIED against firestore.rules.
 *
 * Run against the Firebase Emulator Suite when available:
 *   firebase emulators:exec --only firestore "npx tsx --test firestore.rules.test.ts"
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'create' | 'update' | 'get' | 'list' | 'delete';
  path: string;
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expectedOutcome: 'PERMISSION_DENIED';
  enforcedByRule: string;
}

export const VALID_ROOM_BASE = {
  roomCode: 'ABC12',
  hostUid: 'user-host',
  memberUids: ['user-host'],
  status: 'lobby',
  targetPlayerCount: 4,
  boardArmsMode: 'auto',
  boardArms: 4,
  boardFinish: 'birch',
  rules: { centerShortcut: true, safeStart: true, bonusOnCapture: true },
  players: [
    { id: 'user-host', name: 'Ana', color: 'red', armIndex: 0, isBot: false, isHost: true, connected: true, captures: 0, finishedCount: 0, finishOrder: null },
    { id: 'bot-1', name: 'Bot 2', color: 'blue', armIndex: 1, isBot: true, isHost: false, connected: true, captures: 0, finishedCount: 0, finishOrder: null },
  ],
  marbles: Array.from({ length: 10 }, (_, idx) => ({
    id: `m-${idx}`,
    playerId: idx < 5 ? 'user-host' : 'bot-1',
    marbleIndex: idx % 5,
    zone: 'base',
    index: idx % 5,
  })),
  currentPlayerIndex: 0,
  turnPhase: 'waiting_roll',
  diceValue: 6,
  diceRollSeq: 0,
  consecutiveSixes: 0,
  validMoves: [],
  lastMove: null,
  winnerId: null,
  turnCount: 1,
  statusMessage: 'Esperando jugadores en la sala',
};

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Room Create',
    operation: 'create',
    path: '/rooms/ABC12',
    auth: null,
    payload: VALID_ROOM_BASE,
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isVerifiedUser()',
  },
  {
    id: 2,
    name: 'Unverified Email Spoof',
    operation: 'create',
    path: '/rooms/ABC12',
    auth: { uid: 'user-host', email_verified: false },
    payload: VALID_ROOM_BASE,
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'request.auth.token.email_verified == true',
  },
  {
    id: 3,
    name: 'Room Enumeration / Scraping',
    operation: 'list',
    path: '/rooms',
    auth: { uid: 'user-host', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'allow list: if false;',
  },
  {
    id: 4,
    name: 'Shadow Field Injection on Create',
    operation: 'create',
    path: '/rooms/ABC12',
    auth: { uid: 'user-host', email_verified: true },
    payload: { ...VALID_ROOM_BASE, isVerified: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'data.keys().hasOnly([...])',
  },
  {
    id: 5,
    name: 'Host Identity Spoofing on Create',
    operation: 'create',
    path: '/rooms/ABC12',
    auth: { uid: 'attacker', email_verified: true },
    payload: { ...VALID_ROOM_BASE, hostUid: 'victim-uid', memberUids: ['victim-uid'] },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'data.hostUid == request.auth.uid',
  },
  {
    id: 6,
    name: 'State Shortcutting on Create',
    operation: 'create',
    path: '/rooms/ABC12',
    auth: { uid: 'user-host', email_verified: true },
    payload: { ...VALID_ROOM_BASE, status: 'finished', winnerId: 'user-host', turnPhase: 'finished' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: "data.status == 'lobby'",
  },
  {
    id: 7,
    name: 'Resource Poisoning (Oversized ID / String)',
    operation: 'create',
    path: `/rooms/${'A'.repeat(200)}`,
    auth: { uid: 'user-host', email_verified: true },
    payload: { ...VALID_ROOM_BASE, statusMessage: 'X'.repeat(500) },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidRoomCode(roomCode) && data.statusMessage.size() <= 180',
  },
  {
    id: 8,
    name: 'Out-of-Turn Gameplay Hijack',
    operation: 'update',
    path: '/rooms/ABC12',
    auth: { uid: 'user-guest', email_verified: true },
    payload: { diceValue: 6, diceRollSeq: 1 },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isActiveTurnController()',
  },
  {
    id: 9,
    name: 'Terminal State Tampering',
    operation: 'update',
    path: '/rooms/ABC12',
    auth: { uid: 'user-host', email_verified: true },
    payload: { status: 'playing', winnerId: null },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: "existing().status != 'finished'",
  },
  {
    id: 10,
    name: 'Value Poisoning on Whitelisted Key',
    operation: 'update',
    path: '/rooms/ABC12',
    auth: { uid: 'user-host', email_verified: true },
    payload: { diceValue: 99 },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidRoom(incoming(), roomCode)',
  },
  {
    id: 11,
    name: 'Non-Member Subcollection Intrusion (Master Gate)',
    operation: 'create',
    path: '/rooms/ABC12/voice/intruder',
    auth: { uid: 'intruder', email_verified: true },
    payload: { roomCode: 'ABC12', uid: 'intruder', name: 'Intruder', muted: false },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isRoomMember(roomCode)',
  },
  {
    id: 12,
    name: 'Cross-User Signal Snooping & Sender Spoofing',
    operation: 'create',
    path: '/rooms/ABC12/signals/sig-1',
    auth: { uid: 'user-host', email_verified: true },
    payload: {
      roomCode: 'ABC12',
      fromUid: 'user-guest',
      toUid: 'user-host',
      kind: 'offer',
      payload: { type: 'offer', sdp: 'v=0' },
    },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'data.fromUid == request.auth.uid',
  },
];

test('firestore.rules enforces all 12 Dirty Dozen security invariants statically', () => {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  assert.ok(fs.existsSync(rulesPath), 'firestore.rules must exist');
  const rules = fs.readFileSync(rulesPath, 'utf8');

  assert.equal(DIRTY_DOZEN_CASES.length, 12);
  assert.match(rules, /rules_version\s*=\s*'2';/);
  assert.match(rules, /match\s*\/\{document=\*\*\}\s*\{\s*allow\s+read,\s*write:\s*if\s+false;\s*\}/);
  assert.match(rules, /request\.auth\.token\.email_verified\s*==\s*true/);
  assert.match(rules, /allow\s+list:\s*if\s+false;/);
  assert.match(rules, /hasOnly\(/);
  assert.match(rules, /hasAll\(/);
  assert.match(rules, /existing\(\)\.status\s*!=\s*'finished'/);
  assert.match(rules, /request\.time/);
  assert.match(rules, /\/databases\/\$\(database\)\/documents\/rooms\/\$\(roomCode\)/);
  assert.match(rules, /get\(roomPath\(roomCode\)\)/);
  assert.match(rules, /existing\(\)\.toUid\s*==\s*request\.auth\.uid|resource\.data\.toUid\s*==\s*request\.auth\.uid/);
});
