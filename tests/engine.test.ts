import { describe, expect, it } from "vitest";
import { Chart, LANES, buildLevel, groupNotes, speedFor } from "../shared/chart";
import { MAX_LIVES, MERCY_MS, Referee } from "../shared/referee";
import { SONGS, SONG_IDS } from "../shared/songs";

describe("songs", () => {
  it.each(SONG_IDS)("%s fills whole bars", (id) => {
    const song = SONGS[id];
    let beat = -song.pickup;
    for (const note of song.notes) {
      if (beat >= 0) {
        const inBar = beat % song.beatsPerBar;
        expect(inBar + note.beats).toBeLessThanOrEqual(song.beatsPerBar);
      }
      beat += note.beats;
    }
    expect(beat % song.beatsPerBar).toBe(0);
  });
});

describe("chart", () => {
  it("is deterministic and gets faster", () => {
    expect(buildLevel("jingle", 3, 42, 0)).toEqual(buildLevel("jingle", 3, 42, 0));
    expect(speedFor(4)).toBeGreaterThan(speedFor(1));
  });

  it.each(SONG_IDS)("%s bounces between players then syncs", (id) => {
    for (const number of [1, 2, 3, 8]) {
      const level = buildLevel(id, number, 7, 0);
      const potato = level.tiles.filter((t) => t.phase === "potato");
      expect(new Set(potato.map((t) => t.player))).toEqual(new Set([0, 1]));
      for (const t of potato) expect(potato.some((o) => o.time === t.time && o.player !== t.player)).toBe(false);
      const sync = level.tiles.filter((t) => t.phase === "sync");
      expect(sync.filter((t) => t.player === 0).length).toBe(sync.filter((t) => t.player === 1).length);
      expect(new Set(level.tiles.map((t) => t.id)).size).toBe(level.tiles.length);
      expect(level.tiles.every((t) => t.lane >= 0 && t.lane < LANES)).toBe(true);
    }
  });

  it("extends without gaps", () => {
    const chart = new Chart("wish", 1);
    chart.extend(200_000);
    for (let i = 1; i < chart.levels.length; i++) expect(chart.levels[i]!.start).toBe(chart.levels[i - 1]!.end);
  });
});

describe("referee", () => {
  const setup = () => {
    const level = buildLevel("jingle", 1, 5, 0);
    const referee = new Referee();
    referee.addLevel(level);
    return { level, referee };
  };

  it("ends after three separate mistakes and forgives a cluster", () => {
    const { referee } = setup();
    referee.stray(0, 0);
    referee.stray(0, 10);
    expect(referee.state.lives).toBe(MAX_LIVES - 1);
    referee.stray(1, MERCY_MS + 1);
    referee.stray(1, MERCY_MS * 3);
    expect(referee.state.over).toBe(true);
  });

  it("ignores another player's tile and duplicate reports", () => {
    const { level, referee } = setup();
    const tile = level.tiles[0]!;
    referee.resolve(tile.player === 0 ? 1 : 0, tile.id, "perfect", 0);
    expect(referee.state.score).toBe(0);
    referee.resolve(tile.player, tile.id, "perfect", 0);
    referee.resolve(tile.player, tile.id, "perfect", 0);
    expect(referee.state.score).toBe(3);
  });

  it("returns a life for a clean sync section", () => {
    const { level, referee } = setup();
    referee.stray(0, 0);
    const events = level.tiles.flatMap((t) => referee.resolve(t.player, t.id, "good", 5000));
    expect(referee.state.lives).toBe(MAX_LIVES);
    expect(events.some((e) => e.kind === "lifeEarned")).toBe(true);
    expect(events.some((e) => e.kind === "star")).toBe(true);
  });
});

describe("tile stream", () => {
  it.each(SONG_IDS)("%s uses one standard size and whole multiples, with no gaps", (id) => {
    const level = buildLevel(id, 1, 3, 0);
    const mine = new Map(level.tiles.map((t) => [t.time, t]));
    const stream = [...mine.values()].sort((a, b) => a.time - b.time);
    const written = SONGS[id].notes.flatMap((n) => (n.midi === null ? [] : [n.midi]));
    expect(stream.flatMap((t) => t.notes.map((n) => n.midi))).toEqual(written);
    for (const [i, tile] of stream.entries()) {
      expect(Number.isInteger(tile.length)).toBe(true);
      expect(tile.hold).toBe(tile.length > 1);
      const following = stream[i + 1];
      if (following) expect(following.time).toBeCloseTo(tile.time + tile.length * tile.unitMs);
    }
  });

  it.each(SONG_IDS)("%s keeps the written rhythm inside whole-beat tiles", (id) => {
    let beat = 0;
    const onsets = SONGS[id].notes.flatMap((n) => {
      const onset = beat;
      beat += n.beats;
      return n.midi === null ? [] : [onset];
    });
    expect(groupNotes(SONGS[id].notes).flatMap((g) => g.notes.map((n) => g.start + n.at))).toEqual(onsets);
  });

  it("does not treat a hold as missed while it is still being held", () => {
    const level = buildLevel("jingle", 1, 3, 0);
    const referee = new Referee();
    referee.addLevel(level);
    const hold = level.tiles.find((t) => t.hold)!;
    expect(referee.overdue(hold.time + 1)).not.toContain(hold);
    expect(referee.overdue(hold.time + hold.length * hold.unitMs + 1)).toContain(hold);
  });
});
