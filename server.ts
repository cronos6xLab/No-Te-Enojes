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
  ws: WebSocket;
  playerId: string | null;
  roomCode: string | null;
}

interface RoomInstance {
  code: string;
  state: GameState;
  clients: Map<string, WebSocket>; // playerId -> ws
  voiceMembers: Map<string, VoiceRosterMember>; // playerId -> voice status
  botTimer: ReturnType<typeof setTimeout> | null;
  lastActivity: number;
}

const rooms = new Map<string, RoomInstance>();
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

function sanitizeName(raw: string | undefined, fallback: string): string {
  const cleaned = (raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 18);
  return cleaned.length > 0 ? cleaned : fallback;
}

function sendMsg(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcastState(room: RoomInstance): void {
  room.lastActivity = Date.now();
  const payload = JSON.stringify({
    type: 'room:state',
    state: room.state,
  } satisfies ServerMessage);
  for (const ws of room.clients.values()) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  }
}

function broadcastVoiceRoster(room: RoomInstance): void {
  const members = Array.from(room.voiceMembers.values());
  const payload = JSON.stringify({
    type: 'rtc:roster',
    members,
  } satisfies ServerMessage);
  for (const ws of room.clients.values()) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  }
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
    // Re-assign host if needed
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
    // Mid-match disconnect: convert departed human cleanly into a Bot so friends can finish the game!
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

