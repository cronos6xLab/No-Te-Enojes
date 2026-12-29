import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import {
  applyMoveInState,
  changeLobbySettings,
  chooseBotMove,
  createGameState,
  createMarblesForPlayers,
  rollDiceInState,
  syncPlayerArms,
} from './src/game/engine.ts';
import { resolveBoardArms } from './src/game/boardGeometry.ts';
import { COLOR_ORDER } from './src/game/types.ts';
import type { GameState, MarbleColorId } from './src/game/types.ts';
import type {
  ClientMessage,
  ServerMessage,
  VoiceRosterMember,
} from './src/net/protocol.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface ClientConn {
  id: string;
  send: (msg: ServerMessage) => void;
  isOpen: () => boolean;
  playerId: string | null;
  roomCode: string | null;
  lastSeen: number;
}

interface HttpSession {
  clientId: string;
  conn: ClientConn;
  sseRes: express.Response | null;
  pendingMessages: ServerMessage[];
  heartbeatTimer: ReturnType<typeof setInterval> | null;
}

interface RoomInstance {
  code: string;
  state: GameState;
  clients: Map<string, ClientConn>; // playerId -> transport-agnostic connection
  voiceMembers: Map<string, VoiceRosterMember>; // playerId -> voice status
  botTimer: ReturnType<typeof setTimeout> | null;
  lastActivity: number;
}

const rooms = new Map<string, RoomInstance>();
const httpSessions = new Map<string, HttpSession>();
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    for (let i = 0; i < 5; i++) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return `N${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

function makePlayerId(): string {
  return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function makeClientId(): string {
  return `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function sanitizeName(raw: string | undefined, fallback: string): string {
  const cleaned = (raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 18);
  return cleaned.length > 0 ? cleaned : fallback;
}

function broadcastMessage(room: RoomInstance, msg: ServerMessage): void {
  room.lastActivity = Date.now();
  for (const client of room.clients.values()) {
    if (client.isOpen()) {
      client.send(msg);
    }
  }
}

function broadcastState(room: RoomInstance): void {
  broadcastMessage(room, {
    type: 'room:state',
    state: room.state,
  });
}

function broadcastVoiceRoster(room: RoomInstance): void {
  const members = Array.from(room.voiceMembers.values());
  broadcastMessage(room, {
    type: 'rtc:roster',
    members,
  });
}

function clearBotTimer(room: RoomInstance): void {
  if (room.botTimer) {
    clearTimeout(room.botTimer);
    room.botTimer = null;
  }
}

function scheduleBotIfNeeded(room: RoomInstance): void {
  clearBotTimer(room);
  if (room.state.status !== 'playing') return;
  const active = room.state.players[room.state.currentPlayerIndex];
  if (!active || !active.isBot) return;

  if (room.state.turnPhase === 'waiting_roll') {
    room.botTimer = setTimeout(() => {
      if (room.state.status !== 'playing') return;
      const cur = room.state.players[room.state.currentPlayerIndex];
      if (!cur || !cur.isBot || room.state.turnPhase !== 'waiting_roll') return;
      room.state = rollDiceInState(room.state);
      broadcastState(room);
      scheduleBotIfNeeded(room);
    }, 850);
  } else if (room.state.turnPhase === 'choosing_move') {
    room.botTimer = setTimeout(() => {
      if (room.state.status !== 'playing') return;
      const cur = room.state.players[room.state.currentPlayerIndex];
      if (!cur || !cur.isBot || room.state.turnPhase !== 'choosing_move') return;
      const chosen = chooseBotMove(room.state);
      if (chosen) {
        room.state = applyMoveInState(room.state, chosen.id);
        broadcastState(room);
        scheduleBotIfNeeded(room);
      }
    }, 950);
  }
}

