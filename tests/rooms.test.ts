import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Lobby, type Peer } from "../netlify/server/rooms";
import type { ClientMessage, ServerMessage } from "../shared/protocol";

class FakePeer implements Peer {
  inbox: ServerMessage[] = [];
  send(data: string) {
    this.inbox.push(JSON.parse(data) as ServerMessage);
  }
  last<T extends ServerMessage["type"]>(type: T) {
    return this.inbox.filter((m): m is Extract<ServerMessage, { type: T }> => m.type === type).at(-1);
  }
}

const say = (lobby: Lobby, peer: Peer, message: ClientMessage) => lobby.handle(peer, JSON.stringify(message));

describe("lobby", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const pair = () => {
    const lobby = new Lobby();
    const a = new FakePeer();
    const b = new FakePeer();
    say(lobby, a, { type: "create", songId: "jingle", instrument: "xylophone" });
    const code = a.last("joined")!.code;
    say(lobby, b, { type: "join", code });
    return { lobby, a, b, code };
  };

  it("gives the two players different instruments", () => {
    const { a } = pair();
    expect(a.last("room")!.room.players.map((p) => p?.instrument)).toEqual(["xylophone", "piano"]);
  });

  it("rejects a third player and bad input", () => {
    const { lobby, code } = pair();
    const c = new FakePeer();
    say(lobby, c, { type: "join", code });
    expect(c.last("error")?.fatal).toBe(true);
    lobby.handle(c, "not json");
    lobby.handle(c, "null");
  });

  it("starts both on the same clock and ends a run nobody plays", () => {
    const { lobby, a, b } = pair();
    say(lobby, a, { type: "ready", ready: true });
    say(lobby, b, { type: "ready", ready: true });
    expect(a.last("start")).toEqual(b.last("start"));
    vi.advanceTimersByTime(60_000);
    expect(b.last("state")!.state.over).toBe(true);
  });

  it("lets a dropped player rejoin the run, then expires empty rooms", () => {
    const { lobby, a, b, code } = pair();
    const token = b.last("joined")!.token;
    say(lobby, a, { type: "ready", ready: true });
    say(lobby, b, { type: "ready", ready: true });
    lobby.disconnect(b);
    const again = new FakePeer();
    say(lobby, again, { type: "join", code, token });
    expect(again.last("joined")!.seat).toBe(1);
    expect(again.last("start")).toBeDefined();
    lobby.disconnect(a);
    lobby.disconnect(again);
    vi.advanceTimersByTime(61_000);
    expect(lobby.size).toBe(0);
  });
});
