import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import type {
  ClientToServerMsg,
  RacerTelemetryPacket,
  RoomPlayerInfo,
  RoomStatePayload,
  RoomSummary,
  ServerToClientMsg,
  TimeOfDay,
  TrackId,
} from './src/game/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MAX_PLAYERS = 4;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

interface RoomPlayerRecord extends RoomPlayerInfo {
  ws: WebSocket;
}

interface RoomRecord {
  code: string;
  trackId: TrackId;
  timeOfDay: TimeOfDay;
  totalLaps: number;
  status: 'lobby' | 'countdown' | 'racing' | 'finished';
  goAtMs: number | null;
  fillAi: boolean;
  players: Map<string, RoomPlayerRecord>;
}

const rooms = new Map<string, RoomRecord>();
const socketToPlayer = new Map<WebSocket, { playerId: string; roomCode: string | null }>();
let nextPlayerSeq = 1;

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return `R${Math.floor(100 + Math.random() * 900)}`;
}

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Driver';
  const cleaned = raw.trim().replace(/[^\w\s-]/g, '').slice(0, 16);
  return cleaned.length > 0 ? cleaned : 'Driver';
}

function isValidTrackId(v: unknown): v is TrackId {
  return v === 'coastal' || v === 'alpine';
}

function isValidTimeOfDay(v: unknown): v is TimeOfDay {
  return v === 'golden' || v === 'twilight';
}

const VALID_LIVERIES = new Set([
  'crimson',
  'papaya',
  'emerald',
  'silver',
  'obsidian-gle',
  'selenite-gle',
  'gemini-x1',
  'chiron-300',
  'gtr-nismo',
  'utopia-silver',
]);

function isValidLiveryId(v: unknown): v is string {
  return typeof v === 'string' && VALID_LIVERIES.has(v);
}

function sendJson(ws: WebSocket, msg: ServerToClientMsg): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function serializeRoom(room: RoomRecord): RoomStatePayload {
  const players: RoomPlayerInfo[] = Array.from(room.players.values())
    .sort((a, b) => a.slotIdx - b.slotIdx)
    .map((p) => ({
      id: p.id,
      name: p.name,
      liveryId: p.liveryId,
      slotIdx: p.slotIdx,
      ready: p.ready,
      isHost: p.isHost,
      connected: p.ws.readyState === WebSocket.OPEN,
    }));

  return {
    code: room.code,
    trackId: room.trackId,
    timeOfDay: room.timeOfDay,
    totalLaps: room.totalLaps,
    status: room.status,
    goAtMs: room.goAtMs,
    players,
    fillAi: room.fillAi,
  };
}

function getRoomSummaries(): RoomSummary[] {
  const list: RoomSummary[] = [];
  for (const room of rooms.values()) {
    if (room.players.size === 0) continue;
    const host = Array.from(room.players.values()).find((p) => p.isHost);
    list.push({
      code: room.code,
      trackId: room.trackId,
      timeOfDay: room.timeOfDay,
      playerCount: room.players.size,
      maxPlayers: MAX_PLAYERS,
      status: room.status === 'lobby' ? 'lobby' : 'racing',
      hostName: host?.name ?? 'Driver',
    });
  }
  return list;
}

function broadcastRoomList(): void {
  const payload: ServerToClientMsg = { type: 'rooms:list', rooms: getRoomSummaries() };
  for (const [ws, meta] of socketToPlayer.entries()) {
    if (!meta.roomCode) {
      sendJson(ws, payload);
    }
  }
}

function broadcastToRoom(room: RoomRecord, msg: ServerToClientMsg, excludeId?: string): void {
  const serialized = JSON.stringify(msg);
  for (const player of room.players.values()) {
    if (excludeId && player.id === excludeId) continue;
    if (player.ws.readyState === WebSocket.OPEN) {
      player.ws.send(serialized);
    }
  }
}

function assignNextSlot(room: RoomRecord): number {
  const used = new Set<number>();
  for (const p of room.players.values()) used.add(p.slotIdx);
  for (let i = 0; i < MAX_PLAYERS; i++) {
    if (!used.has(i)) return i;
  }
  return room.players.size;
}

