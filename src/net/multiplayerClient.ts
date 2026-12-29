import type { ClientMessage, ServerMessage } from './protocol';

type MessageListener = (msg: ServerMessage) => void;
type StatusListener = (connected: boolean) => void;

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<MessageListener>();
  private statusListeners = new Set<StatusListener>();
  private queue: ClientMessage[] = [];
  private closedManually = false;
  private reconnectTimer: number | null = null;
  private connected = false;

  public connect(): Promise<void> {
    this.closedManually = false;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }
    if (this.ws && this.ws.readyState === WebSocket.CONNECTING) {
      return new Promise((resolve) => {
        const onOpen = () => {
          this.ws?.removeEventListener('open', onOpen);
          resolve();
        };
        this.ws?.addEventListener('open', onOpen);
      });
    }

    return new Promise((resolve, reject) => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(url);
      this.ws = ws;

      let settled = false;

      ws.addEventListener('open', () => {
        this.connected = true;
        this.emitStatus(true);
        // Flush queued messages
        while (this.queue.length > 0) {
          const item = this.queue.shift()!;
          ws.send(JSON.stringify(item));
        }
        if (!settled) {
          settled = true;
          resolve();
        }
      });

      ws.addEventListener('message', (ev) => {
        try {
          const parsed = JSON.parse(String(ev.data)) as ServerMessage;
          for (const listener of this.listeners) {
            listener(parsed);
          }
        } catch {
          // Ignore malformed server payload
        }
      });

      ws.addEventListener('close', () => {
        this.connected = false;
        this.emitStatus(false);
        this.ws = null;
        if (!settled) {
          settled = true;
          reject(new Error('No se pudo conectar al servidor de salas.'));
        }
        if (!this.closedManually) {
          this.scheduleReconnect();
        }
      });

      ws.addEventListener('error', () => {
        if (!settled) {
          settled = true;
          reject(new Error('Error de conexión con la sala en línea.'));
        }
      });
    });
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.closedManually) {
        this.connect().catch(() => {
          // Next close triggers retry
        });
      }
    }, 2500);
  }

  public send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    } else {
      this.queue.push(msg);
      this.connect().catch(() => {});
    }
  }

  public onMessage(listener: MessageListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public onStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.connected);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private emitStatus(val: boolean): void {
    for (const cb of this.statusListeners) {
      cb(val);
    }
  }

  public disconnect(): void {
    this.closedManually = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.queue = [];
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.connected = false;
    this.emitStatus(false);
  }
}