// Cleanup stale rooms every 5 minutes
setInterval(() => {
  const cutoff = Date.now() - 1000 * 60 * 45;
  for (const [code, room] of rooms.entries()) {
    if (room.clients.size === 0 || room.lastActivity < cutoff) {
      clearBotTimer(room);
      rooms.delete(code);
    }
  }
}, 1000 * 60 * 5);

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  // Route only /ws upgrades to our game WebSocket server so Vite HMR upgrades pass through untouched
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

  wss.on('connection', (ws) => {
    const conn: ClientConn = { ws, playerId: null, roomCode: null };

    ws.on('message', (raw) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(String(raw)) as ClientMessage;
      } catch {
        sendMsg(ws, { type: 'room:error', message: 'Mensaje inválido' });
        return;
      }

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

        // Fill remaining target seats with Bots by default (friends replace Bots as they join!)
        const populated = changeLobbySettings(initial, {
          targetPlayerCount: targetCount,
          boardArmsMode: mode,
        });

        const room: RoomInstance = {
          code,
          state: { ...populated, boardArms: arms },
          clients: new Map([[playerId, ws]]),
          voiceMembers: new Map(),
          botTimer: null,
          lastActivity: Date.now(),
        };
        rooms.set(code, room);
        conn.playerId = playerId;
        conn.roomCode = code;

        sendMsg(ws, {
          type: 'room:joined',
          playerId,
          state: room.state,
          voiceMembers: [],
        });
        return;
      }

      if (msg.type === 'room:join') {
        const code = String(msg.roomCode ?? '')
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, '')
          .trim();
        if (code.length < 4) {
          sendMsg(ws, {
            type: 'room:error',
            message: 'Ingresa un código de sala válido (5 caracteres).',
          });
          return;
        }
        const room = rooms.get(code);
        if (!room) {
          sendMsg(ws, {
            type: 'room:error',
            message: `No encontramos ninguna sala activa con el código ${code}.`,
          });
          return;
        }
        if (room.state.status !== 'lobby') {
          sendMsg(ws, {
            type: 'room:error',
            message: 'Esta partida ya comenzó. Pide al anfitrión crear una nueva sala.',
          });
          return;
        }

        const humansCount = room.state.players.filter((p) => !p.isBot).length;
        if (humansCount >= 8) {
          sendMsg(ws, {
            type: 'room:error',
            message: 'La sala está llena (máximo 8 jugadores).',
          });
          return;
        }

        removeClientFromRoom(conn);
        const playerId = makePlayerId();
        const name = sanitizeName(msg.playerName, `Jugador ${humansCount + 1}`);

        // Replace an existing Bot seat if available, otherwise expand player count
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
        room.clients.set(playerId, ws);
        conn.playerId = playerId;
        conn.roomCode = code;

        sendMsg(ws, {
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

      // All remaining actions require being in a room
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
        const targetColor = msg.color;
        if (!COLOR_ORDER.includes(targetColor)) return;
        const holder = room.state.players.find((p) => p.color === targetColor);
        // Allow swapping with a bot or taking an unused color
        if (holder && !holder.isBot && holder.id !== actor.id) return;
        const oldColor = actor.color;
        room.state = {
          ...room.state,
          players: room.state.players.map((p) => {
            if (p.id === actor.id) return { ...p, color: targetColor };
            if (holder && p.id === holder.id) return { ...p, color: oldColor };
            return p;
          }),
        };
        broadcastState(room);
        return;
      }

      if (msg.type === 'room:start') {
        if (!actor.isHost || room.state.status !== 'lobby') return;
        if (room.state.players.length < 2) return;
        const freshMarbles = createMarblesForPlayers(room.state.players);
        const first = room.state.players[0];
        room.state = {
          ...room.state,
          status: 'playing',
          marbles: freshMarbles,
          players: room.state.players.map((p) => ({
            ...p,
            captures: 0,
            finishedCount: 0,
            finishOrder: null,
          })),
          currentPlayerIndex: 0,
          turnPhase: 'waiting_roll',
          consecutiveSixes: 0,
          validMoves: [],
          lastMove: null,
          winnerId: null,
          turnCount: 1,
          statusMessage: `Turno de ${first.name}`,
        };
        broadcastState(room);
        scheduleBotIfNeeded(room);
        return;
      }

      if (msg.type === 'room:restart') {
        if (!actor.isHost) return;
        clearBotTimer(room);
        const freshMarbles = createMarblesForPlayers(room.state.players);
        const first = room.state.players[0];
        room.state = {
          ...room.state,
          status: 'playing',
          marbles: freshMarbles,
          players: room.state.players.map((p) => ({
            ...p,
            captures: 0,
            finishedCount: 0,
            finishOrder: null,
          })),
          currentPlayerIndex: 0,
          turnPhase: 'waiting_roll',
          consecutiveSixes: 0,
          validMoves: [],
          lastMove: null,
          winnerId: null,
          turnCount: 1,
          statusMessage: `Nueva partida · Turno de ${first.name}`,
        };
        broadcastState(room);
        scheduleBotIfNeeded(room);
        return;
      }

      if (msg.type === 'game:roll') {
        const active = room.state.players[room.state.currentPlayerIndex];
        if (!active || active.id !== actor.id) return;
        if (room.state.turnPhase !== 'waiting_roll') return;
        room.state = rollDiceInState(room.state);
        broadcastState(room);
        scheduleBotIfNeeded(room);
        return;
      }

      if (msg.type === 'game:move') {
        const active = room.state.players[room.state.currentPlayerIndex];
        if (!active || active.id !== actor.id) return;
        if (room.state.turnPhase !== 'choosing_move') return;
        room.state = applyMoveInState(room.state, msg.moveId);
        broadcastState(room);
        scheduleBotIfNeeded(room);
        return;
      }

      // WebRTC Voice Chat Signaling
      if (msg.type === 'rtc:join') {
        room.voiceMembers.set(actor.id, {
          playerId: actor.id,
          name: actor.name,
          muted: Boolean(msg.muted),
        });
        broadcastVoiceRoster(room);
        return;
      }

      if (msg.type === 'rtc:leave') {
        room.voiceMembers.delete(actor.id);
        broadcastVoiceRoster(room);
        return;
      }

      if (msg.type === 'rtc:mute') {
        const entry = room.voiceMembers.get(actor.id);
        if (entry) {
          entry.muted = Boolean(msg.muted);
          broadcastVoiceRoster(room);
        }
        return;
      }

      if (msg.type === 'rtc:offer') {
        const targetWs = room.clients.get(msg.toPlayerId);
        if (targetWs) {
          sendMsg(targetWs, {
            type: 'rtc:offer',
            fromPlayerId: actor.id,
            sdp: msg.sdp,
          });
        }
        return;
      }

      if (msg.type === 'rtc:answer') {
        const targetWs = room.clients.get(msg.toPlayerId);
        if (targetWs) {
          sendMsg(targetWs, {
            type: 'rtc:answer',
            fromPlayerId: actor.id,
            sdp: msg.sdp,
          });
        }
        return;
      }

      if (msg.type === 'rtc:ice') {
        const targetWs = room.clients.get(msg.toPlayerId);
        if (targetWs) {
          sendMsg(targetWs, {
            type: 'rtc:ice',
            fromPlayerId: actor.id,
            candidate: msg.candidate,
          });
        }
        return;
      }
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
