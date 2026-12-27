import type {
  ClientToServerMsg,
  RacerTelemetryPacket,
  RoomStatePayload,
  RoomSummary,
  ServerToClientMsg,
  TimeOfDay,
  TrackId,
} from './types';

export interface MultiplayerEvents {
  onWelcome?: (playerId: string) => void;
  onStatusChange?: (connected: boolean) => void;
  onRoomsList?: (rooms: RoomSummary[]) => void;
  onRoomState?: (room: RoomStatePayload) => void;
  onRoomLeft?: () => void;
  onRoomError?: (message: string) => void;
  onRaceCountdown?: (goAtMs: number, room: RoomStatePayload) => void;
  onRemoteTelemetry?: (playerId: string, packet: RacerTelemetryPacket, serverTimeMs: number) => void;
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private events: MultiplayerEvents;
  private playerId: string | null = null;
  private closedByUser = false;
  private reconnectTimer = 0;
  private queue: ClientToServerMsg[] = [];

  constructor(events: MultiplayerEvents) {
    this.events = events;
  }

  connect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.closedByUser = false;

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.events.onStatusChange?.(true);
        while (this.queue.length > 0 && ws.readyState === WebSocket.OPEN) {
          const item = this.queue.shift()!;
          ws.send(JSON.stringify(item));
        }
      };

      ws.onmessage = (ev) => {
        let msg: ServerToClientMsg;
        try {
          msg = JSON.parse(String(ev.data)) as ServerToClientMsg;
        } catch {
          return;
        }

        if (msg.type === 'welcome') {
          this.playerId = msg.playerId;
          this.events.onWelcome?.(msg.playerId);
        } else if (msg.type === 'rooms:list') {
          this.events.onRoomsList?.(msg.rooms);
        } else if (msg.type === 'room:state') {
          this.events.onRoomState?.(msg.room);
        } else if (msg.type === 'room:left') {
          this.events.onRoomLeft?.();
        } else if (msg.type === 'room:error') {
          this.events.onRoomError?.(msg.message);
        } else if (msg.type === 'race:countdown') {
          this.events.onRaceCountdown?.(msg.goAtMs, msg.room);
        } else if (msg.type === 'race:state') {
          this.events.onRemoteTelemetry?.(msg.playerId, msg.packet, msg.serverTimeMs);
        }
      };

      ws.onclose = () => {
        this.ws = null;
        this.events.onStatusChange?.(false);
        if (!this.closedByUser) {
          window.clearTimeout(this.reconnectTimer);
          this.reconnectTimer = window.setTimeout(() => this.connect(), 1800);
        }
      };

      ws.onerror = () => {
        // Error fires before close; reconnect happens in onclose
      };
    } catch {
      this.events.onStatusChange?.(false);
    }
  }

  getPlayerId(): string | null {
    return this.playerId;
  }

  private send(msg: ClientToServerMsg): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    } else {
      if (msg.type !== 'race:state') {
        this.queue.push(msg);
      }
      this.connect();
    }
  }

  requestRooms(): void {
    this.send({ type: 'rooms:list' });
  }

  createRoom(name: string, liveryId: string, trackId: TrackId, timeOfDay: TimeOfDay): void {
    this.send({ type: 'room:create', name, liveryId, trackId, timeOfDay });
  }

  joinRoom(code: string, name: string, liveryId: string): void {
    this.send({ type: 'room:join', code, name, liveryId });
  }

  leaveRoom(): void {
    this.send({ type: 'room:leave' });
  }

  updateRoom(patch: {
    trackId?: TrackId;
    timeOfDay?: TimeOfDay;
    fillAi?: boolean;
    liveryId?: string;
    ready?: boolean;
    name?: string;
  }): void {
    this.send({ type: 'room:update', ...patch });
  }

  startRace(): void {
    this.send({ type: 'race:start' });
  }

  returnToLobby(): void {
    this.send({ type: 'race:returnLobby' });
  }

  sendTelemetry(packet: RacerTelemetryPacket): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'race:state', packet }));
    }
  }

  disconnect(): void {
    this.closedByUser = true;
    window.clearTimeout(this.reconnectTimer);
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
