import { useCallback, useEffect, useRef, useState } from "react";
import type { PlayerIndex } from "../shared/chart";
import type { ClientMessage, Instrument, RoomView, ServerMessage } from "../shared/protocol";
import type { TeamState } from "../shared/referee";
import type { SongId } from "../shared/songs";
import { loadAudio, playCue, unlockAudio } from "./audio/audio";
import { setBgmActive } from "./audio/bgm";
import { Session } from "./game/session";
import { RoomLink, type LinkStatus } from "./net/client";
import { getBest, getToken, setBest } from "./storage";
import { GameScreen } from "./ui/GameScreen";
import { Button, InstrumentPicker, Logo, Scene, Snow, SongPicker, VolumeButton } from "./ui/widgets";

type Screen = "home" | "solo" | "friend" | "lobby" | "game" | "results" | "about";

const roomFromUrl = () => new URLSearchParams(location.search).get("room")?.toUpperCase().slice(0, 4) ?? "";
const setRoomInUrl = (code: string | null) => history.replaceState(null, "", code ? `?room=${code}` : location.pathname);

export function App() {
  const [screen, setScreen] = useState<Screen>(roomFromUrl() ? "friend" : "home");
  const [audio, setAudio] = useState<"loading" | "ready" | "failed">("loading");
  const [songId, setSongId] = useState<SongId>("jingle");
  const [instrument, setInstrument] = useState<Instrument>("piano");
  const [codeInput, setCodeInput] = useState(roomFromUrl);
  const [room, setRoom] = useState<RoomView | null>(null);
  const [seat, setSeat] = useState<PlayerIndex>(0);
  const [status, setStatus] = useState<LinkStatus>("connecting");
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ state: TeamState; best: boolean; seat: PlayerIndex; duo: boolean } | null>(null);
  const [copied, setCopied] = useState(false);

  const link = useRef<RoomLink | null>(null);
  const session = useRef<Session | null>(null);
  const roomRef = useRef<RoomView | null>(null);
  const seatRef = useRef<PlayerIndex>(0);

  const fetchAudio = useCallback(() => {
    setAudio("loading");
    loadAudio().then(
      () => setAudio("ready"),
      () => setAudio("failed"),
    );
  }, []);

  useEffect(() => {
    fetchAudio();
    window.addEventListener("pointerdown", unlockAudio);
    window.addEventListener("keydown", unlockAudio);
    return () => {
      window.removeEventListener("pointerdown", unlockAudio);
      window.removeEventListener("keydown", unlockAudio);
    };
  }, [fetchAudio]);

  useEffect(() => {
    setBgmActive(screen !== "game");
  }, [screen]);

  const leaveRoom = useCallback(() => {
    link.current?.close();
    link.current = null;
    session.current = null;
    roomRef.current = null;
    setRoom(null);
    setRoomInUrl(null);
  }, []);

  const goHome = useCallback(() => {
    leaveRoom();
    setError("");
    setScreen("home");
  }, [leaveRoom]);

  const receive = useCallback(
    (message: ServerMessage) => {
      switch (message.type) {
        case "joined":
          seatRef.current = message.seat;
          setSeat(message.seat);
          setRoomInUrl(message.code);
          setError("");
          setScreen((s) => (s === "friend" ? "lobby" : s));
          break;
        case "room":
          roomRef.current = message.room;
          setRoom(message.room);
          break;
        case "start": {
          const player = roomRef.current?.players[seatRef.current];
          // A reconnect replays "start"; keep the run already in progress.
          if (session.current?.config.seed === message.seed) break;
          session.current = new Session({
            songId: message.songId,
            seed: message.seed,
            seat: seatRef.current,
            instrument: player?.instrument ?? "piano",
            startAt: link.current!.toLocalTime(message.startAt),
            send: (m: ClientMessage) => link.current?.send(m),
          });
          setScreen("game");
          break;
        }
        case "partnerTile":
          session.current?.partnerReport(message.id, message.judgement);
          break;
        case "state":
          session.current?.serverState(message.state, message.events);
          break;
        case "error":
          setError(message.message);
          if (message.fatal) {
            leaveRoom();
            setScreen("friend");
          } else if (session.current && !session.current.state.over) {
            session.current = null;
            setScreen((s) => (s === "game" ? "lobby" : s));
          }
          break;
      }
    },
    [leaveRoom],
  );

  const connect = (entry: ClientMessage) => {
    leaveRoom();
    setError("");
    setStatus("connecting");
    link.current = new RoomLink(entry, receive, setStatus);
  };

  const startSolo = () => {
    session.current = new Session({
      songId,
      seed: Math.floor(Math.random() * 2 ** 31),
      seat: 0,
      instrument,
      startAt: performance.now() + 3000,
    });
    setScreen("game");
  };

  const finish = (state: TeamState) => {
    const duo = !session.current?.solo;
    const id = session.current!.config.songId;
    const best = !duo && state.score > getBest(id);
    if (best) setBest(id, state.score);
    setResult({ state, best, duo, seat: duo ? seatRef.current : 0 });
    session.current = null;
    setScreen("results");
  };

  if (screen === "game" && session.current) {
    return (
      <GameScreen
        key={session.current.config.seed}
        session={session.current}
        notice={link.current && status !== "open" ? "Connection lost. Reconnecting..." : undefined}
        onOver={finish}
        onQuit={goHome}
      />
    );
  }

  const me = room?.players[seat];
  const partner = room?.players[seat === 0 ? 1 : 0];
  const audioGate = audio !== "ready";

  return (
    <main className="shell">
      <Snow />
      <VolumeButton />
      <Scene home={screen === "home"} />
      {audio === "failed" && (
        <div className="alert">
          Sounds didn't load. Check your connection.
          <Button tone="gold" onClick={fetchAudio}>Try again</Button>
        </div>
      )}
      {error && <div className="alert" role="alert">{error}</div>}

      {screen === "home" && (
        <section className="menu">
          <Logo />
          <Button big tone="green" disabled={audioGate} onClick={() => setScreen("solo")}>
            {audio === "loading" ? "Warming up..." : "Play solo"}
          </Button>
          <Button big tone="gold" disabled={audioGate} onClick={() => setScreen("friend")}>
            Play with a friend
          </Button>
          <Button tone="ice" onClick={() => setScreen("about")}>About</Button>
        </section>
      )}

      {screen === "solo" && (
        <section className="panel">
          <h2>Solo run</h2>
          <p>A bot takes the other side. Three lives. How far can you get?</p>
          <SongPicker value={songId} onChange={setSongId} />
          <InstrumentPicker value={instrument} onChange={setInstrument} />
          <Button big tone="green" disabled={audioGate} onClick={startSolo}>Start</Button>
          <Button tone="ice" onClick={goHome}>Back</Button>
        </section>
      )}

      {screen === "friend" && (
        <section className="panel">
          <h2>Play with a friend</h2>
          <p>Two players share three lives and one high score.</p>
          <Button big tone="green" disabled={audioGate} onClick={() => connect({ type: "create", songId, instrument })}>
            Create a room
          </Button>
          <form
            className="join"
            onSubmit={(e) => {
              e.preventDefault();
              if (codeInput.length === 4 && !audioGate) {
                unlockAudio();
                connect({ type: "join", code: codeInput, token: getToken(codeInput) });
              }
            }}
          >
            <label htmlFor="code">Got a room code?</label>
            <input
              id="code"
              value={codeInput}
              maxLength={4}
              autoComplete="off"
              autoCapitalize="characters"
              onChange={(e) => setCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
            />
            <button className="btn btn-gold" disabled={codeInput.length !== 4 || audioGate}>Join room</button>
          </form>
          {link.current && status !== "open" && <p>{status === "lost" ? "Can't reach the game server." : "Connecting..."}</p>}
          <Button tone="ice" onClick={goHome}>Back</Button>
        </section>
      )}

      {screen === "lobby" && room && (
        <section className="panel">
          <h2>
            Room <span className="code">{room.code}</span>
          </h2>
          <Button
            tone="gold"
            onClick={() => {
              void navigator.clipboard?.writeText(room.code).then(() => setCopied(true));
            }}
          >
            {copied ? "Code copied" : "Copy room code"}
          </Button>
          <div className="seats">
            {[me, partner].map((p, i) => (
              <div className={`seat${p?.ready ? " seat-ready" : ""}`} key={i}>
                <strong>{i === 0 ? "You" : "Partner"}</strong>
                <span>{!p ? "Waiting to join" : !p.connected ? "Disconnected" : p.instrument === "piano" ? "Piano" : "Xylophone"}</span>
                <span>{p?.connected ? (p.ready ? "Ready!" : "Not ready") : ""}</span>
              </div>
            ))}
          </div>
          <SongPicker value={room.songId} disabled={seat !== 0 && partner !== null} onChange={(id) => link.current?.send({ type: "song", songId: id })} />
          {seat !== 0 && partner && <p>The host picks the song.</p>}
          {me && <InstrumentPicker value={me.instrument} onChange={(i) => link.current?.send({ type: "instrument", instrument: i })} />}
          <Button big tone={me?.ready ? "ice" : "green"} disabled={audioGate || status !== "open"} onClick={() => link.current?.send({ type: "ready", ready: !me?.ready })}>
            {me?.ready ? "Not ready yet" : "I'm ready"}
          </Button>
          {status !== "open" && <p>{status === "lost" ? "Connection lost. Leave and create a new room." : "Reconnecting..."}</p>}
          <Button tone="ice" onClick={goHome}>Leave room</Button>
        </section>
      )}

      {screen === "results" && result && (
        <section className="panel results">
          <h2>{result.best ? "New best!" : "What a run!"}</h2>
          <p className="score">{result.state.score.toLocaleString("en-US")}</p>
          <p>
            Reached level {result.state.level} with a {result.state.bestCombo} tile combo
          </p>
          <div className="seats">
            {(result.duo ? [result.seat, result.seat === 0 ? 1 : 0] : [0]).map((index, i) => {
              const s = result.state.stats[index as PlayerIndex];
              const total = s.hits + s.misses;
              return (
                <div className="seat" key={index}>
                  <strong>{i === 0 ? "You" : "Partner"}</strong>
                  <span>{total ? Math.round((s.hits / total) * 100) : 0}% accuracy</span>
                  <span>{s.perfects} perfect</span>
                </div>
              );
            })}
          </div>
          {result.duo ? (
            <Button big tone="green" onClick={() => { playCue("level"); setScreen("lobby"); }}>Rematch</Button>
          ) : (
            <Button big tone="green" onClick={startSolo}>Play again</Button>
          )}
          <Button tone="ice" onClick={goHome}>Main menu</Button>
        </section>
      )}

      {screen === "about" && (
        <section className="panel panel-wide about">
          <h2>About</h2>
          <p>Jingle Tiles is a festive tile-tapping game. Play carols on your own, or toss the beat back and forth with a friend.</p>
          <h3>How to play</h3>
          <ul>
            <li>Tap or click the dark tiles as they reach the lower half of the board.</li>
            <li>Hold the tall tiles until they have fully passed.</li>
            <li>Gold tiles are for both players at once.</li>
            <li>Every miss costs a snowman. Lose all three and the run ends. Two players share them.</li>
          </ul>
          <h3>Credits</h3>
          <p>
            Piano and xylophone samples from{" "}
            <a href="https://github.com/nbrosowsky/tonejs-instruments" target="_blank" rel="noreferrer">tonejs-instruments</a> by Nick
            Brosowsky, licensed <a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noreferrer">CC BY 3.0</a>.
            A subset is used, with the leading silence trimmed at playback.
          </p>
          <p>Carols are public domain melodies, arranged for this game.</p>
          <p>Snowman icon from SVG Repo.</p>
          <p>
            Music by{" "}
            <a href="https://pixabay.com/users/nastelbom-48128234/?utm_source=link-attribution&utm_medium=referral&utm_campaign=music&utm_content=638551" target="_blank" rel="noreferrer">Dmitrii Spis</a>{" "}
            from{" "}
            <a href="https://pixabay.com//?utm_source=link-attribution&utm_medium=referral&utm_campaign=music&utm_content=638551" target="_blank" rel="noreferrer">Pixabay</a>.
          </p>
          <p>Audio by Tone.js. Fonts: Pathway Gothic One, Lilita One and Nunito (SIL Open Font License).</p>
          <Button tone="green" onClick={goHome}>Back</Button>
        </section>
      )}
    </main>
  );
}
