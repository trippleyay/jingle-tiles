/** Public domain melodies, transcribed by hand. Each token is `pitch:beats`, `r` is a rest. */
export type SongId = "jingle" | "wish" | "silent";

export interface Note {
  midi: number | null;
  beats: number;
}

export interface Song {
  id: SongId;
  title: string;
  mood: string;
  /** Milliseconds per beat, and so per standard tile, at level 1. */
  tileMs: number;
  beatsPerBar: number;
  /** Beats before the first full bar. */
  pickup: number;
  notes: Note[];
}

const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function toMidi(pitch: string): number {
  const match = /^([A-G])(#?)(\d)$/.exec(pitch);
  if (!match) throw new Error(`Bad pitch: ${pitch}`);
  const [, letter = "", sharp, octave] = match;
  return (Number(octave) + 1) * 12 + (STEPS[letter] ?? 0) + (sharp ? 1 : 0);
}

function parse(score: string): Note[] {
  return score
    .split(/[\s|]+/)
    .filter(Boolean)
    .map((token) => {
      const [pitch = "", beats] = token.split(":");
      return { midi: pitch === "r" ? null : toMidi(pitch), beats: Number(beats ?? 1) };
    });
}

export const SONGS: Record<SongId, Song> = {
  jingle: {
    id: "jingle",
    title: "Jingle Bells",
    mood: "Bouncy",
    tileMs: 500,
    beatsPerBar: 4,
    pickup: 0,
    notes: parse(`
      E4 E4 E4:2 | E4 E4 E4:2 | E4 G4 C4:1.5 D4:0.5 | E4:4 |
      F4 F4 F4:1.5 F4:0.5 | F4 E4 E4 E4:0.5 E4:0.5 | E4 D4 D4 E4 | D4:2 G4:2 |
      E4 E4 E4:2 | E4 E4 E4:2 | E4 G4 C4:1.5 D4:0.5 | E4:4 |
      F4 F4 F4:1.5 F4:0.5 | F4 E4 E4 E4:0.5 E4:0.5 | G4 G4 F4 D4 | C4:4
    `),
  },
  wish: {
    id: "wish",
    title: "We Wish You a Merry Christmas",
    mood: "Swinging",
    tileMs: 440,
    beatsPerBar: 3,
    pickup: 1,
    notes: parse(`
      D4 |
      G4 G4:0.5 A4:0.5 G4:0.5 F#4:0.5 | E4 E4 E4 | A4 A4:0.5 B4:0.5 A4:0.5 G4:0.5 | F#4 D4 D4 |
      B4 B4:0.5 C5:0.5 B4:0.5 A4:0.5 | G4 E4 D4:0.5 D4:0.5 | E4 A4 F#4 | G4:2 D4 |
      G4 G4 G4 | F#4:2 F#4 | G4 F#4 E4 | D4:2 A4 |
      B4 A4 G4 | D5 D4 D4:0.5 D4:0.5 | E4 A4 F#4 | G4:2 r
    `),
  },
  silent: {
    id: "silent",
    title: "Silent Night",
    mood: "Gentle start",
    tileMs: 520,
    beatsPerBar: 3,
    pickup: 0,
    notes: parse(`
      G4:1.5 A4:0.5 G4 | E4:3 | G4:1.5 A4:0.5 G4 | E4:3 |
      D5:2 D5 | B4:3 | C5:2 C5 | G4:3 |
      A4:2 A4 | C5:1.5 B4:0.5 A4 | G4:1.5 A4:0.5 G4 | E4:3 |
      A4:2 A4 | C5:1.5 B4:0.5 A4 | G4:1.5 A4:0.5 G4 | E4:3 |
      D5:2 D5 | F5:1.5 D5:0.5 B4 | C5:3 | E5:3 |
      C5 G4 E4 | G4:1.5 F4:0.5 D4 | C4:3
    `),
  },
};

export const SONG_IDS = Object.keys(SONGS) as SongId[];
