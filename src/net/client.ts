import { SOCKET_PATH, type ClientMessage, type ServerMessage } from "../../shared/protocol";
import { setToken } from "../storage";

const SYNC_PINGS = 8;
const MAX_RETRIES = 6;

export type LinkStatus = "connecting" | "open" | "lost";

/**
 * Room connection with reconnect and clock sync. The offset converts the
 * server's clock into this device's performance.now() timeline.
 */
export class RoomLink {
  private socket: WebSocket | null = null;
  private code: string | null = null;
  private token: string | undefined;
  private offset = 0;
  private bestRtt = Infinity;
  private retries = 0;
  private closed = false;
  private heartbeat: ReturnType<typeof setInterval> | undefined;

  private readonly entry: ClientMessage;
  private readonly onMessage: (message: ServerMessage) => void;
  private readonly onStatus: (status: LinkStatus) => void;

  constructor(entry: ClientMessage, onMessage: (message: ServerMessage) => void, onStatus: (status: LinkStatus) => void) {
    this.entry = entry;
    this.onMessage = onMessage;
    this.onStatus = onStatus;
    this.connect();
  }

  toLocalTime(serverTime: number): number {
    return serverTime - this.offset;
  }

  send(message: ClientMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  close(): void {
    this.closed = true;
    this.send({ type: "leave" });
    clearInterval(this.heartbeat);
    this.socket?.close();
  }

  private connect(): void {
    this.onStatus("connecting");
    const protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(`${protocol}//${location.host}${SOCKET_PATH}`);
    this.socket = socket;
    this.bestRtt = Infinity;

    socket.onopen = () => {
      this.onStatus("open");
      // Pings go first: replies arrive in order, so the clock is known before any "start".
      for (let i = 0; i < SYNC_PINGS; i++) this.ping();
      this.send(this.code ? { type: "join", code: this.code, token: this.token } : this.entry);
      this.heartbeat = setInterval(() => this.ping(), 5000);
    };
    socket.onmessage = (event: MessageEvent<string>) => this.receive(JSON.parse(event.data) as ServerMessage);
    socket.onclose = (event) => {
      clearInterval(this.heartbeat);
      if (this.closed) return;
      if (++this.retries > MAX_RETRIES) return this.onStatus("lost");
      this.onStatus("connecting");
      setTimeout(() => !this.closed && this.connect(), event.code === 1012 ? 0 : 1000);
    };
  }

  private ping(): void {
    this.send({ type: "ping", t0: performance.now() });
  }

  private receive(message: ServerMessage): void {
    if (message.type === "pong") {
      const now = performance.now();
      const rtt = now - message.t0;
      if (rtt < this.bestRtt) {
        this.bestRtt = rtt;
        this.offset = message.serverTime - (message.t0 + now) / 2;
      }
      return;
    }
    if (message.type === "joined") {
      this.retries = 0;
      this.code = message.code;
      this.token = message.token;
      setToken(message.code, message.token);
    }
    this.onMessage(message);
  }
}
