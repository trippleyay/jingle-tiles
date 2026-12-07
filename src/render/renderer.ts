/** Canvas renderer for the board: tall tiles scrolling over a snowy red-to-green sky. */
import { LANES, type Tile } from "../../shared/chart";
import { pointsFor } from "../../shared/referee";
import { BEAT_LINE, ROW, tileBottom, type Effect, type Session } from "../game/session";

const FONT = '"Pathway Gothic One", "Arial Narrow", sans-serif';
const SCORE_RED = "#d81f3c";
const SNOWMAN_SIZE = 32;

interface Popup {
  text: string;
  x: number;
  y: number;
  size: number;
  age: number;
}

export class Renderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly backdrop = document.createElement("canvas");
  private width = 0;
  private height = 0;
  private popups: Popup[] = [];
  private wrong: { lane: number; age: number } | null = null;
  private last = performance.now();
  private readonly calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  private readonly snow = Array.from({ length: 22 }, () => ({
    x: Math.random(),
    y: Math.random(),
    r: 3 + Math.random() * 10,
    v: 0.015 + Math.random() * 0.03,
  }));
  private readonly flake = document.createElement("canvas");
  private readonly snowmanArt = new Image();
  /** On wide screens the score and lives sit beside the board instead. */
  sideHud = false;

  constructor(canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas is not supported in this browser.");
    this.canvas = canvas;
    this.ctx = ctx;
    void document.fonts.load(`40px ${FONT}`);
    this.drawFlakeSprite();
    this.snowmanArt.src = "/snowman.svg";
    this.resize();
  }

  resize(): void {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const { clientWidth, clientHeight } = this.canvas;
    this.width = clientWidth;
    this.height = clientHeight;
    this.canvas.width = this.backdrop.width = clientWidth * ratio;
    this.canvas.height = this.backdrop.height = clientHeight * ratio;
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.paintBackdrop(ratio);
  }

  laneAt(x: number): number {
    return Math.max(0, Math.min(LANES - 1, Math.floor((x / this.width) * LANES)));
  }

  draw(session: Session): void {
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const time = session.time();
    for (const effect of session.effects.splice(0)) this.react(effect);

    const { ctx, width, height } = this;
    const lane = width / LANES;
    ctx.drawImage(this.backdrop, 0, 0, width, height);
    this.drawSnow(dt);
    ctx.fillStyle = "rgba(255,255,255,.85)";
    for (let i = 1; i < LANES; i++) ctx.fillRect(i * lane - 0.75, 0, 1.5, height);

    const tiles = session.tiles(time - 8000, time + 8000);
    for (const tile of tiles) this.drawTile(tile, time, session);

    if (this.wrong && (this.wrong.age += dt) < 0.35) {
      ctx.fillStyle = `rgba(216,31,60,${0.75 * (1 - this.wrong.age / 0.35)})`;
      ctx.fillRect(this.wrong.lane * lane, height * 0.5, lane, height * 0.5);
    }

    this.drawHud(session, time, tiles);
    this.drawPopups(dt);
  }

  private react(effect: Effect): void {
    const lane = this.width / LANES;
    const middle = this.width / 2;
    switch (effect.kind) {
      case "hit":
        this.popups.push({ text: `+${pointsFor(effect.judgement)}`, x: (effect.lane + 0.5) * lane, y: this.height * 0.66, size: 40, age: 0 });
        break;
      case "miss":
      case "stray":
        this.wrong = { lane: effect.lane, age: 0 };
        break;
      case "partnerMiss":
        this.banner("Your friend missed", middle);
        break;
      case "lifeEarned":
        this.banner("Snowman saved!", middle);
        break;
      case "star":
        this.popups.push({ text: "+10 together", x: middle, y: this.height * 0.45, size: 34, age: 0 });
        break;
      case "level":
        if (effect.number > 1) this.banner("Faster!", middle);
        break;
    }
  }

  private banner(text: string, x: number): void {
    this.popups.push({ text, x, y: this.height * 0.34, size: 46, age: 0 });
  }

  private paintBackdrop(ratio: number): void {
    const c = this.backdrop.getContext("2d")!;
    const { width, height } = this;
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    const sky = c.createLinearGradient(0, 0, width * 0.55, height);
    sky.addColorStop(0, "#ff7a85");
    sky.addColorStop(0.45, "#ffe3c2");
    sky.addColorStop(1, "#5fd18a");
    c.fillStyle = sky;
    c.fillRect(0, 0, width, height);
    for (const [x, y, r] of [[0.15, 0.18, 0.18], [0.82, 0.31, 0.24], [0.26, 0.63, 0.14], [0.77, 0.78, 0.22], [0.1, 0.9, 0.16]] as const) {
      const glow = c.createRadialGradient(x * width, y * height, 0, x * width, y * height, r * width);
      glow.addColorStop(0, "rgba(255,255,255,.55)");
      glow.addColorStop(1, "rgba(255,255,255,0)");
      c.fillStyle = glow;
      c.fillRect(0, 0, width, height);
    }
  }

  private drawFlakeSprite(): void {
    this.flake.width = this.flake.height = 64;
    const c = this.flake.getContext("2d")!;
    c.translate(32, 32);
    c.strokeStyle = "#fff";
    c.lineWidth = 4;
    c.lineCap = "round";
    for (let arm = 0; arm < 6; arm++) {
      c.rotate(Math.PI / 3);
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(28, 0);
      c.moveTo(16, 0);
      c.lineTo(23, -7);
      c.moveTo(16, 0);
      c.lineTo(23, 7);
      c.stroke();
    }
  }

  private drawSnow(dt: number): void {
    this.ctx.globalAlpha = 0.8;
    for (const f of this.snow) {
      if (!this.calm) f.y = (f.y + f.v * dt) % 1;
      this.ctx.drawImage(this.flake, f.x * this.width - f.r, f.y * (this.height + 40) - 20 - f.r, f.r * 2, f.r * 2);
    }
    this.ctx.globalAlpha = 1;
  }

  private drawTile(tile: Tile, time: number, session: Session): void {
    const mine = tile.player === session.config.seat;
    // In "together" sections your friend's tiles sit exactly under yours.
    if (!mine && tile.phase === "sync") return;
    const { ctx, height } = this;
    const lane = this.width / LANES;
    const bottom = tileBottom(tile, time) * height;
    const length = tile.length * ROW * height;
    const top = bottom - length;
    if (bottom < 0 || top > height) return;

    const x = tile.lane * lane;
    const judged = session.judged.get(tile.id);
    if (!mine || (judged && judged !== "miss")) {
      ctx.fillStyle = "rgba(16,48,31,.22)";
      ctx.fillRect(x, top, lane, length - 1);
      return;
    }
    const fill = ctx.createLinearGradient(0, top, 0, bottom);
    if (judged === "miss") {
      fill.addColorStop(0, SCORE_RED);
      fill.addColorStop(1, "#8e0f24");
    } else if (tile.phase === "sync") {
      fill.addColorStop(0, "#ffe27a");
      fill.addColorStop(0.55, "#f4bc2c");
      fill.addColorStop(1, "#c98a06");
    } else {
      fill.addColorStop(0, "#070707");
      fill.addColorStop(0.8, "#101312");
      fill.addColorStop(1, "#26302b");
    }
    ctx.fillStyle = fill;
    ctx.fillRect(x, top, lane, length - 1);
    ctx.fillStyle = tile.phase === "sync" ? "rgba(255,255,255,.6)" : "rgba(255,255,255,.4)";
    ctx.fillRect(x, bottom - 6, lane, 5);
    if (tile.hold && judged !== "miss") this.drawHoldGuide(x, top, bottom, session.holding.has(tile.id));
  }

  /** A guide line and ring mark tiles to hold; the held part lights up as it passes. */
  private drawHoldGuide(x: number, top: number, bottom: number, held: boolean): void {
    const { ctx } = this;
    const lane = this.width / LANES;
    const middle = x + lane / 2;
    const line = this.height * BEAT_LINE;
    if (held && bottom > line) {
      ctx.fillStyle = "rgba(95,209,138,.55)";
      ctx.fillRect(x, Math.max(top, line), lane, bottom - Math.max(top, line));
    }
    const ring = held ? Math.max(top + 20, Math.min(line, bottom - 40)) : bottom - 40;
    ctx.strokeStyle = "rgba(255,255,255,.85)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(middle, top + 12);
    ctx.lineTo(middle, ring - 14);
    ctx.stroke();
    ctx.lineWidth = held ? 5 : 3;
    ctx.beginPath();
    ctx.arc(middle, ring, held ? 18 : 13, 0, Math.PI * 2);
    ctx.stroke();
  }

  private drawHud(session: Session, time: number, tiles: Tile[]): void {
    const { width } = this;
    // A lost life removes its snowman altogether.
    if (!this.sideHud) for (let i = 0; i < session.state.lives; i++) this.snowman(12 + i * 30, 16);
    // The countdown owns the screen until play starts.
    if (time < 0) return;
    if (!this.sideHud) this.text(String(session.state.score), width / 2, 92, 84, SCORE_RED);

    // Name whoever owns the next tile due on the beat line.
    const next = tiles.find((t) => t.time >= time - t.unitMs * (1 - BEAT_LINE));
    if (!next) return;
    const label =
      next.phase === "sync" ? "Together!" : next.player === session.config.seat ? "Your turn" : session.solo ? "Bot's turn" : "Friend's turn";
    this.text(label, width / 2, this.sideHud ? 64 : 142, 30, "#fff");
  }

  private snowman(x: number, y: number): void {
    if (!this.snowmanArt.complete) return;
    const { ctx } = this;
    ctx.save();
    ctx.shadowColor = "rgba(42,12,16,.45)";
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 3;
    ctx.drawImage(this.snowmanArt, x, y, SNOWMAN_SIZE, SNOWMAN_SIZE);
    ctx.restore();
  }

  private drawPopups(dt: number): void {
    this.popups = this.popups.filter((p) => (p.age += dt) < 0.8);
    for (const p of this.popups) {
      this.ctx.globalAlpha = Math.min(1, (0.8 - p.age) * 4);
      this.text(p.text, p.x, p.y - p.age * 40, p.size, "#fff");
    }
    this.ctx.globalAlpha = 1;
  }

  /** Thin condensed type with a soft drop shadow, never an outline. */
  private text(value: string, x: number, y: number, size: number, color: string): void {
    const { ctx } = this;
    ctx.save();
    ctx.font = `${size}px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "rgba(42,12,16,.45)";
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
    ctx.restore();
  }
}