function removeClientFromRoom(conn: ClientConn): void {
  if (!conn.roomCode || !conn.playerId) return;
  const room = rooms.get(conn.roomCode);
  const leavingId = conn.playerId;
  conn.roomCode = null;
  conn.playerId = null;

  if (!room) return;
  room.clients.delete(leavingId);
  const removedVoice = room.voiceMembers.delete(leavingId);

  if (room.clients.size === 0) {
    clearBotTimer(room);
    rooms.delete(room.code);
    return;
  }

  if (room.state.status === 'lobby') {
    const remaining = room.state.players.filter((p) => p.id !== leavingId);
    if (!remaining.some((p) => p.isHost && !p.isBot)) {
      const nextHuman = remaining.find((p) => !p.isBot);
      if (nextHuman) nextHuman.isHost = true;
    }
    const nextTarget = Math.max(2, room.state.targetPlayerCount);
    const nextArms = resolveBoardArms(nextTarget, room.state.boardArmsMode);
    room.state = changeLobbySettings(
      {
        ...room.state,
        players: syncPlayerArms(remaining, nextArms),
      },
      { targetPlayerCount: nextTarget },
    );
  } else {
    room.state = {
      ...room.state,
      players: room.state.players.map((p) =>
        p.id === leavingId
          ? {
              ...p,
              isBot: true,
              connected: false,
              name: p.name.includes('(Bot)') ? p.name : `${p.name} (Bot)`,
            }
          : p,
      ),
    };
    if (!room.state.players.some((p) => p.isHost && !p.isBot)) {
      const nextHuman = room.state.players.find((p) => !p.isBot);
      if (nextHuman) nextHuman.isHost = true;
    }
    scheduleBotIfNeeded(room);
  }

  if (removedVoice) broadcastVoiceRoster(room);
  broadcastState(room);
}

function getOrCreateHttpSession(requestedId?: string): HttpSession {
  const existingId =
    typeof requestedId === 'string' && requestedId.trim().length > 0
      ? requestedId.trim().slice(0, 48)
      : '';
  if (existingId && httpSessions.has(existingId)) {
    const sess = httpSessions.get(existingId)!;
    sess.conn.lastSeen = Date.now();
    return sess;
  }

  const clientId = existingId || makeClientId();
  const session: HttpSession = {
    clientId,
    sseRes: null,
    pendingMessages: [],
    heartbeatTimer: null,
    conn: {
      id: clientId,
      playerId: null,
      roomCode: null,
      lastSeen: Date.now(),
      isOpen: () => true,
      send: (msg: ServerMessage) => {
        if (session.sseRes && !session.sseRes.writableEnded) {
          try {
            session.sseRes.write(`data: ${JSON.stringify(msg)}\n\n`);
            return;
          } catch {
            // Fall through to queue if stream write fails
          }
        }
        session.pendingMessages.push(msg);
        if (session.pendingMessages.length > 100) {
          session.pendingMessages.shift();
        }
      },
    },
  };
  httpSessions.set(clientId, session);
  return session;
}

