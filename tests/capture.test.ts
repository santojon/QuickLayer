import {
  type AppLifecycle,
  type AppLifecycleEvent,
  createAppLifecycle,
} from "@open-gaming-tools/steam";
import type { CaptureSignal } from "@shelveslabs/quicklayer-core";
import { describe, expect, it, vi } from "vitest";
import { lifecycleSource, signalOf } from "../src/capture";

const at = 1_000;
const event = (fields: Partial<AppLifecycleEvent>): AppLifecycleEvent => ({
  kind: "app.start",
  at,
  exact: true,
  ...fields,
});

function fakeLifecycle(running: AppLifecycle["running"], notices = ["lifetime"] as const) {
  const listeners = new Set<(event: AppLifecycleEvent) => void>();
  const lifecycle: AppLifecycle = {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    running,
    launch: () => ({ ok: true }),
    report: () => ({ notices: [...notices], runningList: true, launch: true }),
  };
  const tell = (e: AppLifecycleEvent) => {
    for (const listener of listeners) listener(e);
  };
  return { lifecycle, listeners, tell };
}

describe("capture from the app lifecycle", () => {
  it("maps each event, an inferred one as uncertain", () => {
    expect(signalOf(event({ appId: 620, name: "Game" }))).toEqual({
      kind: "app.start",
      appId: 620,
      name: "Game",
    });
    expect(signalOf(event({ appId: 620, exact: false }))).toEqual({
      kind: "app.start",
      appId: 620,
      snapshot: true,
    });
    expect(signalOf(event({ kind: "app.stop", appId: 620 }))).toEqual({
      kind: "app.stop",
      appId: 620,
    });
    expect(signalOf(event({ kind: "app.stop", appId: 620, exact: false }))).toEqual({
      kind: "app.stop",
      appId: 620,
      uncertain: true,
    });
    expect(signalOf(event({ kind: "suspend", exact: false }))).toEqual({
      kind: "suspend",
      uncertain: true,
    });
    expect(signalOf(event({ kind: "resume" }))).toEqual({ kind: "resume" });
    expect(signalOf(event({ kind: "idle" }))).toEqual({ kind: "idle", state: "idle" });
    expect(signalOf(event({ kind: "active" }))).toEqual({ kind: "idle", state: "active" });
    expect(signalOf(event({ appId: 0 }))).toBeNull();
  });

  it("starts the apps already running, dated when their start was heard", () => {
    const { lifecycle } = fakeLifecycle(() => [
      { appId: 10, name: "A" },
      { appId: 20, since: 500 },
    ]);
    const sink = vi.fn();
    lifecycleSource(lifecycle).start(sink);
    expect(sink.mock.calls).toEqual([
      [{ kind: "app.start", appId: 10, name: "A", snapshot: true }, undefined],
      [{ kind: "app.start", appId: 20 }, 500],
    ]);
  });

  it("passes each event with its time and stops listening once", () => {
    const fake = fakeLifecycle(() => []);
    const sink = vi.fn();
    const handle = lifecycleSource(fake.lifecycle).start(sink);
    fake.tell(event({ kind: "suspend" }));
    handle?.stop();
    handle?.stop();
    expect(sink.mock.calls).toEqual([[{ kind: "suspend" }, at]]);
    expect(fake.listeners.size).toBe(0);
  });

  it("is unavailable on a client that sends no app notices", () => {
    const { lifecycle, listeners } = fakeLifecycle(() => [], [] as never);
    expect(lifecycleSource(lifecycle).start(vi.fn())).toBeNull();
    expect(listeners.size).toBe(0);
  });

  it("records a play through the client's notices end to end", () => {
    let notify: ((notice: unknown) => void) | undefined;
    const global = {
      SteamClient: {
        GameSessions: {
          RegisterForAppLifetimeNotifications: (callback: (notice: unknown) => void) => {
            notify = callback;
            return { unregister: () => {} };
          },
        },
      },
      SteamUIStore: { RunningApps: [] },
    };
    const signals: CaptureSignal[] = [];
    const source = lifecycleSource(createAppLifecycle({ global }));
    const handle = source.start((signal) => signals.push(signal));
    notify?.({ unAppID: 620, bRunning: true });
    notify?.({ unAppID: 620, bRunning: false });
    handle?.stop();
    expect(signals).toEqual([
      { kind: "app.start", appId: 620 },
      { kind: "app.stop", appId: 620 },
    ]);
  });
});
