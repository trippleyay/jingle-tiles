import type { PlayerIndex } from "./chart.ts";
import type { Judgement, RefereeEvent, TeamState } from "./referee.ts";
import { SONG_IDS, type SongId } from "./songs.ts";

export type Instrument = "piano" | "xylophone";
export const otherInstrument = (i: Instrument): Instrument => (i === "piano" ? "xylophone" : "piano");

/** Countdown between "everyone is ready" and the first beat. */
export const START_DELAY_MS = 3500;
export const SOCKET_PATH = "/api/play";

export interface RoomView {
  code: string;
  songId: SongId;
  players: ({ instrument: Instrument; ready: boolean; connected: boolean } | null)[];
}

export type ClientMessage =
  | { type: "ping"; t0: number }
  | { type: "create"; songId: SongId; instrument: Instrument }
  | { type: "join"; code: string; token?: string }
  | { type: "song"; songId: SongId }
  | { type: "instrument"; instrument: Instrument }
  | { type: "ready"; ready: boolean }
  | { type: "tile"; id: string; judgement: Judgement }
  | { type: "stray" }
  | { type: "leave" };

export type ServerMessage =
  | { type: "pong"; t0: number; serverTime: number }
  | { type: "joined"; code: string; seat: PlayerIndex; token: string }
  | { type: "room"; room: RoomView }
  | { type: "start"; startAt: number; seed: number; songId: SongId }
  | { type: "partnerTile"; id: string; judgement: Judgement }
  | { type: "state"; state: TeamState; events: RefereeEvent[] }
  /** `fatal` means this device has no seat in the room any more. */
  | { type: "error"; message: string; fatal: boolean };

const isSong = (v: unknown): v is SongId => SONG_IDS.includes(v as SongId);
const isInstrument = (v: unknown): v is Instrument => v === "piano" || v === "xylophone";
const isShortString = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max;

/** Validates untrusted socket input. */
export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (!isShortString(raw, 512)) return null;
  let m: Record<string, unknown>;
  try {
    m = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!m || typeof m !== "object") return null;
  switch (m.type) {
    case "ping":
      return Number.isFinite(m.t0) ? { type: "ping", t0: m.t0 as number } : null;
    case "create":
      return isSong(m.songId) && isInstrument(m.instrument)
        ? { type: "create", songId: m.songId, instrument: m.instrument }
        : null;
    case "join":
      if (!isShortString(m.code, 8)) return null;
      return { type: "join", code: m.code.toUpperCase(), token: isShortString(m.token, 64) ? m.token : undefined };
    case "song":
      return isSong(m.songId) ? { type: "song", songId: m.songId } : null;
    case "instrument":
      return isInstrument(m.instrument) ? { type: "instrument", instrument: m.instrument } : null;
    case "ready":
      return typeof m.ready === "boolean" ? { type: "ready", ready: m.ready } : null;
    case "tile":
      return isShortString(m.id, 24) && (m.judgement === "perfect" || m.judgement === "good" || m.judgement === "miss")
        ? { type: "tile", id: m.id, judgement: m.judgement }
        : null;
    case "stray":
      return { type: "stray" };
    case "leave":
      return { type: "leave" };
    default:
      return null;
  }
}
