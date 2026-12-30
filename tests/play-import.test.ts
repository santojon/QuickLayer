import { describe, expect, it, vi } from "vitest";
import type { Call } from "../src/loader";
import { type PlayProgram, type PlayText, playImport } from "../src/play-import";

const PROGRAM: PlayProgram = {
  endings: [".json", ".zip"],
  neverOpens: ["secret.json"],
  database: {
    format: "some-tables",
    place: "Program/{account}/play.db",
    tables: { play: ["game", "seconds"] },
    archive: { manifest: "manifest.json", database: "play.db" },
  },
};
const PLAIN: PlayProgram = { endings: [".json"], neverOpens: [] };
const ZONE = "panel/import-time-zone";
const ACCOUNT = "76561190000000001";

type Answers = Readonly<Record<string, unknown>>;

const backend = (answers: Answers = {}) =>
  vi.fn(async (method: string, _args?: Answers) => {
    const answer = answers[method];
    if (answer instanceof Error) throw answer;
    return answer;
  });

function port(call: Call) {
  const made = playImport([PROGRAM], call);
  if (!made) throw new Error("no port");
  return made;
}

const denied = new Error(`denied: ${ACCOUNT}`);
const failed: PlayText = { ok: false, reason: "failed" };

describe("the way to another program's play history", () => {
  it("is not there while the core has no importer, and asks nothing", () => {
    const call = backend();
    expect(playImport(undefined, call)).toBeUndefined();
    expect(playImport([], call)).toBeUndefined();
    port(call);
    expect(call).not.toHaveBeenCalled();
  });

  it("finds each account's history at the importer's place", async () => {
    const kept = { account: ACCOUNT, size: 4096, modified: 1_796_943_600_000 };
    const call = backend({ find_play_history: [kept, { account: ACCOUNT }, null] });
    expect(await port(call).find(PROGRAM)).toEqual([kept]);
    expect(call).toHaveBeenCalledWith("find_play_history", { place: PROGRAM.database?.place });
    expect(await port(call).find(PLAIN)).toEqual([]);
    expect(await port(backend({ find_play_history: denied })).find(PROGRAM)).toEqual([]);
  });

  it("reads one account's tables as text", async () => {
    const call = backend({ read_play_history: { ok: true, text: "{}" } });
    expect(await port(call).readKept(PROGRAM, ACCOUNT)).toEqual({ ok: true, text: "{}" });
    expect(call).toHaveBeenCalledWith("read_play_history", {
      ...PROGRAM.database,
      account: ACCOUNT,
    });
    expect(await port(call).readKept(PLAIN, ACCOUNT)).toEqual(failed);
  });

  it("reads a picked file with the names never read", async () => {
    const call = backend({ read_chosen_play: { ok: true, text: "" } });
    const path = "/home/deck/Downloads/play.json";
    expect(await port(call).readChosen(PLAIN, path)).toEqual({ ok: true, text: "" });
    expect(call).toHaveBeenCalledWith("read_chosen_play", { path, endings: [".json"], never: [] });
    await port(call).readChosen(PROGRAM, path);
    expect(call).toHaveBeenLastCalledWith("read_chosen_play", {
      ...PROGRAM.database,
      path,
      endings: PROGRAM.endings,
      never: ["secret.json"],
    });
  });

  it("gives a known reason, and never the text of an error", async () => {
    const answered = (answer: unknown) =>
      port(backend({ read_play_history: answer })).readKept(PROGRAM, ACCOUNT);
    expect(await answered({ ok: false, reason: "in-use" })).toEqual({
      ok: false,
      reason: "in-use",
    });
    expect(await answered({ ok: false, reason: "unsettled" })).toMatchObject({
      reason: "unsettled",
    });
    for (const odd of [denied, undefined, { ok: false, reason: "odd" }, { ok: true, text: 3 }]) {
      expect(await answered(odd)).toEqual(failed);
    }
  });

  it("stops the reading, whether or not the backend answers", async () => {
    const call = backend();
    await port(call).stop();
    expect(call).toHaveBeenCalledWith("stop_play_reading");
    await port(backend({ stop_play_reading: denied })).stop();
  });

  it("gives the history's id for an account's number", async () => {
    const id = "0123456789abcdef".repeat(2);
    const call = backend({ account_id: id });
    expect(await port(call).account(ACCOUNT)).toBe(id);
    expect(call).toHaveBeenCalledWith("account_id", { steam_id: ACCOUNT });
    expect(await port(backend({ account_id: denied })).account("12")).toBeNull();
  });

  it("tells the time zone kept from the device's, and from one it could not read", async () => {
    const call = backend({ read_value: "Asia/Tokyo" });
    expect(await port(call).timeZone()).toEqual({ timeZone: "Asia/Tokyo", kept: true });
    expect(call).toHaveBeenCalledWith("read_value", { name: ZONE });
    const own = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const none = await port(backend({ read_value: null })).timeZone();
    expect(none).toEqual({ timeZone: own, kept: false });
    expect(await port(backend({ read_value: denied })).timeZone()).toBeNull();
    expect(await port(backend({ read_value: 3 })).timeZone()).toBeNull();
  });

  it("keeps the first import's time zone and never another over it", async () => {
    const keep = (answers: Answers) => {
      const call = backend(answers);
      const kept = port(call).keepTimeZone("Asia/Tokyo");
      return kept.then((done) => ({ done, written: call.mock.calls.length > 1 }));
    };
    const first = backend();
    expect(await port(first).keepTimeZone("Asia/Tokyo")).toBe(true);
    expect(first).toHaveBeenCalledWith("write_value", { name: ZONE, value: "Asia/Tokyo" });
    expect(await keep({ read_value: "Asia/Tokyo" })).toEqual({ done: true, written: false });
    expect(await keep({ read_value: "Europe/Paris" })).toEqual({ done: false, written: false });
    expect(await keep({ read_value: denied })).toEqual({ done: false, written: false });
    expect(await keep({ write_value: denied })).toEqual({ done: false, written: true });
  });

  it("keeps the games the user linked, each program's apart, and none it cannot read", async () => {
    const files = new Map<unknown, unknown>();
    const answers: Record<string, (args?: Answers) => unknown> = {
      read_value: (args) => files.get(args?.name),
      write_value: (args) => void files.set(args?.name, args?.value),
    };
    const call = vi.fn(async (method: string, args?: Answers) => answers[method]?.(args));
    const plays = port(call);
    expect(await plays.links({ origin: "one" })).toEqual({});
    await plays.keepLinks({ origin: "one" }, { "rom:7": 42 });
    await plays.keepLinks({ origin: "two" }, { "rom:7": 99 });
    await plays.keepLinks({ origin: "one" }, { "rom:8": 43 });
    expect(await plays.links({ origin: "one" })).toEqual({ "rom:8": 43 });
    expect(await plays.links({ origin: "two" })).toEqual({ "rom:7": 99 });
    files.set("panel/import-links", { one: { "rom:8": "43" } });
    expect(await plays.links({ origin: "one" })).toEqual({});
  });

  it("leaves the kept links as they are when they cannot be read first", async () => {
    const call = vi.fn(async (method: string) => {
      if (method === "read_value") throw denied;
      return undefined;
    });
    await expect(port(call).keepLinks({ origin: "one" }, {})).rejects.toThrow();
    expect(call).not.toHaveBeenCalledWith("write_value", expect.anything());
  });
});
