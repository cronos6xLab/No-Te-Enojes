import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  limit,
  type DocumentData,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { resolveBoardArms } from '../game/boardGeometry';
import {
  applyMoveInState,
  changeLobbySettings,
  chooseBotMove,
  createGameState,
  createInitialPlayers,
  createMarblesForPlayers,
  rollDiceInState,
  syncPlayerArms,
} from '../game/engine';
import type {
  BoardArms,
  BoardFinish,
  GameRulesConfig,
  GameState,
  MarbleColorId,
  PlayerState,
} from '../game/types';
import { COLOR_ORDER } from '../game/types';
import type {
  ClientMessage,
  MultiplayerTransport,
  ServerMessage,
  VoiceRosterMember,
} from './protocol';

type MessageHandler = (msg: ServerMessage) => void;

interface RoomDocData extends Omit<GameState, 'boardArmsMode'> {
  hostUid: string;
  memberUids: string[];
  boardArmsMode: 'auto' | '4' | '5' | '6' | '8';
}

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

function sanitizeName(raw: string | undefined, fallback: string): string {
  const clean = (raw ?? '').trim().slice(0, 18);
  return clean.length > 0 ? clean : fallback;
}

function parseBoardArmsMode(raw: unknown): 'auto' | BoardArms {
  if (raw === '4' || raw === 4) return 4;
  if (raw === '5' || raw === 5) return 5;
  if (raw === '6' || raw === 6) return 6;
  if (raw === '8' || raw === 8) return 8;
  return 'auto';
}

function serializeBoardArmsMode(mode: 'auto' | BoardArms): 'auto' | '4' | '5' | '6' | '8' {
  return mode === 'auto' ? 'auto' : (String(mode) as '4' | '5' | '6' | '8');
}

function docToGameState(data: DocumentData): GameState {
  return {
    roomCode: String(data.roomCode),
    status: data.status as GameState['status'],
    targetPlayerCount: Number(data.targetPlayerCount),
    boardArmsMode: parseBoardArmsMode(data.boardArmsMode),
    boardArms: Number(data.boardArms) as BoardArms,
    boardFinish: data.boardFinish as BoardFinish,
    rules: data.rules as GameRulesConfig,
    players: (data.players ?? []) as PlayerState[],
    marbles: (data.marbles ?? []) as GameState['marbles'],
    currentPlayerIndex: Number(data.currentPlayerIndex ?? 0),
    turnPhase: data.turnPhase as GameState['turnPhase'],
    diceValue: Number(data.diceValue ?? 6),
    diceRollSeq: Number(data.diceRollSeq ?? 0),
    consecutiveSixes: Number(data.consecutiveSixes ?? 0),
    validMoves: (data.validMoves ?? []) as GameState['validMoves'],
    lastMove: (data.lastMove ?? null) as GameState['lastMove'],
    winnerId: (data.winnerId ?? null) as string | null,
    turnCount: Number(data.turnCount ?? 1),
    statusMessage: String(data.statusMessage ?? ''),
  };
}

class UserFacingRoomError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UserFacingRoomError';
  }
}

export class FirestoreMultiplayerClient implements MultiplayerTransport {
  private handlers = new Set<MessageHandler>();
  private activeRoomCode: string | null = null;
  private activePlayerName = 'Jugador';
  private unsubRoom: Unsubscribe | null = null;
  private unsubVoice: Unsubscribe | null = null;
  private unsubSignals: Unsubscribe | null = null;
  private botTimer: number | null = null;
  private lastScheduledBotKey: string | null = null;
  private latestVoiceRoster: VoiceRosterMember[] = [];
  private latestRoomMeta: { hostUid: string; status: GameState['status'] } | null = null;
  private latestState: GameState | null = null;

  public async connect(): Promise<void> {
    if (!auth.currentUser) {
      throw new Error('Inicia sesión con Google para crear o unirte a una sala online.');
    }
  }

  public onMessage(handler: MessageHandler): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  private emit(msg: ServerMessage): void {
    for (const h of this.handlers) {
      h(msg);
    }
  }

  public send(msg: ClientMessage): void {
    void this.dispatch(msg);
  }

  public disconnect(): void {
    this.clearBotTimer();
    this.unsubscribeAll();
    this.activeRoomCode = null;
    this.latestRoomMeta = null;
    this.latestState = null;
    this.latestVoiceRoster = [];
  }

