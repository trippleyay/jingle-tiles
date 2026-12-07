/** One run from this device's point of view: judges taps and voices the partner. Only tile notes sound during a run. */
import { Chart, type Level, type PlayerIndex, type Tile } from "../../shared/chart";
import { otherInstrument, type ClientMessage, type Instrument } from "../../shared/protocol";
import { Referee, type Judgement, type RefereeEvent, type TeamState } from "../../shared/referee";
import type { SongId } from "../../shared/songs";
import { playNote } from "../audio/audio";

/** Screen geometry as fractions of the board height. A standard tile is one row. */
export const ROW = 0.25;
/** A tile's bottom edge reaches this line exactly on time. */
export const BEAT_LINE = 0.75;
/** Timing windows, in standard tiles. A tile is tappable once its bottom enters the lower half. */
const EARLY = (BEAT_LINE - 0.5) / ROW;
const LATE = 1.1;
const PERFECT = 0.35;
/** A hold may be lifted this close to its end. */
const RELEASE_SLACK = 0.4;
/** A hold is complete when the top of its tile reaches the beat line. */
const holdEnd = (tile: Tile): number => tile.time + tile.length * tile.unitMs;
/** How far above or below a tile a touch still counts. */
const TOUCH_SLACK = 0.1;

export const tileBottom = (tile: Tile, time: number): number => BEAT_LINE + ((time - tile.time) / tile.unitMs) * ROW;
const AHEAD_MS = 8000;
/** Longer than any tile plus its late window. */
const LOOKBACK_MS = 6000;
const PARTNER_LEAD_MS = 30;
const RESUME_LEAD_MS = 1500;

export interface SessionConfig {
  songId: SongId;
  seed: number;
  seat: PlayerIndex;
  instrument: Instrument;
  /** Local performance.now() of the first beat's origin. */
  startAt: number;
  /** Present in multiplayer; absent for solo, where a bot partners you. */
  send?: (message: ClientMessage) => void;
}

export type Effect =
  | { kind: "hit"; lane: number; judgement: Exclude<Judgement, "miss"> }
  | { kind: "miss"; lane: number }
  | { kind: "stray"; lane: number }
  | { kind: "partnerMiss" }
  | { kind: "level"; number: number }
  | RefereeEvent;

export class Session {
  readonly chart: Chart;
  readonly judged = new Map<string, Judgement>();
  readonly partnerMissed = new Set<string>();
  /** Hold tiles currently under a finger, with the judgement their press earned. */
  readonly holding = new Map<string, { tile: Tile; judgement: "perfect" | "good" }>();
  state: TeamState;
  effects: Effect[] = [];

  private readonly referee: Referee | null;
  private readonly voiced = new Set<string>();
  private startAt: number;
  private pausedAt: number | null = null;
  private announced = 0;

  readonly config: SessionConfig;

  constructor(config: SessionConfig) {
    this.config = config;
    this.chart = new Chart(config.songId, config.seed);
    this.referee = config.send ? null : new Referee();
    this.state = this.referee?.state ?? new Referee().state;
    this.startAt = config.startAt;
    this.extend(0);
  }

  get partnerInstrument(): Instrument {
    return otherInstrument(this.config.instrument);
  }

  get solo(): boolean {
    return this.referee !== null;
  }

  get paused(): boolean {
    return this.pausedAt !== null;
  }

  /** Milliseconds since the run's origin; negative during the countdown. */
  time(now = performance.now()): number {
    return (this.pausedAt ?? now) - this.startAt;
  }

  pause(): void {
    if (!this.solo || this.pausedAt !== null) return;
    // Pausing must not punish a finger that has to leave the screen.
    for (const id of [...this.holding.keys()]) this.finishHold(id, true);
    this.pausedAt = performance.now();
  }

  resume(): void {
    if (this.pausedAt === null) return;
    // Rewind a little so there is time to get your fingers back.
    this.startAt += performance.now() - this.pausedAt + RESUME_LEAD_MS;
    this.pausedAt = null;
  }

  tiles(from: number, to: number): Tile[] {
    return this.chart.levels
      .filter((l) => l.end >= from && l.start <= to)
      .flatMap((l) => l.tiles.filter((t) => t.time >= from && t.time <= to));
  }

  level(time: number): Level {
    return this.chart.levelAt(Math.max(0, time));
  }

