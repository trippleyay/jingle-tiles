import { useEffect, useRef, useState } from "react";
import type { TeamState } from "../../shared/referee";
import { playCue } from "../audio/audio";
import type { Session } from "../game/session";
import { Renderer } from "../render/renderer";
import { Button, Snow } from "./widgets";

const COUNT_WORDS = ["Go!", "Set", "Ready"];
const WIDE = "(min-width: 900px)";
const KEY_LANES: Record<string, number> = { KeyD: 0, KeyF: 1, KeyJ: 2, KeyK: 3 };

interface Props {
  session: Session;
  notice?: string;
  onOver(state: TeamState): void;
  onQuit(): void;
}

export function GameScreen({ session, notice, onOver, onQuit }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const over = useRef(onOver);
  over.current = onOver;
  const [paused, setPaused] = useState(false);
  const [count, setCount] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(session.state.lives);

  const toggle = (value: boolean) => {
    if (value) session.pause();
    else session.resume();
    setPaused(value);
  };
  const toggleRef = useRef(toggle);
  toggleRef.current = toggle;

  useEffect(() => {
    const canvas = canvasRef.current!;
    const renderer = new Renderer(canvas);
    const wide = matchMedia(WIDE);
    renderer.sideHud = wide.matches;
    const layout = (event: MediaQueryListEvent) => {
      renderer.sideHud = event.matches;
      renderer.resize();
    };
    wide.addEventListener("change", layout);
    let frame = 0;
    let finished = 0;

    const loop = () => {
      session.update();
      renderer.draw(session);
      const time = session.time();
      setCount(time < 0 ? Math.min(3, Math.ceil(-time / 1000)) : null);
      setScore(session.state.score);
      setLives(session.state.lives);
      if (session.state.over && !finished) {
        playCue("over");
        // Let the last effects land before leaving the stage.
        finished = window.setTimeout(() => over.current(session.state), 900);
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    // Which hold tile each finger or key is on, so lifting it releases the right one.
    const holds = new Map<number | string, string>();
    const start = (source: number | string, id: string | undefined) => {
      if (id) holds.set(source, id);
    };
    const lift = (source: number | string) => {
      const id = holds.get(source);
      if (id) session.release(id);
      holds.delete(source);
    };
    const press = (event: PointerEvent) => {
      event.preventDefault();
      const box = canvas.getBoundingClientRect();
      start(event.pointerId, session.tap(renderer.laneAt(event.clientX - box.left), (event.clientY - box.top) / box.height));
    };
    const unpress = (event: PointerEvent) => lift(event.pointerId);
    const key = (event: KeyboardEvent) => {
      if (event.code === "Space") {
        // Space pauses and resumes a solo run, and must not also click a focused button.
        event.preventDefault();
        if (!event.repeat && session.solo && !session.state.over) toggleRef.current(!session.paused);
        return;
      }
      const lane = KEY_LANES[event.code];
      if (lane !== undefined && !event.repeat) start(event.code, session.tap(lane));
    };
    const unkey = (event: KeyboardEvent) => {
      if (event.code === "Space") event.preventDefault();
      else lift(event.code);
    };
    const noMenu = (event: Event) => event.preventDefault();
    const hidden = () => {
      if (document.hidden && session.solo) {
        session.pause();
        setPaused(true);
      }
    };
    const resize = () => renderer.resize();
    canvas.addEventListener("pointerdown", press);
    canvas.addEventListener("contextmenu", noMenu);
    window.addEventListener("pointerup", unpress);
    window.addEventListener("pointercancel", unpress);
    window.addEventListener("keyup", unkey);
    window.addEventListener("keydown", key);
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      wide.removeEventListener("change", layout);
      cancelAnimationFrame(frame);
      clearTimeout(finished);
      canvas.removeEventListener("pointerdown", press);
      canvas.removeEventListener("contextmenu", noMenu);
      window.removeEventListener("pointerup", unpress);
      window.removeEventListener("pointercancel", unpress);
      window.removeEventListener("keyup", unkey);
      window.removeEventListener("keydown", key);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [session]);

  return (
    <main className="stage">
      <Snow count={16} />
      <div className="board-box">
        <canvas ref={canvasRef} className="board" aria-label="Game board. Tap the dark and gold tiles." />
        {count !== null && !paused && (
          <div className="countdown" key={count}>
            {COUNT_WORDS[count - 1]}
          </div>
        )}
        {session.solo ? (
          <button className="corner" aria-label="Pause" onClick={() => toggle(true)}>
            <PauseIcon />
          </button>
        ) : (
          <button className="corner" onClick={onQuit}>
            Leave
          </button>
        )}
        {notice && <p className="notice">{notice}</p>}
      </div>
      <aside className="side" aria-label="Run status">
        <span className="side-label">Score</span>
        <p className="side-score">{score.toLocaleString("en-US")}</p>
        <div className="side-lives" role="img" aria-label={`${lives} ${lives === 1 ? "life" : "lives"} left`}>
          {Array.from({ length: lives }, (_, i) => (
            <img src="/snowman.svg" alt="" key={i} />
          ))}
        </div>
        {session.solo ? (
          <>
            <button className="side-pause" aria-label="Pause" onClick={() => toggle(true)}>
              <PauseIcon />
            </button>
            <span className="hint">Space to pause</span>
          </>
        ) : (
          <Button tone="ice" onClick={onQuit}>
            Leave
          </Button>
        )}
      </aside>
      {paused && (
        <div className="overlay">
          <div className="panel">
            <h2>Paused</h2>
            <Button tone="green" onClick={() => toggle(false)}>
              Keep playing
            </Button>
            <Button tone="ice" onClick={onQuit}>
              Quit run
            </Button>
            <p className="hint">Press space to resume</p>
          </div>
        </div>
      )}
    </main>
  );
}

function PauseIcon() {
  return (
    <svg className="pause-icon" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="5" y="3" width="5" height="18" rx="1.5" />
      <rect x="14" y="3" width="5" height="18" rx="1.5" />
    </svg>
  );
}