  private clearBotTimer(): void {
    if (this.botTimer !== null) {
      clearTimeout(this.botTimer);
      this.botTimer = null;
    }
    this.lastScheduledBotKey = null;
  }

  private unsubscribeAll(): void {
    this.unsubRoom?.();
    this.unsubRoom = null;
    this.unsubVoice?.();
    this.unsubVoice = null;
    this.unsubSignals?.();
    this.unsubSignals = null;
  }

  private requireUid(): string {
    const uid = auth.currentUser?.uid;
    if (!uid) {
      throw new UserFacingRoomError('Inicia sesión con Google para usar salas en línea.');
    }
    return uid;
  }

  private async dispatch(msg: ClientMessage): Promise<void> {
    try {
      switch (msg.type) {
        case 'room:create':
          await this.handleCreateRoom(msg);
          break;
        case 'room:join':
          await this.handleJoinRoom(msg);
          break;
        case 'room:leave':
          await this.handleLeaveRoom();
          break;
        case 'room:settings':
          await this.handleRoomSettings(msg);
          break;
        case 'room:pick_color':
          await this.handlePickColor(msg.color);
          break;
        case 'room:start':
          await this.handleStartMatch();
          break;
        case 'room:restart':
          await this.handleRestartMatch();
          break;
        case 'game:roll':
          await this.handleRollDice();
          break;
        case 'game:move':
          await this.handleApplyMove(msg.moveId);
          break;
        case 'rtc:join':
          await this.handleRtcJoin(msg.muted);
          break;
        case 'rtc:leave':
          await this.handleRtcLeave();
          break;
        case 'rtc:mute':
          await this.handleRtcMute(msg.muted);
          break;
        case 'rtc:offer':
          await this.handleRtcSignal(msg.toPlayerId, 'offer', {
            type: 'offer',
            sdp: msg.sdp.sdp ?? '',
          });
          break;
        case 'rtc:answer':
          await this.handleRtcSignal(msg.toPlayerId, 'answer', {
            type: 'answer',
            sdp: msg.sdp.sdp ?? '',
          });
          break;
        case 'rtc:ice':
          await this.handleRtcSignal(msg.toPlayerId, 'ice', {
            candidate: msg.candidate.candidate ?? '',
            sdpMid: msg.candidate.sdpMid ?? null,
            sdpMLineIndex:
              typeof msg.candidate.sdpMLineIndex === 'number'
                ? msg.candidate.sdpMLineIndex
                : null,
            usernameFragment: msg.candidate.usernameFragment ?? null,
          });
          break;
      }
    } catch (err) {
      if (err instanceof UserFacingRoomError) {
        this.emit({ type: 'room:error', message: err.message });
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Error de sincronización con la sala.';
      if (message.includes('"operationType"')) {
        this.emit({
          type: 'room:error',
          message: 'No se pudo completar la acción en la sala online.',
        });
      } else {
        this.emit({ type: 'room:error', message });
      }
    }
  }

  private async handleCreateRoom(
    msg: Extract<ClientMessage, { type: 'room:create' }>,
  ): Promise<void> {
    const uid = this.requireUid();
    this.disconnect();

    const hostName = sanitizeName(
      msg.playerName,
      auth.currentUser?.displayName?.split(' ')[0] || 'Anfitrión',
    );
    this.activePlayerName = hostName;

    const targetPlayerCount = Math.max(2, Math.min(8, msg.targetPlayerCount ?? 4));
    const boardArmsMode = msg.boardArmsMode ?? 'auto';
    const boardArms = resolveBoardArms(targetPlayerCount, boardArmsMode);
    const boardFinish = msg.boardFinish ?? 'birch';

    let createdCode: string | null = null;
    let initialState: GameState | null = null;

    for (let attempt = 0; attempt < 6; attempt++) {
      const candidateCode = generateRoomCode();
      const players = createInitialPlayers(
        targetPlayerCount,
        boardArms,
        hostName,
        uid,
        true,
      );
      const state = createGameState({
        roomCode: candidateCode,
        targetPlayerCount,
        boardArmsMode,
        boardFinish,
        players,
        status: 'lobby',
      });

      const roomRef = doc(db, 'rooms', candidateCode);
      const roomPath = `rooms/${candidateCode}`;
      try {
        const created = await runTransaction(db, async (tx) => {
          const existingSnap = await tx.get(roomRef);
          if (existingSnap.exists()) return false;

          const docPayload: RoomDocData & {
            createdAt: ReturnType<typeof serverTimestamp>;
            updatedAt: ReturnType<typeof serverTimestamp>;
          } = {
            ...state,
            hostUid: uid,
            memberUids: [uid],
            boardArmsMode: serializeBoardArmsMode(state.boardArmsMode),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          tx.set(roomRef, docPayload);
          return true;
        });

        if (created) {
          createdCode = candidateCode;
          initialState = state;
          break;
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, roomPath);
      }
    }

    if (!createdCode || !initialState) {
      throw new UserFacingRoomError(
        'No se pudo generar un código libre. Inténtalo de nuevo.',
      );
    }

    this.activeRoomCode = createdCode;
    this.latestState = initialState;
    this.latestRoomMeta = { hostUid: uid, status: initialState.status };
    this.subscribeToRoom(createdCode, uid);

    this.emit({
      type: 'room:joined',
      playerId: uid,
      state: initialState,
      voiceMembers: [],
    });
  }

  private async handleJoinRoom(
    msg: Extract<ClientMessage, { type: 'room:join' }>,
  ): Promise<void> {
    const uid = this.requireUid();
    const code = msg.roomCode.toUpperCase().replace(/[^A-Z0-9]/g, '').trim();
    if (code.length !== 5) {
      throw new UserFacingRoomError('El código de la sala debe tener 5 caracteres.');
    }

    this.disconnect();
    const guestName = sanitizeName(
      msg.playerName,
      auth.currentUser?.displayName?.split(' ')[0] || 'Invitado',
    );
    this.activePlayerName = guestName;

    const roomRef = doc(db, 'rooms', code);
    const roomPath = `rooms/${code}`;
    let joinedState: GameState;

    try {
      joinedState = await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) {
          throw new UserFacingRoomError('No existe una sala con ese código.');
        }

        const raw = snap.data();
        const state = docToGameState(raw);
        const memberUids = Array.isArray(raw.memberUids)
          ? (raw.memberUids as string[])
          : [];

        // Rejoin if already seated in this room
        if (memberUids.includes(uid)) {
          return state;
        }

        if (state.status !== 'lobby') {
          throw new UserFacingRoomError(
            'Esta partida ya comenzó. Pide un código nuevo para unirte.',
          );
        }

        if (memberUids.length >= 8) {
          throw new UserFacingRoomError('La sala ya alcanzó el máximo de 8 jugadores.');
        }

        const nextPlayers = state.players.map((p) => ({ ...p }));
        const firstBotIdx = nextPlayers.findIndex((p) => p.isBot);
        let nextTarget = state.targetPlayerCount;

        if (firstBotIdx >= 0) {
          nextPlayers[firstBotIdx] = {
            ...nextPlayers[firstBotIdx],
            id: uid,
            name: guestName,
            isBot: false,
            isHost: false,
            connected: true,
          };
        } else {
          const usedColors = new Set(nextPlayers.map((p) => p.color));
          const color: MarbleColorId =
            COLOR_ORDER.find((c) => !usedColors.has(c)) ?? COLOR_ORDER[0];
          nextPlayers.push({
            id: uid,
            name: guestName,
            color,
            armIndex: 0,
            isBot: false,
            isHost: false,
            connected: true,
            captures: 0,
            finishedCount: 0,
            finishOrder: null,
          });
          nextTarget = Math.min(8, Math.max(nextTarget, nextPlayers.length));
        }

        const nextArms = resolveBoardArms(nextTarget, state.boardArmsMode);
        const syncedPlayers = syncPlayerArms(nextPlayers, nextArms);
        const nextMarbles = createMarblesForPlayers(syncedPlayers);
        const nextStatusMessage = `${guestName} se unió a la sala`;

        tx.update(roomRef, {
          memberUids: [...memberUids, uid],
          players: syncedPlayers,
          marbles: nextMarbles,
          targetPlayerCount: nextTarget,
          boardArms: nextArms,
          statusMessage: nextStatusMessage,
          updatedAt: serverTimestamp(),
        });

        return {
          ...state,
          players: syncedPlayers,
          marbles: nextMarbles,
          targetPlayerCount: nextTarget,
          boardArms: nextArms,
          statusMessage: nextStatusMessage,
        };
      });
    } catch (error) {
      if (error instanceof UserFacingRoomError) {
        throw error;
      }
      handleFirestoreError(error, OperationType.UPDATE, roomPath);
    }

