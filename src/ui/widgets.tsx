import { useLayoutEffect, useState, type CSSProperties, type ReactNode } from "react";
import type { Instrument } from "../../shared/protocol";
import { SONGS, SONG_IDS, type SongId } from "../../shared/songs";
import { playCue, unlockAudio } from "../audio/audio";
import { isBgmMuted, toggleBgm } from "../audio/bgm";
import { getBest } from "../storage";

type Tone = "green" | "gold" | "ice";

export function Button(props: { tone?: Tone; big?: boolean; disabled?: boolean; onClick(): void; children: ReactNode }) {
  return (
    <button
      className={`btn btn-${props.tone ?? "green"}${props.big ? " btn-big" : ""}`}
      disabled={props.disabled}
      onClick={() => {
        unlockAudio();
        playCue("button");
        props.onClick();
      }}
    >
      {props.children}
    </button>
  );
}

export function Logo() {
  let index = 0;
  return (
    <h1 className="logo" aria-label="Jingle Tiles">
      {["Jingle", "Tiles"].map((word) => (
        <span className="logo-word" key={word} aria-hidden="true">
          {[...word].map((letter, i) => (
            <span className="logo-letter" style={{ "--i": index++ } as CSSProperties} key={i}>
              {letter}
            </span>
          ))}
        </span>
      ))}
    </h1>
  );
}

const ARMS = [0, 60, 120];

/** Snowflakes that float down the whole screen. Positions are fixed per index, so renders stay stable. */
export function Snow({ count = 22 }: { count?: number }) {
  return (
    <div className="snow" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => {
        const size = 14 + ((i * 7) % 5) * 7;
        const style = {
          left: `${(i * 37) % 100}%`,
          width: size,
          height: size,
          "--t": `${16 + ((i * 5) % 9) * 2}s`,
          "--d": `${-((i * 3.7) % 20)}s`,
          "--sway": `${3 + (i % 4)}s`,
          "--y": `${(i * 53) % 90}%`,
        } as CSSProperties;
        return (
          <svg className="flake" style={style} viewBox="-32 -32 64 64" key={i}>
            <g stroke="#fff" strokeWidth="4" strokeLinecap="round" fill="none">
              {ARMS.map((angle) => (
                <path key={angle} transform={`rotate(${angle})`} d="M-28 0H28M-16 0l-7-7M-16 0l-7 7M16 0l7-7M16 0l7 7" />
              ))}
            </g>
          </svg>
        );
      })}
    </div>
  );
}

/** Snow drifts along the bottom; the home screen adds pines and a snowman. */
export function Scene({ home }: { home?: boolean }) {
  return (
    <div className="scene" aria-hidden="true">
      {home && (
        <>
          {[1, 2, 3, 4].map((n) => (
            <svg className={`pine pine-${n}`} viewBox="-60 -130 120 160" key={n}>
              <rect x="-7" y="-6" width="14" height="30" fill="#6b3f1d" />
              {[0, 1, 2].map((t) => (
                <path key={t} d={`M0 ${-124 + t * 36}L${34 + t * 14} ${-58 + t * 36}H${-34 - t * 14}Z`} fill="#1f8f4e" />
              ))}
            </svg>
          ))}
        </>
      )}
      <svg className="hills" viewBox="0 0 100 40" preserveAspectRatio="none">
        <path d="M0 40V14Q20 4 40 14T80 12T100 8V40Z" fill="#fff" />
        <path d="M0 40V26Q30 18 55 26T100 24V40Z" fill="#dfeaf5" />
      </svg>
      {home && <HomeSnowman />}
    </div>
  );
}

/** Distance from the viewport bottom to the snow surface the snowman stands on. */
const SNOW_LINE = 52;

const topOf = (element: HTMLElement): number => {
  let y = 0;
  for (let node: HTMLElement | null = element; node; node = node.offsetParent as HTMLElement | null) y += node.offsetTop;
  return y;
};

/** Stands on the snow. On wide screens his hat is level with the top of the second menu button. */
function HomeSnowman() {
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const fit = () => {
      const buttons = document.querySelectorAll<HTMLElement>(".menu .btn");
      const wide = window.innerWidth >= 900;
      // On a phone the buttons span the screen, so he stands below the last one instead of hiding behind it.
      const target = wide ? buttons[1] : buttons[buttons.length - 1];
      if (!target) return;
      const top = topOf(target) - window.scrollY + (wide ? 0 : target.offsetHeight + 8);
      setHeight(Math.max(110, window.innerHeight - SNOW_LINE - top));
    };
    fit();
    window.addEventListener("resize", fit);
    void document.fonts.ready.then(fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  return <img className="snowman" src="/snowman.svg" alt="" style={{ "--h": `${height}px`, height } as CSSProperties} />;
}

/** Top-left speaker button that mutes and unmutes the background music. */
export function VolumeButton() {
  const [muted, setMuted] = useState(isBgmMuted);
  return (
    <button className="volume" aria-label={muted ? "Unmute music" : "Mute music"} aria-pressed={muted} onClick={() => setMuted(toggleBgm())}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M3 9.5v5a1 1 0 0 0 1 1h3l4.3 3.9a1 1 0 0 0 1.7-.7V5.3a1 1 0 0 0-1.7-.7L7 8.5H4a1 1 0 0 0-1 1Z" />
        {muted ? (
          <path d="M16 9.5l5 5M21 9.5l-5 5" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" />
        ) : (
          <path d="M16 8.5a5 5 0 0 1 0 7M18.6 5.9a9 9 0 0 1 0 12.2" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" />
        )}
      </svg>
    </button>
  );
}

export function SongPicker(props: { value: SongId; disabled?: boolean; onChange(id: SongId): void }) {
  return (
    <fieldset className="picker" disabled={props.disabled}>
      <legend>Song</legend>
      {SONG_IDS.map((id) => (
        <label className="card" key={id}>
          <input type="radio" name="song" checked={props.value === id} onChange={() => props.onChange(id)} />
          <span className="card-title">{SONGS[id].title}</span>
          <span className="card-sub">
            {SONGS[id].mood}
            {getBest(id) > 0 && `, best ${getBest(id).toLocaleString("en-US")}`}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

export function InstrumentPicker(props: { value: Instrument; onChange(i: Instrument): void }) {
  return (
    <fieldset className="picker picker-row">
      <legend>Your instrument</legend>
      {(["piano", "xylophone"] as const).map((instrument) => (
        <label className={`card card-${instrument}`} key={instrument}>
          <input type="radio" name="instrument" checked={props.value === instrument} onChange={() => props.onChange(instrument)} />
          <span className={`art art-${instrument}`} aria-hidden="true">
            <i /><i /><i /><i /><i />
          </span>
          <span className="card-title">{instrument === "piano" ? "Piano" : "Xylophone"}</span>
        </label>
      ))}
    </fieldset>
  );
}