function handleClientMessage(conn: ClientConn, msg: ClientMessage): void {
  conn.lastSeen = Date.now();

  if (msg.type === 'room:create') {
    removeClientFromRoom(conn);
    const code = generateRoomCode();
    const playerId = makePlayerId();
    const name = sanitizeName(msg.playerName, 'Anfitrión');
    const targetCount = Math.max(2, Math.min(8, msg.targetPlayerCount ?? 4));
    const mode = msg.boardArmsMode ?? 'auto';
    const arms = resolveBoardArms(targetCount, mode);

    const initial = createGameState({
      roomCode: code,
      targetPlayerCount: targetCount,
      boardArmsMode: mode,
      boardFinish: msg.boardFinish ?? 'birch',
      status: 'lobby',
      players: [
        {
          id: playerId,
          name,
          color: COLOR_ORDER[0],
          armIndex: 0,
          isBot: false,
          isHost: true,
          connected: true,
          captures: 0,
          finishedCount: 0,
          finishOrder: null,
        },
      ],
    });

    const populated = changeLobbySettings(initial, {
      targetPlayerCount: targetCount,
      boardArmsMode: mode,
    });

    const room: RoomInstance = {
      code,
      state: { ...populated, boardArms: arms },
      clients: new Map([[playerId, conn]]),
      voiceMembers: new Map(),
      botTimer: null,
      lastActivity: Date.now(),
    };
    rooms.set(code, room);
    conn.playerId = playerId;
    conn.roomCode = code;

    conn.send({
      type: 'room:joined',
      playerId,
      state: room.state,
      voiceMembers: [],
    });
    return;
  }

  if (msg.type === 'room:join') {
    const code = (msg.roomCode ?? '').toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) {
      conn.send({
        type: 'room:error',
        message: `No se encontró la sala "${code}". Verifica el código.`,
      });
      return;
    }
    if (room.state.status !== 'lobby') {
      conn.send({
        type: 'room:error',
        message: 'Esta partida ya comenzó. Pide al anfitrión crear una nueva sala.',
      });
      return;
    }

    const humansCount = room.state.players.filter((p) => !p.isBot).length;
    if (humansCount >= 8) {
      conn.send({
        type: 'room:error',
        message: 'La sala está llena (máximo 8 jugadores).',
      });
      return;
    }

    removeClientFromRoom(conn);
    const playerId = makePlayerId();
    const name = sanitizeName(msg.playerName, `Jugador ${humansCount + 1}`);

    const nextPlayers = room.state.players.map((p) => ({ ...p }));
    const botIdx = nextPlayers.findIndex((p) => p.isBot);
    if (botIdx !== -1) {
      nextPlayers[botIdx] = {
        ...nextPlayers[botIdx],
        id: playerId,
        name,
        isBot: false,
        connected: true,
      };
    } else {
      const used = new Set(nextPlayers.map((p) => p.color));
      const color: MarbleColorId =
        COLOR_ORDER.find((c) => !used.has(c)) ?? COLOR_ORDER[0];
      nextPlayers.push({
        id: playerId,
        name,
        color,
        armIndex: 0,
        isBot: false,
        isHost: false,
        connected: true,
        captures: 0,
        finishedCount: 0,
        finishOrder: null,
      });
    }

    const nextTarget = Math.max(room.state.targetPlayerCount, nextPlayers.length);
    const nextArms = resolveBoardArms(nextTarget, room.state.boardArmsMode);
    const synced = syncPlayerArms(nextPlayers, nextArms);
    room.state = {
      ...room.state,
      targetPlayerCount: nextTarget,
      boardArms: nextArms,
      players: synced,
      marbles: createMarblesForPlayers(synced),
    };
    room.clients.set(playerId, conn);
    conn.playerId = playerId;
    conn.roomCode = code;

    conn.send({
      type: 'room:joined',
      playerId,
      state: room.state,
      voiceMembers: Array.from(room.voiceMembers.values()),
    });
    broadcastState(room);
    return;
  }

  if (msg.type === 'room:leave') {
    removeClientFromRoom(conn);
    return;
  }

  // Remaining actions require an active room membership
  if (!conn.roomCode || !conn.playerId) return;
  const room = rooms.get(conn.roomCode);
  if (!room) return;
  const actor = room.state.players.find((p) => p.id === conn.playerId);
  if (!actor) return;

  if (msg.type === 'room:settings') {
    if (!actor.isHost || room.state.status !== 'lobby') return;
    room.state = changeLobbySettings(room.state, {
      targetPlayerCount: msg.targetPlayerCount,
      boardArmsMode: msg.boardArmsMode,
      boardFinish: msg.boardFinish,
      rules: msg.rules,
    });
    broadcastState(room);
    return;
  }

  if (msg.type === 'room:pick_color') {
    if (room.state.status !== 'lobby') return;
    const desired = msg.color;
    if (!COLOR_ORDER.includes(desired)) return;

    const holder = room.state.players.find(
      (p) => p.color === desired && p.id !== actor.id,
    );
    if (holder && !holder.isBot) {
      conn.send({
        type: 'room:error',
        message: 'Ese color ya está elegido por otro jugador.',
      });
      return;
    }

    const oldColor = actor.color;
    room.state = {
      ...room.state,
      players: room.state.players.map((p) => {
        if (p.id === actor.id) return { ...p, color: desired };
        if (holder && p.id === holder.id) return { ...p, color: oldColor };
        return p;
      }),
    };
    broadcastState(room);
    return;
  }

  if (msg.type === 'room:start') {
    if (!actor.isHost || room.state.status !== 'lobby') return;
    const first = room.state.players[0];
    room.state = {
      ...room.state,
      status: 'playing',
      currentPlayerIndex: 0,
      turnPhase: 'waiting_roll',
      diceValue: 6,
      diceRollSeq: 0,
      consecutiveSixes: 0,
      validMoves: [],
      lastMove: null,
      winnerId: null,
      turnCount: 1,
      marbles: createMarblesForPlayers(room.state.players),
      players: room.state.players.map((p) => ({
        ...p,
        captures: 0,
        finishedCount: 0,
        finishOrder: null,
      })),
      statusMessage: `Turno de ${first?.name ?? 'Jugador 1'}`,
    };
    broadcastState(room);
    scheduleBotIfNeeded(room);
    return;
  }

  if (msg.type === 'room:restart') {
    if (!actor.isHost) return;
    clearBotTimer(room);
    const first = room.state.players[0];
    room.state = {
      ...room.state,
      status: 'playing',
      currentPlayerIndex: 0,
      turnPhase: 'waiting_roll',
      diceValue: 6,
      diceRollSeq: 0,
      consecutiveSixes: 0,
      validMoves: [],
      lastMove: null,
      winnerId: null,
      turnCount: 1,
      marbles: createMarblesForPlayers(room.state.players),
      players: room.state.players.map((p) => ({
        ...p,
        captures: 0,
        finishedCount: 0,
        finishOrder: null,
      })),
      statusMessage: `Nueva partida · Turno de ${first?.name ?? 'Jugador 1'}`,
    };
    broadcastState(room);
    scheduleBotIfNeeded(room);
    return;
  }

  if (msg.type === 'game:roll') {
    if (room.state.status !== 'playing' || room.state.turnPhase !== 'waiting_roll') {
      return;
    }
    const active = room.state.players[room.state.currentPlayerIndex];
    if (!active || active.id !== actor.id) return;

    room.state = rollDiceInState(room.state);
    broadcastState(room);
    scheduleBotIfNeeded(room);
    return;
  }

  if (msg.type === 'game:move') {
    if (room.state.status !== 'playing' || room.state.turnPhase !== 'choosing_move') {
      return;
    }
    const active = room.state.players[room.state.currentPlayerIndex];
    if (!active || active.id !== actor.id) return;

    room.state = applyMoveInState(room.state, msg.moveId);
    broadcastState(room);
    scheduleBotIfNeeded(room);
    return;
  }

  // WebRTC Peer-to-Peer Voice Chat Signaling
  if (msg.type === 'rtc:join') {
    room.voiceMembers.set(actor.id, {
      playerId: actor.id,
      name: actor.name,
      muted: false,
    });
    broadcastVoiceRoster(room);
    return;
  }

  if (msg.type === 'rtc:leave') {
    if (room.voiceMembers.delete(actor.id)) {
      broadcastVoiceRoster(room);
    }
    return;
  }

  if (msg.type === 'rtc:mute') {
    const existing = room.voiceMembers.get(actor.id);
    if (existing) {
      existing.muted = Boolean(msg.muted);
      broadcastVoiceRoster(room);
    }
    return;
  }

  if (msg.type === 'rtc:offer') {
    const targetConn = room.clients.get(msg.toPlayerId);
    if (targetConn && targetConn.isOpen()) {
      targetConn.send({
        type: 'rtc:offer',
        fromPlayerId: actor.id,
        sdp: msg.sdp,
      });
    }
    return;
  }

  if (msg.type === 'rtc:answer') {
    const targetConn = room.clients.get(msg.toPlayerId);
    if (targetConn && targetConn.isOpen()) {
      targetConn.send({
        type: 'rtc:answer',
        fromPlayerId: actor.id,
        sdp: msg.sdp,
      });
    }
    return;
  }

  if (msg.type === 'rtc:ice') {
    const targetConn = room.clients.get(msg.toPlayerId);
    if (targetConn && targetConn.isOpen()) {
      targetConn.send({
        type: 'rtc:ice',
        fromPlayerId: actor.id,
        candidate: msg.candidate,
      });
    }
    return;
  }
}

