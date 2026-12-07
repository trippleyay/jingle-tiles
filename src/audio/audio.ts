import * as Tone from "tone";
import type { Instrument } from "../../shared/protocol";

const SAMPLES: Record<Instrument, Record<string, string>> = {
  piano: { G3: "G3", E4: "E4", "C#5": "Cs5", "A#5": "As5" },
  xylophone: { G4: "G4", C5: "C5", G5: "G5", C6: "C6", G6: "G6" },
};
/** The source MP3s open with about 27 ms of near silence; trimming it tightens taps. */
const LEAD_IN_SECONDS = 0.027;
/** The xylophone sits an octave above the piano so each bounce is easy to hear. */
const TRANSPOSE: Record<Instrument, number> = { piano: 0, xylophone: 12 };

const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

type Band = Record<Instrument, { own: Tone.Sampler; partner: Tone.Sampler }>;
let loading: Promise<Band> | null = null;
let band: Band | null = null;

async function load(): Promise<Band> {
  // No scheduling look-ahead: a tap must sound immediately.
  Tone.setContext(new Tone.Context({ latencyHint: "interactive", lookAhead: 0 }));
  const output = new Tone.Limiter(-3).toDestination();
  const entries = await Promise.all(
    (Object.keys(SAMPLES) as Instrument[]).map(async (instrument) => {
      const own = new Tone.Sampler({ release: 0.4, volume: -2 }).connect(output);
      const partner = new Tone.Sampler({ release: 0.4, volume: -5 }).connect(output);
      await Promise.all(
        Object.entries(SAMPLES[instrument]).map(async ([note, file]) => {
          const buffer = (await Tone.ToneAudioBuffer.fromUrl(`/samples/${instrument}/${file}.mp3`)).slice(LEAD_IN_SECONDS);
          own.add(note as Tone.Unit.Note, buffer);
          partner.add(note as Tone.Unit.Note, buffer);
        }),
      );
      return [instrument, { own, partner }] as const;
    }),
  );
  band = Object.fromEntries(entries) as Band;
  return band;
}

export function loadAudio(): Promise<void> {
  loading ??= load().catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading.then(() => undefined);
}

/** Browsers only start audio from a user gesture. */
export function unlockAudio(): void {
  if (band) void Tone.start();
}

export function playNote(instrument: Instrument, midi: number, who: "own" | "partner", delaySeconds = 0, seconds = 0.5): void {
  band?.[instrument][who].triggerAttackRelease(hz(midi + TRANSPOSE[instrument]), seconds, Tone.immediate() + delaySeconds);
}

export type Cue = "level" | "over" | "button";

const CUES: Record<Cue, { instrument: Instrument; notes: number[]; gap: number }> = {
  level: { instrument: "xylophone", notes: [72, 74, 76, 79, 84], gap: 0.06 },
  over: { instrument: "piano", notes: [67, 64, 60, 55], gap: 0.16 },
  button: { instrument: "xylophone", notes: [76], gap: 0 },
};

export function playCue(cue: Cue): void {
  const { instrument, notes, gap } = CUES[cue];
  notes.forEach((midi, i) => playNote(instrument, midi, "partner", i * gap));
}