    this.activeRoomCode = code;
    this.latestState = joinedState;
    this.subscribeToRoom(code, uid);

    this.emit({
      type: 'room:joined',
      playerId: uid,
      state: joinedState,
      voiceMembers: this.latestVoiceRoster,
    });
  }

  private async handleLeaveRoom(): Promise<void> {
    const code = this.activeRoomCode;
    const uid = auth.currentUser?.uid;
    this.clearBotTimer();
    this.unsubscribeAll();
    this.activeRoomCode = null;
    this.latestRoomMeta = null;
    this.latestState = null;

    if (!code || !uid) return;

    // Delete voice entry FIRST while still a room member (Master Gate requirement)
    try {
      await deleteDoc(doc(db, 'rooms', code, 'voice', uid));
    } catch {
      // Ignore if not in voice
    }

    const roomRef = doc(db, 'rooms', code);
    const roomPath = `rooms/${code}`;
    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return;
        const raw = snap.data();
        const memberUids = Array.isArray(raw.memberUids)
          ? (raw.memberUids as string[])
          : [];
        if (!memberUids.includes(uid)) return;

        const remaining = memberUids.filter((id) => id !== uid);
        if (remaining.length === 0) {
          tx.delete(roomRef);
          return;
        }

        const state = docToGameState(raw);
        if (state.status === 'finished') {
          return;
        }

        const nextHostUid =
          raw.hostUid === uid ? remaining[0] : String(raw.hostUid);
        const replacementBotId = `bot-left-${uid.slice(0, 8)}`;

        const nextPlayers = state.players.map((p, idx) => {
          if (p.id === uid) {
            return {
              ...p,
              id: replacementBotId,
              name: `Bot ${idx + 1}`,
              isBot: true,
              isHost: false,
              connected: true,
            };
          }
          return {
            ...p,
            isHost: p.id === nextHostUid,
          };
        });

        const nextMarbles =
          state.status === 'lobby'
            ? createMarblesForPlayers(nextPlayers)
            : state.marbles.map((m) =>
                m.playerId === uid ? { ...m, playerId: replacementBotId } : m,
              );

        tx.update(roomRef, {
          hostUid: nextHostUid,
          memberUids: remaining,
          players: nextPlayers,
          marbles: nextMarbles,
          statusMessage:
            state.status === 'playing'
              ? 'Un jugador salió · Bot tomó su lugar'
              : 'Un jugador salió de la sala',
          updatedAt: serverTimestamp(),
        });
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, roomPath);
    }
  }

  private async handleRoomSettings(
    msg: Extract<ClientMessage, { type: 'room:settings' }>,
  ): Promise<void> {
    const code = this.activeRoomCode;
    const uid = this.requireUid();
    if (!code) return;

    const roomRef = doc(db, 'rooms', code);
    const roomPath = `rooms/${code}`;
    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return;
        const raw = snap.data();
        if (raw.hostUid !== uid || raw.status !== 'lobby') return;

        const current = docToGameState(raw);
        const next = changeLobbySettings(current, {
          targetPlayerCount: msg.targetPlayerCount,
          boardArmsMode: msg.boardArmsMode,
          boardFinish: msg.boardFinish,
          rules: msg.rules,
        });

        tx.update(roomRef, {
          targetPlayerCount: next.targetPlayerCount,
          boardArmsMode: serializeBoardArmsMode(next.boardArmsMode),
          boardArms: next.boardArms,
          boardFinish: next.boardFinish,
          rules: next.rules,
          players: next.players,
          marbles: next.marbles,
          statusMessage: next.statusMessage,
          updatedAt: serverTimestamp(),
        });
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, roomPath);
    }
  }

  private async handlePickColor(color: MarbleColorId): Promise<void> {
    const code = this.activeRoomCode;
    const uid = this.requireUid();
    if (!code) return;

    const roomRef = doc(db, 'rooms', code);
    const roomPath = `rooms/${code}`;
    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return;
        const raw = snap.data();
        if (raw.status !== 'lobby') return;

        const current = docToGameState(raw);
        const nextPlayers = current.players.map((p) => ({ ...p }));
        const me = nextPlayers.find((p) => p.id === uid);
        if (!me || me.color === color) return;

        const holder = nextPlayers.find((p) => p.color === color);
        if (holder && !holder.isBot && holder.id !== uid) {
          return;
        }
        if (holder && holder.isBot) {
          holder.color = me.color;
        }
        me.color = color;

        tx.update(roomRef, {
          players: nextPlayers,
          updatedAt: serverTimestamp(),
        });
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, roomPath);
    }
  }

  private async handleStartMatch(): Promise<void> {
    const code = this.activeRoomCode;
    const uid = this.requireUid();
    if (!code) return;

    const roomRef = doc(db, 'rooms', code);
    const roomPath = `rooms/${code}`;
    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return;
        const raw = snap.data();
        if (raw.hostUid !== uid || raw.status !== 'lobby') return;

        const current = docToGameState(raw);
        const resetPlayers = syncPlayerArms(
          current.players.map((p) => ({
            ...p,
            captures: 0,
            finishedCount: 0,
            finishOrder: null,
          })),
          current.boardArms,
        );
        const fresh = createGameState({
          roomCode: current.roomCode,
          targetPlayerCount: current.targetPlayerCount,
          boardArmsMode: current.boardArmsMode,
          boardFinish: current.boardFinish,
          rules: current.rules,
          players: resetPlayers,
          status: 'playing',
        });

        tx.update(roomRef, {
          status: 'playing',
          players: fresh.players,
          marbles: fresh.marbles,
          currentPlayerIndex: 0,
          turnPhase: 'waiting_roll',
          diceValue: fresh.diceValue,
          diceRollSeq: 0,
          consecutiveSixes: 0,
          validMoves: [],
          lastMove: null,
          winnerId: null,
          turnCount: 1,
          statusMessage: fresh.statusMessage,
          updatedAt: serverTimestamp(),
        });
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, roomPath);
    }
  }

  private async handleRestartMatch(): Promise<void> {
    const code = this.activeRoomCode;
    const uid = this.requireUid();
    if (!code) return;

    // Finished rooms are terminally locked in Firestore rules -> spin up a fresh room cleanly
    if (this.latestRoomMeta?.status === 'finished' && this.latestState) {
      const prev = this.latestState;
      await this.handleCreateRoom({
        type: 'room:create',
        playerName: this.activePlayerName,
        targetPlayerCount: prev.targetPlayerCount,
        boardArmsMode: prev.boardArmsMode,
        boardFinish: prev.boardFinish,
      });
      return;
    }

    const roomRef = doc(db, 'rooms', code);
    const roomPath = `rooms/${code}`;
    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return;
        const raw = snap.data();
        if (raw.hostUid !== uid || raw.status !== 'playing') return;

        const current = docToGameState(raw);
        const resetPlayers = syncPlayerArms(
          current.players.map((p) => ({
            ...p,
            captures: 0,
            finishedCount: 0,
            finishOrder: null,
          })),
          current.boardArms,
        );
        const fresh = createGameState({
          roomCode: current.roomCode,
          targetPlayerCount: current.targetPlayerCount,
          boardArmsMode: current.boardArmsMode,
          boardFinish: current.boardFinish,
          rules: current.rules,
          players: resetPlayers,
          status: 'playing',
        });

        tx.update(roomRef, {
          players: fresh.players,
          marbles: fresh.marbles,
          currentPlayerIndex: 0,
          turnPhase: 'waiting_roll',
          diceValue: fresh.diceValue,
          diceRollSeq: 0,
          consecutiveSixes: 0,
          validMoves: [],
          lastMove: null,
          winnerId: null,
          turnCount: 1,
          statusMessage: fresh.statusMessage,
          updatedAt: serverTimestamp(),
        });
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, roomPath);
    }
  }

  private async handleRollDice(allowHostBot = false): Promise<void> {
    const code = this.activeRoomCode;
    const uid = this.requireUid();
    if (!code) return;

    const roomRef = doc(db, 'rooms', code);
    const roomPath = `rooms/${code}`;
    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return;
        const raw = snap.data();
        if (raw.status !== 'playing') return;

        const current = docToGameState(raw);
        if (current.turnPhase !== 'waiting_roll') return;

        const active = current.players[current.currentPlayerIndex];
        if (!active) return;

        const isMyTurn = active.id === uid;
        const isHostDrivingBot =
          allowHostBot && active.isBot && raw.hostUid === uid;
        if (!isMyTurn && !isHostDrivingBot) return;

        const next = rollDiceInState(current);
        tx.update(roomRef, {
          status: next.status,
          players: next.players,
          marbles: next.marbles,
          currentPlayerIndex: next.currentPlayerIndex,
          turnPhase: next.turnPhase,
          diceValue: next.diceValue,
          diceRollSeq: next.diceRollSeq,
          consecutiveSixes: next.consecutiveSixes,
          validMoves: next.validMoves,
          lastMove: next.lastMove,
          winnerId: next.winnerId,
          turnCount: next.turnCount,
          statusMessage: next.statusMessage,
          updatedAt: serverTimestamp(),
        });
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, roomPath);
    }
  }

  private async handleApplyMove(
    moveId: string,
    allowHostBot = false,
  ): Promise<void> {
    const code = this.activeRoomCode;
    const uid = this.requireUid();
    if (!code) return;

    const roomRef = doc(db, 'rooms', code);
    const roomPath = `rooms/${code}`;
    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return;
        const raw = snap.data();
        if (raw.status !== 'playing') return;

        const current = docToGameState(raw);
        if (current.turnPhase !== 'choosing_move') return;

        const active = current.players[current.currentPlayerIndex];
        if (!active) return;

        const isMyTurn = active.id === uid;
        const isHostDrivingBot =
          allowHostBot && active.isBot && raw.hostUid === uid;
        if (!isMyTurn && !isHostDrivingBot) return;

        const resolvedMoveId =
          allowHostBot && !moveId
            ? chooseBotMove(current)?.id ?? ''
            : moveId;
        if (!resolvedMoveId) return;

        const next = applyMoveInState(current, resolvedMoveId);
        tx.update(roomRef, {
          status: next.status,
          players: next.players,
          marbles: next.marbles,
          currentPlayerIndex: next.currentPlayerIndex,
          turnPhase: next.turnPhase,
          diceValue: next.diceValue,
          diceRollSeq: next.diceRollSeq,
          consecutiveSixes: next.consecutiveSixes,
          validMoves: next.validMoves,
          lastMove: next.lastMove,
          winnerId: next.winnerId,
          turnCount: next.turnCount,
          statusMessage: next.statusMessage,
          updatedAt: serverTimestamp(),
        });
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, roomPath);
    }
  }

  // ── WebRTC Voice Presence & Signaling via Firestore Subcollections ───────
  private async handleRtcJoin(muted: boolean): Promise<void> {
    const code = this.activeRoomCode;
    const uid = this.requireUid();
    if (!code) return;

    const voicePath = `rooms/${code}/voice/${uid}`;
    try {
      await setDoc(doc(db, 'rooms', code, 'voice', uid), {
        roomCode: code,
        uid,
        name: this.activePlayerName.slice(0, 30),
        muted: Boolean(muted),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, voicePath);
    }
  }

  private async handleRtcMute(muted: boolean): Promise<void> {
    const code = this.activeRoomCode;
    const uid = this.requireUid();
    if (!code) return;

    const voicePath = `rooms/${code}/voice/${uid}`;
    try {
      await updateDoc(doc(db, 'rooms', code, 'voice', uid), {
        muted: Boolean(muted),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, voicePath);
    }
  }

  private async handleRtcLeave(): Promise<void> {
    const code = this.activeRoomCode;
    const uid = auth.currentUser?.uid;
    if (!code || !uid) return;

    const voicePath = `rooms/${code}/voice/${uid}`;
    try {
      await deleteDoc(doc(db, 'rooms', code, 'voice', uid));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, voicePath);
    }
  }

  private async handleRtcSignal(
    toUid: string,
    kind: 'offer' | 'answer' | 'ice',
    payload: Record<string, unknown>,
  ): Promise<void> {
    const code = this.activeRoomCode;
    const uid = this.requireUid();
    if (!code || !toUid || toUid === uid) return;

    const sigId = `sig_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const sigPath = `rooms/${code}/signals/${sigId}`;
    try {
      await setDoc(doc(db, 'rooms', code, 'signals', sigId), {
        roomCode: code,
        fromUid: uid,
        toUid,
        kind,
        payload,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, sigPath);
    }
  }

  // ── Live Subscriptions ───────────────────────────────────────────────────
  private subscribeToRoom(code: string, uid: string): void {
    this.unsubscribeAll();

    const roomPath = `rooms/${code}`;
    this.unsubRoom = onSnapshot(
      doc(db, 'rooms', code),
      (snap) => {
        if (!snap.exists()) {
          this.emit({
            type: 'room:error',
            message: 'La sala fue cerrada por los participantes.',
          });
          this.disconnect();
          return;
        }
        const raw = snap.data();
        const state = docToGameState(raw);
        const hostUid = String(raw.hostUid ?? '');
        this.latestState = state;
        this.latestRoomMeta = { hostUid, status: state.status };

        this.emit({ type: 'room:state', state });
        this.maybeScheduleHostBot(state, hostUid, uid);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, roomPath);
      },
    );

    const voiceColPath = `rooms/${code}/voice`;
    const voiceQuery = query(
      collection(db, 'rooms', code, 'voice'),
      where('roomCode', '==', code),
      limit(16),
    );
    this.unsubVoice = onSnapshot(
      voiceQuery,
      (snap) => {
        const members: VoiceRosterMember[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            playerId: String(data.uid ?? d.id),
            name: String(data.name ?? 'Jugador'),
            muted: Boolean(data.muted),
          };
        });
        this.latestVoiceRoster = members;
        this.emit({ type: 'rtc:roster', members });
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, voiceColPath);
      },
    );

    const signalsColPath = `rooms/${code}/signals`;
    const signalsQuery = query(
      collection(db, 'rooms', code, 'signals'),
      where('roomCode', '==', code),
      where('toUid', '==', uid),
      limit(50),
    );
    this.unsubSignals = onSnapshot(
      signalsQuery,
      (snap) => {
        for (const change of snap.docChanges()) {
          if (change.type !== 'added') continue;
          const d = change.doc;
          const data = d.data();
          const fromPlayerId = String(data.fromUid ?? '');
          const kind = data.kind as 'offer' | 'answer' | 'ice';
          const payload = data.payload as Record<string, unknown>;

          if (kind === 'offer' && payload) {
            this.emit({
              type: 'rtc:offer',
              fromPlayerId,
              sdp: {
                type: 'offer',
                sdp: String(payload.sdp ?? ''),
              },
            });
          } else if (kind === 'answer' && payload) {
            this.emit({
              type: 'rtc:answer',
              fromPlayerId,
              sdp: {
                type: 'answer',
                sdp: String(payload.sdp ?? ''),
              },
            });
          } else if (kind === 'ice' && payload) {
            this.emit({
              type: 'rtc:ice',
              fromPlayerId,
              candidate: {
                candidate: String(payload.candidate ?? ''),
                sdpMid:
                  typeof payload.sdpMid === 'string' ? payload.sdpMid : null,
                sdpMLineIndex:
                  typeof payload.sdpMLineIndex === 'number'
                    ? payload.sdpMLineIndex
                    : null,
                usernameFragment:
                  typeof payload.usernameFragment === 'string'
                    ? payload.usernameFragment
                    : undefined,
              },
            });
          }

          // Clean up consumed signaling message
          void deleteDoc(d.ref).catch(() => {});
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, signalsColPath);
      },
    );
  }

  private maybeScheduleHostBot(
    state: GameState,
    hostUid: string,
    localUid: string,
  ): void {
    if (state.status !== 'playing' || hostUid !== localUid) {
      this.clearBotTimer();
      return;
    }

    const active = state.players[state.currentPlayerIndex];
    if (!active || !active.isBot) {
      this.clearBotTimer();
      return;
    }

    const stepKey = `${state.turnCount}-${state.diceRollSeq}-${state.turnPhase}-${state.currentPlayerIndex}`;
    if (this.lastScheduledBotKey === stepKey) return;

    this.clearBotTimer();
    this.lastScheduledBotKey = stepKey;

    if (state.turnPhase === 'waiting_roll') {
      this.botTimer = window.setTimeout(() => {
        void this.handleRollDice(true);
      }, 760);
    } else if (state.turnPhase === 'choosing_move') {
      this.botTimer = window.setTimeout(() => {
        const pick = chooseBotMove(state);
        if (pick) {
          void this.handleApplyMove(pick.id, true);
        }
      }, 840);
    }
  }
}
