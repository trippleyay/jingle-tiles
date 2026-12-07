/**
 * The single source of truth for lives and score. Runs in the browser for solo
 * play and on Netlify Server for multiplayer, so both follow identical rules.
 */
import type { Level, PlayerIndex, Tile } from "./chart.ts";

export const MAX_LIVES = 3;
/** After losing a life, further mistakes are forgiven briefly so one stumble can't end a run. */
export const MERCY_MS = 900;

export type Judgement = "perfect" | "good" | "miss";

export interface PlayerStats {
  hits: number;
  perfects: number;
  misses: number;
}

export interface TeamState {
  lives: number;
  score: number;
  combo: number;
  bestCombo: number;
  level: number;
  over: boolean;
  stats: [PlayerStats, PlayerStats];
}

export type RefereeEvent =
  | { kind: "lifeLost"; player: PlayerIndex }
  | { kind: "lifeEarned" }
  | { kind: "star" };

export const pointsFor = (judgement: Exclude<Judgement, "miss">): number => POINTS[judgement];

const POINTS: Record<Exclude<Judgement, "miss">, number> = { perfect: 3, good: 2 };
const STAR_BONUS = 10;

interface SyncTally {
  remaining: number;
  clean: boolean;
}

export class Referee {
  readonly state: TeamState = {
    lives: MAX_LIVES,
    score: 0,
    combo: 0,
    bestCombo: 0,
    level: 1,
    over: false,
    stats: [
      { hits: 0, perfects: 0, misses: 0 },
      { hits: 0, perfects: 0, misses: 0 },
    ],
  };

  private readonly pending = new Map<string, Tile>();
  private readonly sync = new Map<number, SyncTally>();
  private readonly stars = new Map<string, number>();
  private mercyUntil = -Infinity;

  addLevel(level: Level): void {
    let remaining = 0;
    for (const tile of level.tiles) {
      this.pending.set(tile.id, tile);
      if (tile.phase === "sync") remaining += 1;
    }
    this.sync.set(level.number, { remaining, clean: true });
  }

  /** Tiles still unjudged that finished before `cutoff`. A hold finishes at its end. */
  overdue(cutoff: number): Tile[] {
    return [...this.pending.values()].filter((t) => t.time + (t.hold ? t.length * t.unitMs : 0) < cutoff);
  }

  resolve(player: PlayerIndex, tileId: string, judgement: Judgement, now: number): RefereeEvent[] {
    const tile = this.pending.get(tileId);
    if (this.state.over || !tile || tile.player !== player) return [];
    this.pending.delete(tileId);

    const events: RefereeEvent[] = [];
    const levelNumber = Number(tileId.split(".")[0]);
    this.state.level = Math.max(this.state.level, levelNumber);
    const tally = this.sync.get(levelNumber);

    if (judgement === "miss") {
      this.state.stats[player].misses += 1;
      if (tally && tile.phase === "sync") tally.clean = false;
      events.push(...this.penalise(player, now));
    } else {
      const stats = this.state.stats[player];
      stats.hits += 1;
      if (judgement === "perfect") stats.perfects += 1;
      this.state.combo += 1;
      this.state.bestCombo = Math.max(this.state.bestCombo, this.state.combo);
      this.state.score += POINTS[judgement];
      if (tile.star) {
        const key = `${levelNumber}.${tileId.split(".")[1]}`;
        const count = (this.stars.get(key) ?? 0) + 1;
        this.stars.set(key, count);
        if (count === 2) {
          this.state.score += STAR_BONUS;
          events.push({ kind: "star" });
        }
      }
    }

    if (tally && tile.phase === "sync") {
      tally.remaining -= 1;
      if (tally.remaining === 0 && tally.clean && !this.state.over && this.state.lives < MAX_LIVES) {
        this.state.lives += 1;
        events.push({ kind: "lifeEarned" });
      }
    }
    return events;
  }

  /** A tap on an empty lane. Without this, mashing every lane would always win. */
  stray(player: PlayerIndex, now: number): RefereeEvent[] {
    if (this.state.over) return [];
    return this.penalise(player, now);
  }

  private penalise(player: PlayerIndex, now: number): RefereeEvent[] {
    this.state.combo = 0;
    if (now < this.mercyUntil) return [];
    this.mercyUntil = now + MERCY_MS;
    this.state.lives -= 1;
    if (this.state.lives <= 0) this.state.over = true;
    return [{ kind: "lifeLost", player }];
  }
}
