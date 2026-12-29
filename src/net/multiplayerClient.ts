import type { ClientMessage, ServerMessage } from './protocol';

type MessageListener = (msg: ServerMessage) => void;
type StatusListener = (connected: boolean) => void;
type TransportMode = 'none' | 'ws' | 'http';

export class MultiplayerClient {
  private mode: TransportMode = 'none';
  private ws: WebSocket | null = null;
  private eventSource: EventSource | null = null;
  private httpClientId: string | null = null;
  private pollTimer: number | null = null;
  private sseOpen = false;

  private listeners = new Set<MessageListener>();
  private statusListeners = new Set<StatusListener>();
  private queue: ClientMessage[] = [];
  private closedManually = false;
  private reconnectTimer: number | null = null;
  private connected = false;
  private connectPromise: Promise<void> | null = null;

  public connect(): Promise<void> {
    this.closedManually = false;
    if (this.connected) {
      return Promise.resolve();
    }
    if (this.connectPromise) {
      return this.connectPromise;
    }

    this.connectPromise = this.establishConnection().finally(() => {
      this.connectPromise = null;
    });
    return this.connectPromise;
  }

  private async establishConnection(): Promise<void> {
    // 1. Try fast native WebSocket (/ws) first with a short timeout
    try {
      await this.connectWebSocket(1800);
      this.mode = 'ws';
      this.connected = true;
      this.emitStatus(true);
      this.flushQueue();
      return;
    } catch {
      // Proxy or iframe blocked/failed WS upgrade — transparently switch to HTTPS + SSE/Poll!
    }

    // 2. Fallback to HTTPS Session + SSE push + adaptive poll (always works behind Cloud Run & iframe proxies)
    await this.connectHttpTransport();
    this.mode = 'http';
    this.connected = true;
    this.emitStatus(true);
    this.flushQueue();
  }

  private connectWebSocket(timeoutMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws`;

      let ws: WebSocket;
      try {
        ws = new WebSocket(url);
      } catch (err) {
        reject(err);
        return;
      }

      let settled = false;
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            ws.close();
          } catch {
            // ignore
          }
          reject(new Error('WS timeout'));
        }
      }, timeoutMs);

      ws.addEventListener('open', () => {
        window.clearTimeout(timer);
        if (settled) {
          ws.close();
          return;
        }
        settled = true;
        this.ws = ws;
        resolve();
      });

      ws.addEventListener('message', (ev) => {
        try {
          const parsed = JSON.parse(String(ev.data)) as ServerMessage;
          this.dispatchMessage(parsed);
        } catch {
          // Ignore malformed server payload
        }
      });

      ws.addEventListener('close', () => {
        window.clearTimeout(timer);
        if (!settled) {
          settled = true;
          reject(new Error('WS closed before open'));
          return;
        }
        if (this.ws === ws) {
          this.ws = null;
          this.connected = false;
          this.mode = 'none';
          this.emitStatus(false);
          if (!this.closedManually) {
            this.scheduleReconnect();
          }
        }
      });

      ws.addEventListener('error', () => {
        window.clearTimeout(timer);
        if (!settled) {
          settled = true;
          reject(new Error('WS handshake error'));
        }
      });
    });
  }

  private async connectHttpTransport(): Promise<void> {
    const res = await fetch('/api/rt/session', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId: this.httpClientId ?? undefined }),
    });
    if (!res.ok) {
      throw new Error('No se pudo establecer conexión con el servidor de salas.');
    }
    const data = (await res.json()) as { ok?: boolean; clientId?: string };
    if (!data.clientId) {
      throw new Error('Respuesta inválida del servidor de salas.');
    }
    this.httpClientId = data.clientId;
    this.openEventStream(data.clientId);
    this.startSafetyPoller(data.clientId);
  }

  private openEventStream(clientId: string): void {
    this.closeEventStream();
    if (typeof EventSource === 'undefined') return;

    try {
      const es = new EventSource(
        `/api/rt/events?clientId=${encodeURIComponent(clientId)}`,
        { withCredentials: true },
      );
      this.eventSource = es;

      es.addEventListener('open', () => {
        this.sseOpen = true;
      });

      es.addEventListener('message', (ev) => {
        try {
          const parsed = JSON.parse(String(ev.data)) as ServerMessage;
          this.dispatchMessage(parsed);
        } catch {
          // ignore
        }
      });

      es.addEventListener('error', () => {
        this.sseOpen = false;
        // Safety poller automatically keeps room state in sync while SSE retries or if proxy buffers SSE
      });
    } catch {
      this.sseOpen = false;
    }
  }

  private closeEventStream(): void {
    this.sseOpen = false;
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
  }

  private startSafetyPoller(clientId: string): void {
    this.stopSafetyPoller();
    const tick = async () => {
      if (this.closedManually || this.mode !== 'http' || this.httpClientId !== clientId) {
        return;
      }
      // Poll fast (650ms) when SSE isn't open; gentle keepalive check (4000ms) when SSE is active
      if (!this.sseOpen) {
        try {
          const res = await fetch(
            `/api/rt/poll?clientId=${encodeURIComponent(clientId)}`,
            { credentials: 'same-origin', cache: 'no-store' },
          );
          if (res.ok) {
            const data = (await res.json()) as { messages?: ServerMessage[] };
            if (Array.isArray(data.messages)) {
              for (const m of data.messages) {
                this.dispatchMessage(m);
              }
            }
          }
        } catch {
          // Retry on next tick
        }
      }
      if (!this.closedManually && this.mode === 'http') {
        this.pollTimer = window.setTimeout(tick, this.sseOpen ? 4000 : 650);
      }
    };
    this.pollTimer = window.setTimeout(tick, 650);
  }

  private stopSafetyPoller(): void {
    if (this.pollTimer !== null) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private flushQueue(): void {
    while (this.queue.length > 0 && this.connected) {
      const item = this.queue.shift()!;
      this.transmitMessage(item);
    }
  }

  private transmitMessage(msg: ClientMessage): void {
    if (this.mode === 'ws' && this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
      return;
    }

    if (this.mode === 'http' && this.httpClientId) {
      const clientId = this.httpClientId;
      fetch('/api/rt/send', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId, message: msg }),
      })
        .then(async (res) => {
          if (!res.ok) return;
          const data = (await res.json()) as { messages?: ServerMessage[] };
          if (Array.isArray(data.messages)) {
            for (const m of data.messages) {
              this.dispatchMessage(m);
            }
          }
        })
        .catch(() => {
          // Transient send error; next user action or poll recovers
        });
      return;
    }

    this.queue.push(msg);
    this.connect().catch(() => {});
  }

  private dispatchMessage(msg: ServerMessage): void {
    for (const listener of this.listeners) {
      listener(msg);
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.closedManually) {
        this.connect().catch(() => {
          if (!this.closedManually) {
            this.scheduleReconnect();
          }
        });
      }
    }, 2000);
  }

  public send(msg: ClientMessage): void {
    if (this.connected) {
      this.transmitMessage(msg);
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
    this.stopSafetyPoller();
    this.closeEventStream();
    this.queue = [];

    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }

    if (this.httpClientId) {
      const id = this.httpClientId;
      this.httpClientId = null;
      fetch('/api/rt/disconnect', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: id }),
        keepalive: true,
      }).catch(() => {});
    }

    this.mode = 'none';
    this.connected = false;
    this.emitStatus(false);
  }
}
