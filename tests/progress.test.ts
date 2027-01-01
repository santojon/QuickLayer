import {
  type CaptureSink,
  createEngine,
  DAY,
  memoryKeyValue,
  MINUTE,
} from "@shelveslabs/quicklayer-core";
import { manualTime } from "@shelveslabs/quicklayer-core/testing";
import type { AppAchievementsRead } from "@open-gaming-tools/steam";
import { expect, it, vi } from "vitest";
import { clientAchievements, gameProgress } from "../src/progress";
import { settingsOver } from "../src/settings";

const APP = 910001;
const SHORTCUT = 0x8000_0000;
const TICK = 60_000;

const settled = () => new Promise((done) => setTimeout(done, 5));

// An engine that saw the game played ten days ago, and the way to send it more.
async function engineOver(appId: number) {
  const time = manualTime();
  let sink: CaptureSink | undefined;
  const source = {
    id: "manual",
    start(given: CaptureSink) {
      sink = given;
      return { stop: () => undefined };
    },
  };
  const engine = createEngine({
    kv: memoryKeyValue(),
    storage: "memory",
    clock: time.clock,
    scheduler: time.scheduler,
    source,
  });
  await engine.start();
  sink?.({ kind: "app.start", appId });
  await settled();
  time.advance(20 * MINUTE);
  sink?.({ kind: "app.stop", appId });
  await settled();
  time.advance(10 * DAY);
  const play = () => sink?.({ kind: "app.start", appId });
  return {
    engine,
    play,
    // Ends the running session and starts the next one, long after it.
    async playAgain() {
      sink?.({ kind: "app.stop", appId });
      await settled();
      time.advance(10 * DAY);
      play();
      await settled();
    },
  };
}

const LOOK = {
  appId: APP,
  installed: true,
  known: true,
  tracking: true,
  files: 1,
  bytes: 1,
  complete: true,
};

function backend(answers: Record<string, unknown>) {
  return vi.fn(async (method: string, _args?: Readonly<Record<string, unknown>>) => {
    if (!(method in answers)) throw new Error("the compiled backend is not running");
    return answers[method];
  });
}

const READ: AppAchievementsRead = {
  state: "read",
  achievements: [
    { id: "first", achieved: true },
    { id: "second", achieved: false },
  ],
};

async function started(answers: Record<string, unknown>, on = true, found = READ, appId = APP) {
  const { engine, play, playAgain } = await engineOver(appId);
  const settings = settingsOver(memoryKeyValue(), vi.fn()).port;
  for (const id of ["readSaves", "savesAccepted", "reentry", "reentryBar"]) settings.set(id, on);
  const call = backend(answers);
  const warn = vi.fn();
  const apps = { achievementsRead: vi.fn(async () => found) };
  const progress = gameProgress({ call, apps, settings, engine, scope: window, warn });
  const stop = progress.follow();
  play();
  await settled();
  return { progress, settings, apps, call, warn, playAgain, stop };
}

it("opens a game back after a break as Reentry, with its achievements from the client", async () => {
  const { progress, call, stop } = await started({
    game_progress_refresh: { list: "ready", known: 1, installed: 2, checkedAt: 1 },
    game_progress_session_start: LOOK,
  });
  expect(call).toHaveBeenCalledWith("game_progress_refresh", { every_days: 7, force: false });
  expect(call).toHaveBeenCalledWith("game_progress_session_start", { app_id: APP });
  const { reentry } = progress.reentry.state.get();
  expect(reentry).toMatchObject({ appId: APP, open: true });
  expect(reentry?.achievements).toMatchObject({ unlocked: 1, total: 2 });
  stop();
  expect(progress.reentry.state.get().reentry).toBeNull();
});

it.each([
  ["game that has none, as no failure", APP, "none", 0],
  ["game whose own were not read, saying so", APP, "unread", 1],
  ["shortcut, as no failure", SHORTCUT, "unread", 0],
] as const)("opens it without the achievements of a %s", async (_said, appId, state, told) => {
  const answers = {
    game_progress_refresh: { list: "ready", known: 1, installed: 2, checkedAt: 1 },
    game_progress_session_start: { ...LOOK, appId },
  };
  const game = await started(answers, true, { state }, appId);
  const { progress, settings, apps, warn } = game;
  const warned = () => warn.mock.calls.filter(([what]) => what === "the achievements").length;
  settings.set("reentryKeepBar", true);
  await settled();
  expect(progress.reentry.state.get().reentry).toMatchObject({
    appId,
    open: true,
    achievements: undefined,
  });
  expect([apps.achievementsRead.mock.calls.length, warned()]).toEqual([1, told]);
  await game.playAgain();
  expect([apps.achievementsRead.mock.calls.length, warned()]).toEqual([2, 2 * told]);
  game.stop();
});

it("tells a game that has no achievements from one not read", async () => {
  const from = (found: AppAchievementsRead, appId = APP) =>
    clientAchievements({ achievementsRead: async () => found }).achievements(appId);
  expect(await from(READ)).toHaveLength(2);
  expect(await from({ state: "none" })).toEqual([]);
  expect(await from({ state: "unread" })).toBeUndefined();
  expect(await from({ state: "unread" }, SHORTCUT - 1)).toBeUndefined();
  expect(await from({ state: "unread" }, SHORTCUT)).toEqual([]);
});

it("shrinks it at the session's first new save, looked for while it is open", async () => {
  const ticks = new Map<number, () => void>();
  const timer = vi.spyOn(window, "setInterval").mockImplementation((run, ms) => {
    ticks.set(ms ?? 0, run as () => void);
    return ms as never;
  });
  const cleared = vi.spyOn(window, "clearInterval");
  const { progress, stop } = await started({
    game_progress_refresh: { list: "ready" },
    game_progress_session_start: LOOK,
    game_progress_session_check: { appId: APP, tracking: true, complete: true, saved: true },
  });
  ticks.get(TICK)?.();
  await settled();
  expect(progress.reentry.state.get().reentry?.open).toBe(false);
  expect(cleared).toHaveBeenCalledWith(TICK);
  stop();
  timer.mockRestore();
  cleared.mockRestore();
});

it("says the list was not checked where the compiled backend is not there", async () => {
  const { progress, warn, stop } = await started({});
  expect(progress.saves.list?.state.get().failed).toBe(true);
  expect(warn).toHaveBeenCalledWith("the list of save places", expect.any(Error));
  stop();
});

it("asks nothing while it is off", async () => {
  const { progress, call, stop } = await started({}, false);
  expect(call).not.toHaveBeenCalled();
  expect(progress.reentry.state.get().reentry).toBeNull();
  stop();
});
