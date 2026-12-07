/** Background music for every screen except the tile board. Browsers only allow it after a first tap. */
import { getMuted, setMuted } from "../storage";

const track = new Audio("/audio/bgm.mp3");
track.loop = true;
track.volume = 0.4;
track.preload = "auto";

let active = false;
let muted = getMuted();

function sync(): void {
  if (active && !muted) {
    // Rejected until the player has tapped something; the next gesture retries.
    track.play().catch(() => undefined);
  } else {
    track.pause();
  }
}

window.addEventListener("pointerdown", sync, { capture: true });
window.addEventListener("keydown", sync, { capture: true });

/** Music plays while a menu screen is showing and stops on the board. */
export function setBgmActive(value: boolean): void {
  active = value;
  sync();
}

export const isBgmMuted = (): boolean => muted;

export function toggleBgm(): boolean {
  muted = !muted;
  setMuted(muted);
  sync();
  return muted;
}