// Cleanup stale rooms & idle HTTP sessions
setInterval(() => {
  const now = Date.now();
  const httpCutoff = now - 1000 * 60;
  for (const [id, session] of httpSessions.entries()) {
    const hasLiveSse = session.sseRes != null && !session.sseRes.writableEnded;
    if (!hasLiveSse && session.conn.lastSeen < httpCutoff) {
      if (session.heartbeatTimer) clearInterval(session.heartbeatTimer);
      removeClientFromRoom(session.conn);
      httpSessions.delete(id);
    }
  }

  const roomCutoff = now - 1000 * 60 * 45;
  for (const [code, room] of rooms.entries()) {
    if (room.clients.size === 0 || room.lastActivity < roomCutoff) {
      clearBotTimer(room);
      rooms.delete(code);
    }
  }
}, 1000 * 30);

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  // Route only /ws upgrades to our game WebSocket server so Vite WS upgrades pass through untouched
  server.on('upgrade', (req, socket, head) => {
    const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    if (pathname === '/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    }
  });

  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, activeRooms: rooms.size });
  });

  app.get('/api/rooms/:code', (req, res) => {
    const code = String(req.params.code ?? '').toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ exists: false, message: 'Sala no encontrada' });
      return;
    }
    res.json({
      exists: true,
      roomCode: room.code,
      status: room.state.status,
      boardArms: room.state.boardArms,
      playerCount: room.state.players.length,
      humanCount: room.state.players.filter((p) => !p.isBot).length,
    });
  });

  // --- HTTP + SSE Real-Time Transport Endpoints (Automatic fallback when proxies block WebSockets) ---
  app.post('/api/rt/session', (req, res) => {
    const requestedId =
      typeof req.body?.clientId === 'string' ? req.body.clientId : undefined;
    const session = getOrCreateHttpSession(requestedId);
    res.json({ ok: true, clientId: session.clientId });
  });

  app.get('/api/rt/events', (req, res) => {
    const clientId = String(req.query.clientId ?? '').trim();
    if (!clientId) {
      res.status(400).json({ error: 'clientId requerido' });
      return;
    }
    const session = getOrCreateHttpSession(clientId);

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    if (session.heartbeatTimer) {
      clearInterval(session.heartbeatTimer);
    }
    session.sseRes = res;
    session.conn.lastSeen = Date.now();
    res.write(': connected\n\n');

    // Drain any queued messages immediately
    while (session.pendingMessages.length > 0) {
      const queued = session.pendingMessages.shift()!;
      res.write(`data: ${JSON.stringify(queued)}\n\n`);
    }

    session.heartbeatTimer = setInterval(() => {
      if (!res.writableEnded) {
        session.conn.lastSeen = Date.now();
        res.write(': ping\n\n');
      }
    }, 15000);

    req.on('close', () => {
      if (session.sseRes === res) {
        session.sseRes = null;
      }
      if (session.heartbeatTimer) {
        clearInterval(session.heartbeatTimer);
        session.heartbeatTimer = null;
      }
    });
  });

  app.get('/api/rt/poll', (req, res) => {
    const clientId = String(req.query.clientId ?? '').trim();
    if (!clientId) {
      res.status(400).json({ ok: false, messages: [] });
      return;
    }
    const session = getOrCreateHttpSession(clientId);
    session.conn.lastSeen = Date.now();
    const messages = session.pendingMessages.splice(0, session.pendingMessages.length);
    res.json({ ok: true, messages });
  });

  app.post('/api/rt/send', (req, res) => {
    const clientId =
      typeof req.body?.clientId === 'string' ? req.body.clientId.trim() : '';
    const msg = req.body?.message as ClientMessage | undefined;
    if (!clientId || !msg || typeof msg.type !== 'string') {
      res.status(400).json({ ok: false, error: 'Solicitud inválida' });
      return;
    }
    const session = getOrCreateHttpSession(clientId);
    handleClientMessage(session.conn, msg);

    // If SSE is not attached, return any immediate responses synchronously for <30ms UX!
    const messages =
      session.sseRes && !session.sseRes.writableEnded
        ? []
        : session.pendingMessages.splice(0, session.pendingMessages.length);
    res.json({ ok: true, messages });
  });

  app.post('/api/rt/disconnect', (req, res) => {
    const clientId =
      typeof req.body?.clientId === 'string' ? req.body.clientId.trim() : '';
    if (clientId) {
      const session = httpSessions.get(clientId);
      if (session) {
        if (session.heartbeatTimer) clearInterval(session.heartbeatTimer);
        removeClientFromRoom(session.conn);
        httpSessions.delete(clientId);
      }
    }
    res.json({ ok: true });
  });

  // --- Native WebSocket Real-Time Transport ---
  wss.on('connection', (ws) => {
    const conn: ClientConn = {
      id: makeClientId(),
      playerId: null,
      roomCode: null,
      lastSeen: Date.now(),
      isOpen: () => ws.readyState === WebSocket.OPEN,
      send: (msg: ServerMessage) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(msg));
        }
      },
    };

    ws.on('message', (raw) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(String(raw)) as ClientMessage;
      } catch {
        conn.send({ type: 'room:error', message: 'Mensaje inválido' });
        return;
      }
      handleClientMessage(conn, msg);
    });

    ws.on('close', () => {
      removeClientFromRoom(conn);
    });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: {
          server,
        },
        hmr: process.env.DISABLE_HMR === 'true' ? false : true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT ?? 3000);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`No te Enojes 3D server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