function leaveCurrentRoom(ws: WebSocket): void {
  const meta = socketToPlayer.get(ws);
  if (!meta || !meta.roomCode) return;

  const room = rooms.get(meta.roomCode);
  meta.roomCode = null;
  if (!room) return;

  const leaving = room.players.get(meta.playerId);
  room.players.delete(meta.playerId);

  if (room.players.size === 0) {
    rooms.delete(room.code);
  } else {
    if (leaving?.isHost) {
      const nextHost = Array.from(room.players.values()).sort((a, b) => a.slotIdx - b.slotIdx)[0];
      if (nextHost) {
        nextHost.isHost = true;
      }
    }
    broadcastToRoom(room, { type: 'room:state', room: serializeRoom(room) });
  }

  broadcastRoomList();
}

function clampFinite(n: unknown, min: number, max: number, fallback = 0): number {
  if (typeof n !== 'number' || !Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeTelemetry(id: string, raw: RacerTelemetryPacket): RacerTelemetryPacket {
  return {
    id,
    x: clampFinite(raw.x, -800, 800, 0),
    y: clampFinite(raw.y, -50, 180, 0),
    z: clampFinite(raw.z, -800, 800, 0),
    vx: clampFinite(raw.vx, -120, 120, 0),
    vz: clampFinite(raw.vz, -120, 120, 0),
    heading: clampFinite(raw.heading, -Math.PI * 100, Math.PI * 100, 0),
    speed: clampFinite(raw.speed, -40, 120, 0),
    steerAngle: clampFinite(raw.steerAngle, -1, 1, 0),
    braking: Boolean(raw.braking),
    isBoosting: Boolean(raw.isBoosting),
    isDrifting: Boolean(raw.isDrifting),
    lap: Math.max(1, Math.min(20, Math.floor(clampFinite(raw.lap, 1, 20, 1)))),
    totalProgress: clampFinite(raw.totalProgress, -2, 150, 0),
    finished: Boolean(raw.finished),
    finishTimeMs:
      typeof raw.finishTimeMs === 'number' && Number.isFinite(raw.finishTimeMs)
        ? Math.max(0, raw.finishTimeMs)
        : null,
    bestLapMs:
      typeof raw.bestLapMs === 'number' && Number.isFinite(raw.bestLapMs)
        ? Math.max(0, raw.bestLapMs)
        : null,
  };
}

async function startServer(): Promise<void> {
  const app = express();
  const isProd = process.env.NODE_ENV === 'production';

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size });
  });

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  } else {
    // In middleware mode without an HMR WebSocket port exposed, serve a clean
    // /@vite/client shim so CSS injection works without throwing at @vite/client:234.
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  return url.includes('?') ? url + '&' + queryToInject : url + '?' + queryToInject;
}
export class ErrorOverlay extends HTMLElement {}
`);
    });
    // Prevent browsers (especially Safari) from keeping stale immutable React chunks
    // across dev restarts / dep re-optimizations when HMR is disabled.
    app.use((req, res, next) => {
      if (req.url.startsWith('/node_modules/.vite/deps/')) {
        const origSetHeader = res.setHeader.bind(res);
        res.setHeader = ((name: string, value: number | string | readonly string[]) => {
          if (name.toLowerCase() === 'cache-control') {
            return origSetHeader(name, 'no-store');
          }
          return origSetHeader(name, value);
        }) as typeof res.setHeader;
      }
      next();
    });
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const playerId = `p_${nextPlayerSeq++}_${Math.random().toString(36).slice(2, 6)}`;
    socketToPlayer.set(ws, { playerId, roomCode: null });
    sendJson(ws, { type: 'welcome', playerId });
    sendJson(ws, { type: 'rooms:list', rooms: getRoomSummaries() });

    ws.on('message', (data) => {
      const meta = socketToPlayer.get(ws);
      if (!meta) return;

      let msg: ClientToServerMsg;
      try {
        msg = JSON.parse(String(data)) as ClientToServerMsg;
      } catch {
        return;
      }

      if (msg.type === 'rooms:list') {
        sendJson(ws, { type: 'rooms:list', rooms: getRoomSummaries() });
        return;
      }

      if (msg.type === 'room:create') {
        leaveCurrentRoom(ws);
        const code = generateRoomCode();
        const player: RoomPlayerRecord = {
          id: meta.playerId,
          name: sanitizeName(msg.name),
          liveryId: isValidLiveryId(msg.liveryId) ? msg.liveryId : 'crimson',
          slotIdx: 0,
          ready: true,
          isHost: true,
          connected: true,
          ws,
        };
        const room: RoomRecord = {
          code,
          trackId: isValidTrackId(msg.trackId) ? msg.trackId : 'coastal',
          timeOfDay: isValidTimeOfDay(msg.timeOfDay) ? msg.timeOfDay : 'golden',
          totalLaps: 3,
          status: 'lobby',
          goAtMs: null,
          fillAi: true,
          players: new Map([[player.id, player]]),
        };
        rooms.set(code, room);
        meta.roomCode = code;
        sendJson(ws, { type: 'room:state', room: serializeRoom(room) });
        broadcastRoomList();
        return;
      }

      if (msg.type === 'room:join') {
        const code = String(msg.code || '').trim().toUpperCase();
        const room = rooms.get(code);
        if (!room) {
          sendJson(ws, { type: 'room:error', message: `Room ${code || '?'} not found.` });
          return;
        }
        if (room.players.size >= MAX_PLAYERS) {
          sendJson(ws, { type: 'room:error', message: `Room ${code} is full (4/4).` });
          return;
        }
        if (room.status !== 'lobby') {
          sendJson(ws, { type: 'room:error', message: `Race already in progress in ${code}.` });
          return;
        }
        leaveCurrentRoom(ws);
        const slotIdx = assignNextSlot(room);
        const player: RoomPlayerRecord = {
          id: meta.playerId,
          name: sanitizeName(msg.name),
          liveryId: isValidLiveryId(msg.liveryId) ? msg.liveryId : 'papaya',
          slotIdx,
          ready: true,
          isHost: false,
          connected: true,
          ws,
        };
        room.players.set(player.id, player);
        meta.roomCode = code;
        broadcastToRoom(room, { type: 'room:state', room: serializeRoom(room) });
        broadcastRoomList();
        return;
      }

      if (msg.type === 'room:leave') {
        leaveCurrentRoom(ws);
        sendJson(ws, { type: 'room:left' });
        sendJson(ws, { type: 'rooms:list', rooms: getRoomSummaries() });
        return;
      }

      if (!meta.roomCode) return;
      const room = rooms.get(meta.roomCode);
      if (!room) return;
      const player = room.players.get(meta.playerId);
      if (!player) return;

      if (msg.type === 'room:update') {
        if (player.isHost) {
          if (isValidTrackId(msg.trackId)) room.trackId = msg.trackId;
          if (isValidTimeOfDay(msg.timeOfDay)) room.timeOfDay = msg.timeOfDay;
          if (typeof msg.fillAi === 'boolean') room.fillAi = msg.fillAi;
        }
        if (isValidLiveryId(msg.liveryId)) player.liveryId = msg.liveryId;
        if (typeof msg.name === 'string') player.name = sanitizeName(msg.name);
        if (typeof msg.ready === 'boolean') player.ready = msg.ready;
        broadcastToRoom(room, { type: 'room:state', room: serializeRoom(room) });
        broadcastRoomList();
        return;
      }

      if (msg.type === 'race:start') {
        if (!player.isHost) return;
        room.status = 'countdown';
        room.goAtMs = Date.now() + 3300;
        const payload = serializeRoom(room);
        broadcastToRoom(room, { type: 'race:countdown', goAtMs: room.goAtMs, room: payload });
        broadcastRoomList();
        setTimeout(() => {
          if (rooms.get(room.code) === room && room.status === 'countdown') {
            room.status = 'racing';
          }
        }, 3300);
        return;
      }

      if (msg.type === 'race:returnLobby') {
        if (!player.isHost) return;
        room.status = 'lobby';
        room.goAtMs = null;
        broadcastToRoom(room, { type: 'room:state', room: serializeRoom(room) });
        broadcastRoomList();
        return;
      }

      if (msg.type === 'race:state') {
        const rawId = msg.packet && typeof msg.packet.id === 'string' ? msg.packet.id : '';
        const targetId =
          player.isHost && /^mp-ai-[0-3]$/.test(rawId) ? rawId : player.id;
        const cleanPacket = sanitizeTelemetry(targetId, msg.packet);
        broadcastToRoom(
          room,
          {
            type: 'race:state',
            playerId: player.id,
            packet: cleanPacket,
            serverTimeMs: Date.now(),
          },
          player.id,
        );
      }
    });

    ws.on('close', () => {
      leaveCurrentRoom(ws);
      socketToPlayer.delete(ws);
    });

    ws.on('error', () => {
      leaveCurrentRoom(ws);
      socketToPlayer.delete(ws);
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Apex Circuit server listening on http://localhost:${PORT}`);
  });
}

void startServer();
