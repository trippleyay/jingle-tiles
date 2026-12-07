/** Per-device conveniences. Every access is guarded: storage can be blocked. */
function read(store: () => Storage, key: string): string | null {
  try {
    return store().getItem(key);
  } catch {
    return null;
  }
}
function write(store: () => Storage, key: string, value: string): void {
  try {
    store().setItem(key, value);
  } catch {
    // Playing without persistence is fine.
  }
}

export const getBest = (songId: string): number => Number(read(() => localStorage, `best.${songId}`)) || 0;
export const setBest = (songId: string, score: number): void => write(() => localStorage, `best.${songId}`, String(score));
export const getMuted = (): boolean => read(() => localStorage, "musicMuted") === "1";
export const setMuted = (muted: boolean): void => write(() => localStorage, "musicMuted", muted ? "1" : "0");
export const getToken = (code: string): string | undefined => read(() => sessionStorage, `seat.${code}`) ?? undefined;
export const setToken = (code: string, token: string): void => write(() => sessionStorage, `seat.${code}`, token);
