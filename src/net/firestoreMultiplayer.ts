import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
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
import {
  db,
  getOrCreateClientSeatId,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import { resolveBoardArms } from '../game/boardGeometry';
import {
  applyMoveInState,
  changeLobbySettings,
  chooseBotMove,
  createGameState,
  createInitialPlayers,
  createMarblesForPlayers,
  kickPlayerInState,
  reclaimSeatInPlayingState,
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
import { COLOR_ORDER, normalizeHexColor, sanitizeRoomName } from '../game/types';
import type {
  ClientMessage,
  MultiplayerTransport,
  ServerMessage,
  VoiceRosterMember,
} from './protocol';
import { shouldIgnoreStaleSnapshot } from './syncUtils';

type MessageHandler = (msg: ServerMessage) => void;

interface RoomDocData extends Omit<GameState, 'boardArmsMode'> {
  hostUid: string;
  memberUids: string[];
  boardArmsMode: 'auto' | '3' | '4' | '5' | '6' | '8';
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
  if (raw === '3' || raw === 3) return 3;
  if (raw === '4' || raw === 4) return 4;
  if (raw === '5' || raw === 5) return 5;
  if (raw === '6' || raw === 6) return 6;
  if (raw === '8' || raw === 8) return 8;
  return 'auto';
}

function serializeBoardArmsMode(
  mode: 'auto' | BoardArms,
): 'auto' | '3' | '4' | '5' | '6' | '8' {
  return mode === 'auto' ? 'auto' : (String(mode) as '3' | '4' | '5' | '6' | '8');
}

function docToGameState(data: DocumentData): GameState {
  return {
    roomCode: String(data.roomCode),
    roomName:
      typeof data.roomName === 'string' ? sanitizeRoomName(data.roomName) : '',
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
  private botWatchdogTimer: number | null = null;
  private lastScheduledBotKey: string | null = null;
  private latestVoiceRoster: VoiceRosterMember[] = [];
  private latestRoomMeta: { hostUid: string; status: GameState['status'] } | null = null;
  private latestState: GameState | null = null;
  private lastConfirmedServerState: GameState | null = null;
  private inFlightOptimisticState: GameState | null = null;
  private turnWriteQueue: Promise<void> = Promise.resolve();

  private seatId: string = getOrCreateClientSeatId();

  public async connect(): Promise<void> {
    this.seatId = getOrCreateClientSeatId();
  }

  public getSeatId(): string {
    return this.seatId;
  }

  /**
   * Hard-resyncs the active room when a player notices lag or a stalled turn:
   * resets local optimistic/queue state, fetches the authoritative document
   * directly from Firestore server, re-attaches live listeners, and restarts
   * host bot scheduling if needed.
   */
  public async resyncActiveRoom(): Promise<boolean> {
    const code = this.activeRoomCode;
    const uid = this.requireUid();
    if (!code) return false;

    this.clearBotTimer();
    this.inFlightOptimisticState = null;
    this.turnWriteQueue = Promise.resolve();

    const roomRef = doc(db, 'rooms', code);
    const roomPath = `rooms/${code}`;
    try {
      let snap;
      try {
        snap = await getDocFromServer(roomRef);
      } catch {
        snap = await getDoc(roomRef);
      }

      if (this.activeRoomCode !== code) return false;

      if (!snap.exists()) {
        this.disconnect();
        this.emit({
          type: 'room:kicked',
          message: 'La sala ya no existe o fue eliminada por el anfitrión.',
        });
        return false;
      }

      const raw = snap.data();
      const memberUids = Array.isArray(raw.memberUids)
        ? (raw.memberUids as string[])
        : [];
      if (!memberUids.includes(uid)) {
        this.disconnect();
        this.emit({
          type: 'room:kicked',
          message: 'Fuiste expulsado de la sala por el anfitrión.',
        });
        return false;
      }

      const state = docToGameState(raw);
      const hostUid = String(raw.hostUid ?? '');
      this.lastConfirmedServerState = state;
      this.latestState = state;
      this.latestRoomMeta = { hostUid, status: state.status };

      // Re-attach clean realtime subscriptions and kick any stalled host bot turn
      this.subscribeToRoom(code, uid);
      this.emit({ type: 'room:state', state });
      this.maybeScheduleHostBot(state, hostUid, uid);
      return true;
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, roomPath);
    }
  }

  public async fetchHostRoomsStatus(
    codes: string[],
  ): Promise<Record<string, { state: GameState; hostUid: string } | null>> {
    const unique = Array.from(
      new Set(
        codes
          .map((c) => c.toUpperCase().replace(/[^A-Z0-9]/g, '').trim())
          .filter((c) => /^[A-Z0-9]{5}$/.test(c)),
      ),
    ).slice(0, 12);

    const out: Record<string, { state: GameState; hostUid: string } | null> = {};
    await Promise.all(
      unique.map(async (code) => {
        try {
          const snap = await getDoc(doc(db, 'rooms', code));
          if (!snap.exists()) {
            out[code] = null;
            return;
          }
          const raw = snap.data();
          out[code] = {
            state: docToGameState(raw),
            hostUid: String(raw.hostUid ?? ''),
          };
        } catch {
          // Transient lookup failure -> leave key undefined so caller keeps cached entry
        }
      }),
    );
    return out;
  }

  public async deleteCreatedRoom(
    roomCode: string,
  ): Promise<{ deleted: boolean; error?: string }> {
    const uid = this.requireUid();
    const code = roomCode.toUpperCase().replace(/[^A-Z0-9]/g, '').trim();
    if (!/^[A-Z0-9]{5}$/.test(code)) {
      return { deleted: false, error: 'Código de sala inválido.' };
    }

    const roomRef = doc(db, 'rooms', code);
    const roomPath = `rooms/${code}`;
    try {
      const snap = await getDoc(roomRef);
      if (!snap.exists()) {
        if (this.activeRoomCode === code) {
          this.disconnect();
        }
        return { deleted: true };
      }
      const raw = snap.data();
      if (String(raw.hostUid ?? '') !== uid) {
        return {
          deleted: false,
          error: 'Solo quien creó la sala puede eliminarla.',
        };
      }

      // Clean up voice doc best-effort before deleting room
      try {
        await deleteDoc(doc(db, 'rooms', code, 'voice', uid));
      } catch {
        // Ignore if not in voice
      }

      await deleteDoc(roomRef);
      if (this.activeRoomCode === code) {
        this.disconnect();
      }
      return { deleted: true };
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, roomPath);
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
    this.lastConfirmedServerState = null;
    this.inFlightOptimisticState = null;
    this.turnWriteQueue = Promise.resolve();
    this.latestVoiceRoster = [];
  }

  private clearBotTimer(): void {
    if (this.botTimer !== null) {
      clearTimeout(this.botTimer);
      this.botTimer = null;
    }
    if (this.botWatchdogTimer !== null) {
      clearTimeout(this.botWatchdogTimer);
      this.botWatchdogTimer = null;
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
    return this.seatId;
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
          await this.handlePickColor(msg.color, msg.customHex);
          break;
        case 'room:kick':
          await this.handleKickPlayer(msg.playerId);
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

    const hostName = sanitizeName(msg.playerName, 'Anfitrión');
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
        msg.preferredColor,
        msg.customHex,
      );
      const state = createGameState({
        roomCode: candidateCode,
        roomName: sanitizeRoomName(msg.roomName),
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
    const guestName = sanitizeName(msg.playerName, 'Invitado');
    this.activePlayerName = guestName;

    const roomRef = doc(db, 'rooms', code);
    const roomPath = `rooms/${code}`;
    let joinedState: GameState;
    let joinedHostUid = '';

    try {
      joinedState = await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) {
          throw new UserFacingRoomError('No existe una sala con ese código.');
        }

        const raw = snap.data();
        const state = docToGameState(raw);
        joinedHostUid = String(raw.hostUid ?? '');
        const memberUids = Array.isArray(raw.memberUids)
          ? (raw.memberUids as string[])
          : [];

        // Rejoin if already seated in this room (works in lobby, playing, or finished!)
        if (memberUids.includes(uid)) {
          return state;
        }

        if (state.status === 'finished') {
          throw new UserFacingRoomError(
            'Esta partida ya terminó. Pide un código nuevo para jugar.',
          );
        }

        if (memberUids.length >= 8) {
          throw new UserFacingRoomError('La sala ya alcanzó el máximo de 8 jugadores.');
        }

        // Mid-game rejoin: reclaim former seat (by ID or name) or take over an open Bot slot!
        if (state.status === 'playing') {
          const reclaimed = reclaimSeatInPlayingState(state, uid, guestName);
          if (!reclaimed) {
            throw new UserFacingRoomError(
              'La partida ya está llena y no hay lugares disponibles.',
            );
          }

          tx.update(roomRef, {
            memberUids: [...memberUids, uid],
            players: reclaimed.state.players,
            marbles: reclaimed.state.marbles,
            validMoves: reclaimed.state.validMoves,
            statusMessage: reclaimed.state.statusMessage,
            updatedAt: serverTimestamp(),
          });

          return reclaimed.state;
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
    this.lastConfirmedServerState = joinedState;
    this.latestRoomMeta = { hostUid: joinedHostUid, status: joinedState.status };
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
    const uid = this.seatId;
    const wasHost = this.latestRoomMeta?.hostUid === uid;
    this.clearBotTimer();
    this.unsubscribeAll();
    this.activeRoomCode = null;
    this.latestRoomMeta = null;
    this.latestState = null;
    this.lastConfirmedServerState = null;
    this.inFlightOptimisticState = null;

    if (!code || !uid) return;

    // Delete voice entry FIRST while still a room member (Master Gate requirement)
    try {
      await deleteDoc(doc(db, 'rooms', code, 'voice', uid));
    } catch {
      // Ignore if not in voice
    }

    // Room creator stays seated in the room so they can leave and re-enter anytime,
    // or delete it explicitly from "Mis salas".
    if (wasHost) return;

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
        const leavingPlayer = state.players.find((p) => p.id === uid);

        const nextPlayers = state.players.map((p, idx) => {
          if (p.id === uid) {
            return {
              ...p,
              id: replacementBotId,
              name: `Bot ${idx + 1}`,
              isBot: true,
              isHost: false,
              connected: true,
              formerPlayerId: state.status === 'playing' ? p.id : null,
              formerPlayerName: state.status === 'playing' ? p.name : null,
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

        const nextValidMoves =
          state.status === 'playing'
            ? state.validMoves.map((mv) =>
                mv.capturesPlayerId === uid
                  ? { ...mv, capturesPlayerId: replacementBotId }
                  : mv,
              )
            : state.validMoves;

        tx.update(roomRef, {
          hostUid: nextHostUid,
          memberUids: remaining,
          players: nextPlayers,
          marbles: nextMarbles,
          validMoves: nextValidMoves,
          statusMessage:
            state.status === 'playing'
              ? `${leavingPlayer?.name ?? 'Un jugador'} salió · Bot cuida su lugar`
              : `${leavingPlayer?.name ?? 'Un jugador'} salió de la sala`,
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
    const current = this.latestState;
    if (!code || !current || current.status !== 'lobby') return;
    if (this.latestRoomMeta?.hostUid !== uid) return;

    const next = changeLobbySettings(current, {
      roomName: msg.roomName,
      targetPlayerCount: msg.targetPlayerCount,
      boardArmsMode: msg.boardArmsMode,
      boardFinish: msg.boardFinish,
      rules: msg.rules,
    });

    // Optimistic local emit so host sees 3D board & controls update instantaneously (0ms)
    this.latestState = next;
    this.emit({ type: 'room:state', state: next });

    const roomRef = doc(db, 'rooms', code);
    const roomPath = `rooms/${code}`;
    const writeTask = async () => {
      if (this.activeRoomCode !== code) return;
      try {
        await updateDoc(roomRef, {
          roomName: next.roomName ?? '',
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
      } catch (error) {
        if (this.lastConfirmedServerState && this.latestState === next) {
          this.latestState = this.lastConfirmedServerState;
          this.emit({ type: 'room:state', state: this.lastConfirmedServerState });
        }
        handleFirestoreError(error, OperationType.UPDATE, roomPath);
      }
    };

    const queued = this.turnWriteQueue.catch(() => {}).then(writeTask);
    this.turnWriteQueue = queued;
    await queued;
  }

  private async handlePickColor(
    color: MarbleColorId,
    customHex?: string | null,
  ): Promise<void> {
    const code = this.activeRoomCode;
    const uid = this.requireUid();
    if (!code) return;

    const normalizedCustom = normalizeHexColor(customHex);

    // Apply optimistic 0ms update locally while in lobby so 3D board & swatches respond immediately
    const currentLocal = this.latestState;
    if (currentLocal && currentLocal.status === 'lobby') {
      const localPlayers = currentLocal.players.map((p) => ({ ...p }));
      const localMe = localPlayers.find((p) => p.id === uid);
      if (localMe) {
        if (normalizedCustom) {
          localMe.customHex = normalizedCustom;
        } else {
          const holder = localPlayers.find(
            (p) => !p.customHex && p.color === color && p.id !== uid,
          );
          if (!holder || holder.isBot) {
            if (holder && holder.isBot) {
              holder.color = localMe.color;
            }
            localMe.color = color;
            localMe.customHex = null;
          }
        }
        const optimisticNext: GameState = { ...currentLocal, players: localPlayers };
        this.latestState = optimisticNext;
        this.emit({ type: 'room:state', state: optimisticNext });
      }
    }

    const roomRef = doc(db, 'rooms', code);
    const roomPath = `rooms/${code}`;
    const writeTask = async () => {
      if (this.activeRoomCode !== code) return;
      try {
        await runTransaction(db, async (tx) => {
          const snap = await tx.get(roomRef);
          if (!snap.exists()) return;
          const raw = snap.data();
          if (raw.status !== 'lobby') return;

          const current = docToGameState(raw);
          const nextPlayers = current.players.map((p) => ({ ...p }));
          const me = nextPlayers.find((p) => p.id === uid);
          if (!me) return;

          if (normalizedCustom) {
            if (me.customHex === normalizedCustom) return;
            me.customHex = normalizedCustom;
          } else {
            if (me.color === color && !me.customHex) return;
            const holder = nextPlayers.find(
              (p) => !p.customHex && p.color === color && p.id !== uid,
            );
            if (holder && !holder.isBot) {
              return;
            }
            if (holder && holder.isBot) {
              holder.color = me.color;
            }
            me.color = color;
            me.customHex = null;
          }

          tx.update(roomRef, {
            players: nextPlayers,
            updatedAt: serverTimestamp(),
          });
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, roomPath);
      }
    };

    const queued = this.turnWriteQueue.catch(() => {}).then(writeTask);
    this.turnWriteQueue = queued;
    await queued;
  }

  private async handleKickPlayer(targetPlayerId: string): Promise<void> {
    const code = this.activeRoomCode;
    const uid = this.requireUid();
    if (!code || !targetPlayerId || targetPlayerId === uid) return;

    const roomRef = doc(db, 'rooms', code);
    const roomPath = `rooms/${code}`;
    let kicked = false;
    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return;
        const raw = snap.data();
        if (raw.hostUid !== uid) return;
        if (raw.status !== 'lobby' && raw.status !== 'playing') return;

        const memberUids = Array.isArray(raw.memberUids)
          ? (raw.memberUids as string[])
          : [];
        if (!memberUids.includes(targetPlayerId)) return;

        const remaining = memberUids.filter((id) => id !== targetPlayerId);
        if (remaining.length === 0 || !remaining.includes(uid)) return;

        const current = docToGameState(raw);
        const result = kickPlayerInState(current, targetPlayerId);
        if (!result) return;

        tx.update(roomRef, {
          hostUid: uid,
          memberUids: remaining,
          players: result.state.players,
          marbles: result.state.marbles,
          validMoves: result.state.validMoves,
          statusMessage: result.state.statusMessage,
          updatedAt: serverTimestamp(),
        });
        kicked = true;
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, roomPath);
    }

    // Best-effort cleanup of any lingering voice presence doc left by a disconnected tab
    if (kicked) {
      try {
        await deleteDoc(doc(db, 'rooms', code, 'voice', targetPlayerId));
      } catch {
        // Ignore if player was not in voice chat
      }
    }
  }

  private async handleStartMatch(): Promise<void> {
    const code = this.activeRoomCode;
    const uid = this.requireUid();
    const current = this.latestState;
    if (!code || !current || current.status !== 'lobby') return;
    if (this.latestRoomMeta?.hostUid !== uid) return;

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
      roomName: current.roomName,
      targetPlayerCount: current.targetPlayerCount,
      boardArmsMode: current.boardArmsMode,
      boardFinish: current.boardFinish,
      rules: current.rules,
      players: resetPlayers,
      status: 'playing',
    });

    // Optimistic 0ms start & queued single-RTT commit so rapid Lobby setting -> Start never collides
    this.inFlightOptimisticState = fresh;
    this.latestState = fresh;
    this.latestRoomMeta = { hostUid: uid, status: 'playing' };
    this.emit({ type: 'room:state', state: fresh });
    this.maybeScheduleHostBot(fresh, uid, uid);

    const roomRef = doc(db, 'rooms', code);
    const roomPath = `rooms/${code}`;
    const writeTask = async () => {
      if (this.activeRoomCode !== code) return;
      try {
        await updateDoc(roomRef, {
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
      } catch (error) {
        if (this.inFlightOptimisticState === fresh) {
          this.inFlightOptimisticState = null;
          if (this.lastConfirmedServerState) {
            this.latestState = this.lastConfirmedServerState;
            this.latestRoomMeta = {
              hostUid: uid,
              status: this.lastConfirmedServerState.status,
            };
            this.emit({ type: 'room:state', state: this.lastConfirmedServerState });
          }
        }
        handleFirestoreError(error, OperationType.UPDATE, roomPath);
      } finally {
        if (this.inFlightOptimisticState === fresh) {
          this.inFlightOptimisticState = null;
        }
      }
    };

    const queued = this.turnWriteQueue.catch(() => {}).then(writeTask);
    this.turnWriteQueue = queued;
    await queued;
  }

  private async handleRestartMatch(): Promise<void> {
    const code = this.activeRoomCode;
    const uid = this.requireUid();
    if (!code) return;

    // Finished rooms are terminally locked in Firestore rules -> spin up a fresh room cleanly
    if (this.latestRoomMeta?.status === 'finished' && this.latestState) {
      const prev = this.latestState;
      const prevHost = prev.players.find((p) => p.id === uid) ?? prev.players[0];
      await this.handleCreateRoom({
        type: 'room:create',
        playerName: this.activePlayerName,
        roomName: prev.roomName,
        targetPlayerCount: prev.targetPlayerCount,
        boardArmsMode: prev.boardArmsMode,
        boardFinish: prev.boardFinish,
        preferredColor: prevHost?.color,
        customHex: prevHost?.customHex ?? null,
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
          roomName: current.roomName,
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

  private commitTurnUpdate(next: GameState): Promise<void> {
    const code = this.activeRoomCode;
    if (!code) return Promise.resolve();

    this.inFlightOptimisticState = next;
    this.latestState = next;
    if (this.latestRoomMeta) {
      this.latestRoomMeta = { ...this.latestRoomMeta, status: next.status };
    }

    // Emit immediately for 0ms local responsiveness (die toss / marble hop starts instantly!)
    this.emit({ type: 'room:state', state: next });

    // Schedule next bot step right away if turn stayed on a bot
    if (this.latestRoomMeta) {
      this.maybeScheduleHostBot(next, this.latestRoomMeta.hostUid, this.seatId);
    }

    const roomRef = doc(db, 'rooms', code);
    const roomPath = `rooms/${code}`;
    const writeTask = async () => {
      if (this.activeRoomCode !== code) return;
      try {
        // Single-RTT serialized updateDoc eliminates 2-RTT transactions & contention retries
        await updateDoc(roomRef, {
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
      } catch (error) {
        if (this.inFlightOptimisticState === next) {
          this.inFlightOptimisticState = null;
          if (this.lastConfirmedServerState) {
            this.latestState = this.lastConfirmedServerState;
            this.emit({ type: 'room:state', state: this.lastConfirmedServerState });
          }
        }
        handleFirestoreError(error, OperationType.UPDATE, roomPath);
      } finally {
        if (this.inFlightOptimisticState === next) {
          this.inFlightOptimisticState = null;
        }
      }
    };

    // Serialize rapid roll->move writes in order without ever dropping fast user taps
    const queued = this.turnWriteQueue.catch(() => {}).then(writeTask);
    this.turnWriteQueue = queued;
    return queued;
  }

  private async handleRollDice(allowHostBot = false): Promise<void> {
    const code = this.activeRoomCode;
    const uid = this.requireUid();
    const current = this.latestState;
    if (!code || !current) return;
    if (current.status !== 'playing' || current.turnPhase !== 'waiting_roll') return;

    const active = current.players[current.currentPlayerIndex];
    if (!active) return;

    const isMyTurn = active.id === uid;
    const isHostDrivingBot =
      allowHostBot && active.isBot && this.latestRoomMeta?.hostUid === uid;
    if (!isMyTurn && !isHostDrivingBot) return;

    const next = rollDiceInState(current);
    if (next === current) return;

    await this.commitTurnUpdate(next);
  }

  private async handleApplyMove(
    moveId: string,
    allowHostBot = false,
  ): Promise<void> {
    const code = this.activeRoomCode;
    const uid = this.requireUid();
    const current = this.latestState;
    if (!code || !current) return;
    if (current.status !== 'playing' || current.turnPhase !== 'choosing_move') return;

    const active = current.players[current.currentPlayerIndex];
    if (!active) return;

    const isMyTurn = active.id === uid;
    const isHostDrivingBot =
      allowHostBot && active.isBot && this.latestRoomMeta?.hostUid === uid;
    if (!isMyTurn && !isHostDrivingBot) return;

    const resolvedMoveId =
      allowHostBot && !moveId
        ? chooseBotMove(current)?.id ?? ''
        : moveId;
    if (!resolvedMoveId) return;

    const next = applyMoveInState(current, resolvedMoveId);
    if (next === current) return;

    await this.commitTurnUpdate(next);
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
    const uid = this.seatId;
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
          this.disconnect();
          this.emit({
            type: 'room:kicked',
            message: 'La sala fue eliminada por el anfitrión.',
          });
          return;
        }
        const raw = snap.data();
        const memberUids = Array.isArray(raw.memberUids)
          ? (raw.memberUids as string[])
          : [];
        if (!memberUids.includes(uid)) {
          this.disconnect();
          this.emit({
            type: 'room:kicked',
            message: 'Fuiste expulsado de la sala por el anfitrión.',
          });
          return;
        }

        const state = docToGameState(raw);
        const hostUid = String(raw.hostUid ?? '');
        this.lastConfirmedServerState = state;

        // Prevent backwards flicker if an older server snapshot arrives while our optimistic write is in flight
        if (
          this.inFlightOptimisticState &&
          shouldIgnoreStaleSnapshot(state, this.inFlightOptimisticState)
        ) {
          return;
        }
        this.inFlightOptimisticState = null;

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
        if (this.activeRoomCode !== code) return;
        const errCode = (error as { code?: string } | null)?.code;
        if (errCode === 'permission-denied') {
          this.latestVoiceRoster = [];
          return;
        }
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
        if (this.activeRoomCode !== code) return;
        const errCode = (error as { code?: string } | null)?.code;
        if (errCode === 'permission-denied') {
          return;
        }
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

    const armWatchdog = () => {
      if (this.botWatchdogTimer !== null) clearTimeout(this.botWatchdogTimer);
      this.botWatchdogTimer = window.setTimeout(() => {
        if (this.lastScheduledBotKey === stepKey && this.latestState) {
          this.lastScheduledBotKey = null;
          this.maybeScheduleHostBot(this.latestState, hostUid, localUid);
        }
      }, 2400);
    };

    if (state.turnPhase === 'waiting_roll') {
      this.botTimer = window.setTimeout(() => {
        armWatchdog();
        void this.handleRollDice(true).catch(() => {
          this.lastScheduledBotKey = null;
        });
      }, 620);
    } else if (state.turnPhase === 'choosing_move') {
      this.botTimer = window.setTimeout(() => {
        const pick = chooseBotMove(this.latestState ?? state);
        if (pick) {
          armWatchdog();
          void this.handleApplyMove(pick.id, true).catch(() => {
            this.lastScheduledBotKey = null;
          });
        }
      }, 680);
    }
  }
}
