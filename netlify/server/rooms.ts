/** In-memory rooms. Netlify Server runs a single instance on the Free plan. */
import { Chart, type PlayerIndex } from "../../shared/chart.ts";
import {
  START_DELAY_MS,
  otherInstrument,
  parseClientMessage,
  type ClientMessage,
  type Instrument,
  type RoomView,
  type ServerMessage,
} from "../../shared/protocol.ts";
import { Referee, type RefereeEvent } from "../../shared/referee.ts";
import type { SongId } from "../../shared/songs.ts";

export interface Peer {
  send(data: string): void;
}

interface Seat {
  token: string;
  peer: Peer | null;
  instrument: Instrument;
  ready: boolean;
}

interface Run {
  startAt: number;
  seed: number;
  chart: Chart;
  referee: Referee;
  timer: ReturnType<typeof setInterval>;
}

interface Room {
  code: string;
  songId: SongId;
  seats: [Seat | null, Seat | null];
  run: Run | null;
  expiry: ReturnType<typeof setTimeout> | null;
}

const MAX_ROOMS = 150;
const EMPTY_ROOM_TTL_MS = 60_000;
/** A tile nobody reported within this window counts as missed (closed tab, lost signal). */
const REPORT_GRACE_MS = 2000;
const LOOKAHEAD_MS = 8000;
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export class Lobby {
  private readonly rooms = new Map<string, Room>();
  private readonly peers = new Map<Peer, { room: Room; seat: PlayerIndex }>();

  private readonly now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }

  handle(peer: Peer, raw: unknown): void {
    const message = parseClientMessage(raw);
    if (!message) return;
    if (message.type === "ping") return this.send(peer, { type: "pong", t0: message.t0, serverTime: this.now() });
    if (message.type === "create") return this.create(peer, message.songId, message.instrument);
    if (message.type === "join") return this.join(peer, message.code, message.token);

    const link = this.peers.get(peer);
    if (!link) return;
    this.inRoom(peer, link.room, link.seat, message);
  }

  disconnect(peer: Peer): void {
    const link = this.peers.get(peer);
    if (!link) return;
    this.peers.delete(peer);
    const seat = link.room.seats[link.seat];
    if (seat?.peer === peer) {
      seat.peer = null;
      seat.ready = false;
    }
    this.broadcastRoom(link.room);
    this.scheduleExpiry(link.room);
  }

  get size(): number {
    return this.rooms.size;
  }

  private create(peer: Peer, songId: SongId, instrument: Instrument): void {
    this.leave(peer);
    if (this.rooms.size >= MAX_ROOMS) {
      return this.send(peer, { type: "error", message: "The server is full. Try again in a few minutes.", fatal: true });
    }
    let code = "";
    do {
      code = Array.from({ length: 4 }, () => CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]).join("");
    } while (this.rooms.has(code));
    const room: Room = { code, songId, seats: [null, null], run: null, expiry: null };
    this.rooms.set(code, room);
    this.sit(peer, room, 0, instrument);
  }

  private join(peer: Peer, code: string, token?: string): void {
    const room = this.rooms.get(code);
    if (!room) return this.send(peer, { type: "error", message: "That room no longer exists. Create a new one.", fatal: true });
    this.leave(peer);

    const returning = token ? room.seats.findIndex((s) => s?.token === token) : -1;
    if (returning >= 0) {
      const index = returning as PlayerIndex;
      const seat = room.seats[index]!;
      if (seat.peer) this.peers.delete(seat.peer);
      seat.peer = peer;
      this.attach(peer, room, index);
      if (room.run) {
        this.send(peer, { type: "start", startAt: room.run.startAt, seed: room.run.seed, songId: room.songId });
        this.send(peer, { type: "state", state: room.run.referee.state, events: [] });
      }
      return;
    }

    // A seat is free if nobody holds it, or its owner left while the room was idle.
    const free = room.seats.findIndex((s) => s === null || (!s.peer && !room.run));
    if (free < 0) return this.send(peer, { type: "error", message: "That room already has two players.", fatal: true });
    const partner = room.seats[free === 0 ? 1 : 0];
    this.sit(peer, room, free as PlayerIndex, partner ? otherInstrument(partner.instrument) : "piano");
  }

  private sit(peer: Peer, room: Room, index: PlayerIndex, instrument: Instrument): void {
    room.seats[index] = { token: crypto.randomUUID(), peer, instrument, ready: false };
    this.attach(peer, room, index);
  }

  private attach(peer: Peer, room: Room, index: PlayerIndex): void {
    if (room.expiry) clearTimeout(room.expiry);
    room.expiry = null;
    this.peers.set(peer, { room, seat: index });
    this.send(peer, { type: "joined", code: room.code, seat: index, token: room.seats[index]!.token });
    this.broadcastRoom(room);
  }

  private inRoom(peer: Peer, room: Room, index: PlayerIndex, message: ClientMessage): void {
    const seat = room.seats[index];
    if (!seat) return;
    switch (message.type) {
      case "leave":
        return this.leave(peer);
      case "song":
        // The host picks; if the host has left, whoever remains can.
        if (room.run || (index !== 0 && room.seats[0])) return;
        room.songId = message.songId;
        return this.broadcastRoom(room);
      case "instrument": {
        if (room.run) return;
        seat.instrument = message.instrument;
        const partner = room.seats[index === 0 ? 1 : 0];
        if (partner) partner.instrument = otherInstrument(message.instrument);
        return this.broadcastRoom(room);
      }
      case "ready":
        if (room.run) return;
        seat.ready = message.ready;
        this.broadcastRoom(room);
        if (room.seats.every((s) => s?.ready && s.peer)) this.startRun(room);
        return;
      case "tile": {
        if (!room.run) return;
        const time = this.now() - room.run.startAt;
        const events = room.run.referee.resolve(index, message.id, message.judgement, time);
        this.sendTo(room.seats[index === 0 ? 1 : 0], { type: "partnerTile", id: message.id, judgement: message.judgement });
        return this.publish(room, events);
      }
      case "stray": {
        if (!room.run) return;
        return this.publish(room, room.run.referee.stray(index, this.now() - room.run.startAt));
      }
    }
  }

  private startRun(room: Room): void {
    const startAt = this.now() + START_DELAY_MS;
    const seed = Math.floor(Math.random() * 2 ** 31);
    const chart = new Chart(room.songId, seed);
    const referee = new Referee();
    for (const level of chart.extend(LOOKAHEAD_MS)) referee.addLevel(level);
    const timer = setInterval(() => this.tick(room), 250);
    room.run = { startAt, seed, chart, referee, timer };
    this.broadcast(room, { type: "start", startAt, seed, songId: room.songId });
    this.broadcast(room, { type: "state", state: referee.state, events: [] });
  }

  /** Advances the chart and penalises tiles that were never reported. */
  tick(room: Room): void {
    const run = room.run;
    if (!run) return;
    const time = this.now() - run.startAt;
    for (const level of run.chart.extend(time + LOOKAHEAD_MS)) run.referee.addLevel(level);
    const events: RefereeEvent[] = [];
    let changed = false;
    for (const tile of run.referee.overdue(time - REPORT_GRACE_MS)) {
      events.push(...run.referee.resolve(tile.player, tile.id, "miss", time));
      changed = true;
    }
    if (changed) this.publish(room, events);
  }

  private publish(room: Room, events: RefereeEvent[]): void {
    const run = room.run;
    if (!run) return;
    this.broadcast(room, { type: "state", state: run.referee.state, events });
    if (run.referee.state.over) {
      this.endRun(room);
      for (const seat of room.seats) if (seat) seat.ready = false;
      this.broadcastRoom(room);
    }
  }

  private endRun(room: Room): void {
    if (room.run) clearInterval(room.run.timer);
    room.run = null;
  }

  private leave(peer: Peer): void {
    const link = this.peers.get(peer);
    if (!link) return;
    const { room, seat } = link;
    this.peers.delete(peer);
    room.seats[seat] = null;
    if (room.run) {
      this.endRun(room);
      this.broadcast(room, { type: "error", message: "Your partner left, so the run ended.", fatal: false });
      for (const s of room.seats) if (s) s.ready = false;
    }
    this.broadcastRoom(room);
    this.scheduleExpiry(room);
  }

  private scheduleExpiry(room: Room): void {
    if (room.seats.some((s) => s?.peer) || room.expiry) return;
    room.expiry = setTimeout(() => {
      this.endRun(room);
      this.rooms.delete(room.code);
    }, EMPTY_ROOM_TTL_MS);
  }

  private broadcastRoom(room: Room): void {
    const view: RoomView = {
      code: room.code,
      songId: room.songId,
      players: room.seats.map((s) => (s ? { instrument: s.instrument, ready: s.ready, connected: s.peer !== null } : null)),
    };
    this.broadcast(room, { type: "room", room: view });
  }

  private broadcast(room: Room, message: ServerMessage): void {
    for (const seat of room.seats) this.sendTo(seat, message);
  }

  private sendTo(seat: Seat | null, message: ServerMessage): void {
    if (seat?.peer) this.send(seat.peer, message);
  }

  private send(peer: Peer, message: ServerMessage): void {
    try {
      peer.send(JSON.stringify(message));
    } catch {
      // The socket closed between the check and the write; its close handler cleans up.
    }
  }
}