  update(): void {
    if (this.paused || this.state.over) return;
    const time = this.time();
    this.extend(time);

    const level = this.level(time);
    if (time >= 0 && level.number > this.announced) {
      this.announced = level.number;
      this.effects.push({ kind: "level", number: level.number });
    }

    for (const [id, { tile }] of this.holding) {
      if (time >= holdEnd(tile)) this.finishHold(id, true);
    }

    for (const tile of this.tiles(time - LOOKBACK_MS, time + PARTNER_LEAD_MS)) {
      if (tile.player === this.config.seat) {
        if (!this.judged.has(tile.id) && !this.holding.has(tile.id) && time - tile.time > tile.unitMs * LATE) this.judge(tile, "miss", time);
      } else if (!this.voiced.has(tile.id)) {
        this.voiced.add(tile.id);
        const late = time - tile.time;
        // In "together" sections your own tap already carries the tune.
        if (!this.partnerMissed.has(tile.id) && late < 200) this.voice(tile, "partner", Math.max(0, -late));
        if (this.referee) this.apply(this.referee.resolve(tile.player, tile.id, "perfect", time));
      }
    }
  }

  /**
   * `y` is the touch height as a fraction of the board; keyboard play has none.
   * Returns the tile id when a hold begins, to pass to `release` on lift.
   */
  tap(lane: number, y?: number): string | undefined {
    if (this.paused || this.state.over) return;
    const time = this.time();
    // Tiles are cleared in order: only the lowest pending beat can be tapped.
    const pending = this.tiles(time - LOOKBACK_MS, time + LOOKBACK_MS)
      .filter((t) => t.player === this.config.seat && !this.judged.has(t.id) && !this.holding.has(t.id))
      .sort((a, b) => a.time - b.time);
    const first = pending[0];
    if (!first || first.time - time > first.unitMs * EARLY) return;

    const target = pending.find((t) => t.time === first.time && t.lane === lane);
    if (!target) {
      this.effects.push({ kind: "stray", lane });
      if (this.referee) this.apply(this.referee.stray(this.config.seat, time));
      else this.config.send?.({ type: "stray" });
      return;
    }
    const bottom = tileBottom(target, time);
    if (y !== undefined && (y > bottom + TOUCH_SLACK || y < bottom - target.length * ROW - TOUCH_SLACK)) return;

    const judgement = Math.abs(target.time - time) <= target.unitMs * PERFECT ? "perfect" : "good";
    this.voice(target, "own", 0);
    if (!target.hold) {
      this.judge(target, judgement, time);
      return;
    }
    this.holding.set(target.id, { tile: target, judgement });
    return target.id;
  }

  /** A finger lifted from a hold tile. Lifting too soon is a miss. */
  release(id: string): void {
    const held = this.holding.get(id);
    if (!held || this.state.over) return;
    this.finishHold(id, this.time() >= holdEnd(held.tile) - held.tile.unitMs * RELEASE_SLACK);
  }

  private finishHold(id: string, complete: boolean): void {
    const held = this.holding.get(id);
    if (!held) return;
    this.holding.delete(id);
    this.judge(held.tile, complete ? held.judgement : "miss", this.time());
  }

  private voice(tile: Tile, who: "own" | "partner", delayMs: number): void {
    const instrument = who === "own" ? this.config.instrument : this.partnerInstrument;
    for (const note of tile.notes) {
      const delay = delayMs + note.at * tile.unitMs;
      playNote(instrument, note.midi, who, delay / 1000, (note.beats * tile.unitMs) / 1000);
    }
  }

  partnerReport(id: string, judgement: Judgement): void {
    if (judgement !== "miss") return;
    this.partnerMissed.add(id);
    this.effects.push({ kind: "partnerMiss" });
  }

  serverState(state: TeamState, events: RefereeEvent[]): void {
    this.state = state;
    this.apply(events);
  }

  private judge(tile: Tile, judgement: Judgement, time: number): void {
    this.judged.set(tile.id, judgement);
    if (judgement === "miss") {
      this.effects.push({ kind: "miss", lane: tile.lane });
    } else {
      this.effects.push({ kind: "hit", lane: tile.lane, judgement });
    }
    if (this.referee) this.apply(this.referee.resolve(tile.player, tile.id, judgement, time));
    else this.config.send?.({ type: "tile", id: tile.id, judgement });
  }

  private apply(events: RefereeEvent[]): void {
    for (const event of events) {
      this.effects.push(event);
    }
  }

  private extend(time: number): void {
    for (const level of this.chart.extend(time + AHEAD_MS)) this.referee?.addLevel(level);
  }
}
