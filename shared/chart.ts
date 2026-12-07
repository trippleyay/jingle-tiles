/**
 * Deterministic chart generation. Client and server build identical levels from
 * (song, level, seed), so tiles never have to be sent over the network.
 */
import { SONGS, type Note, type SongId } from "./songs.ts";

export const LANES = 4;
export type PlayerIndex = 0 | 1;
export type Phase = "potato" | "sync";

export interface TileNote {
  midi: number;
  /** Beats after the tile starts. */
  at: number;
  beats: number;
}

export interface Tile {
  id: string;
  player: PlayerIndex;
  lane: number;
  /** Everything one press plays, in the written rhythm. */
  notes: TileNote[];
  /** Long tiles must be held until they have passed. */
  hold: boolean;
  /** Height in standard tiles: 1 for a tap, a whole multiple for a hold. */
  length: number;
  /** Duration of one standard tile, which is one beat. */
  unitMs: number;
  /** Milliseconds from the start of the run. */
  time: number;
  phase: Phase;
  /** Both players share this beat; hitting it together scores a bonus. */
  star: boolean;
}

export interface Level {
  number: number;
  start: number;
  end: number;
  /** When the sync section begins. */
  syncAt: number;
  unitMs: number;
  tiles: Tile[];
}

/** Empty tile slots so the first tiles can scroll into view, and a short breath between levels. */
const OPENING_REST = 2;
const LEVEL_REST = 1;
const MAX_SPEED = 2;
const SPEED_STEP = 0.1;

interface Group {
  /** Beat within the song where the tile starts. */
  start: number;
  /** Whole beats the tile covers. */
  length: number;
  /** Index of the first note, used in tile ids. */
  index: number;
  notes: TileNote[];
}

/**
 * Cuts a melody into tiles that are whole beats long. Notes that split a beat
 * (quick pairs, dotted figures) share a tile until it ends on the beat.
 */
export function groupNotes(notes: Note[]): Group[] {
  const groups: Group[] = [];
  let open: Group | null = null;
  let beat = 0;
  notes.forEach((note, index) => {
    if (note.midi !== null) {
      open ??= { start: beat, length: 0, index, notes: [] };
      open.notes.push({ midi: note.midi, at: beat - open.start, beats: note.beats });
    }
    beat += note.beats;
    if (open && Number.isInteger(beat - open.start)) {
      open.length = beat - open.start;
      groups.push(open);
      open = null;
    }
  });
  if (open) throw new Error("A song must end on a whole beat.");
  return groups;
}

export function speedFor(level: number): number {
  return Math.min(MAX_SPEED, 1 + (level - 1) * SPEED_STEP);
}

/** How many beats one player holds the potato before it jumps. */
export function burstBeats(level: number, beatsPerBar: number): number {
  if (level === 1) return beatsPerBar * 2;
  if (level === 2 || beatsPerBar === 3) return beatsPerBar;
  return 2;
}

/** Mulberry32: tiny seeded PRNG. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildLevel(songId: SongId, number: number, seed: number, start: number): Level {
  const song = SONGS[songId];
  const unitMs = song.tileMs / speedFor(number);
  const totalBeats = song.notes.reduce((sum, n) => sum + n.beats, 0);
  const bars = Math.round((totalBeats - song.pickup) / song.beatsPerBar);
  const syncBeat = song.pickup + Math.ceil(bars / 2) * song.beatsPerBar;
  const burst = burstBeats(number, song.beatsPerBar);
  const next = random(seed + number * 7919);
  const rest = number === 1 ? OPENING_REST : LEVEL_REST;
  const at = (beat: number) => start + (rest + beat) * unitMs;

  const tiles: Tile[] = [];
  let previous = -1;
  let syncAt: number | null = null;
  for (const { start: tileBeat, length, index, notes } of groupNotes(song.notes)) {
    const phase: Phase = tileBeat >= syncBeat ? "sync" : "potato";
    const turn = (Math.floor(Math.max(0, tileBeat - song.pickup) / burst) % 2) as PlayerIndex;
    const players: PlayerIndex[] = phase === "sync" ? [0, 1] : [turn];
    const onBar = (tileBeat - song.pickup) % song.beatsPerBar === 0;
    const hold = length > 1;
    const time = at(tileBeat);
    if (phase === "sync") syncAt ??= time;
    // A new tile always changes lane, so consecutive tiles never merge visually.
    const lane = previous < 0 ? Math.floor(next() * LANES) : (previous + 1 + Math.floor(next() * (LANES - 1))) % LANES;
    previous = lane;
    // From level 3, some downbeats need two fingers.
    const double = number >= 3 && onBar && !hold && next() < Math.min(0.8, (number - 2) * 0.25);
    const base = { notes, hold, length, unitMs, time, phase, star: phase === "sync" && onBar };

    for (const player of players) {
      tiles.push({ ...base, id: `${number}.${index}.${player}`, player, lane });
      if (double) {
        const octaveUp = notes.map((n) => ({ ...n, midi: n.midi + 12 }));
        tiles.push({ ...base, notes: octaveUp, id: `${number}.${index}.${player}b`, player, lane: (lane + 2) % LANES, star: false });
      }
    }
  }

  const end = at(totalBeats);
  return { number, start, end, syncAt: syncAt ?? end, unitMs, tiles };
}

/** Lazily extends the endless run. */
export class Chart {
  readonly levels: Level[] = [];

  readonly songId: SongId;
  readonly seed: number;

  constructor(songId: SongId, seed: number) {
    this.songId = songId;
    this.seed = seed;
  }

  /** Make sure levels exist up to `time` milliseconds. */
  extend(time: number): Level[] {
    const added: Level[] = [];
    let end = this.levels.at(-1)?.end ?? 0;
    while (end <= time) {
      const level = buildLevel(this.songId, this.levels.length + 1, this.seed, end);
      this.levels.push(level);
      added.push(level);
      end = level.end;
    }
    return added;
  }

  levelAt(time: number): Level {
    this.extend(time);
    return this.levels.find((l) => time < l.end) ?? this.levels[this.levels.length - 1]!;
  }
}
