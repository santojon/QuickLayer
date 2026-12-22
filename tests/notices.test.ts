import {
  createStore,
  type Engine,
  type LeaseState,
  memoryKeyValue,
} from "@shelveslabs/quicklayer-core";
import { NoticeImage } from "@shelveslabs/quicklayer-core/presentation";
import { describe, expect, it, vi } from "vitest";
import type { EditionContext } from "../src/context";
import { toastNotices, toastUpdates } from "../src/notices";
import { settingsOver } from "../src/settings";

const ON = { showNotices: true, noticeSaveFailed: true };

function standIn(held: boolean) {
  const state = createStore({ saveFailed: false });
  const engine = { state, current: () => null } as unknown as Engine;
  const lease = createStore<{ readonly state: LeaseState | null }>({
    state: { held, holder: held ? "quicklayer-loader" : "quicklayer-hub" } as LeaseState,
  });
  const ctx = {
    engine,
    lease,
    i18n: { t: (key: string) => key },
    names: () => undefined,
  } as unknown as EditionContext;
  const settings = settingsOver(memoryKeyValue(), vi.fn());
  for (const [id, value] of Object.entries(ON)) settings.port.set(id, value);
  return { ctx, settings, fail: () => state.set({ saveFailed: true }) };
}

describe("the notices on the loader's toaster", () => {
  it("shows a notice the user turned on while this copy records play", () => {
    const s = standIn(true);
    const toast = vi.fn();
    toastNotices(s.ctx, toast, s.settings, vi.fn());
    s.fail();
    expect(toast).toHaveBeenCalledOnce();
    expect(toast.mock.calls[0]?.[0]).toMatchObject({ title: "QuickLayer" });
  });

  it("stays quiet while another copy records play", () => {
    const s = standIn(false);
    const toast = vi.fn();
    toastNotices(s.ctx, toast, s.settings, vi.fn());
    s.fail();
    expect(toast).not.toHaveBeenCalled();
  });

  it("only logs a notice where the loader lends no toaster", () => {
    const s = standIn(true);
    const warn = vi.fn();
    toastNotices(s.ctx, () => false, s.settings, warn);
    s.fail();
    expect(warn).toHaveBeenCalledWith("no toaster for the notice", "notice.save-failed");
  });

  it("shows nothing once stopped, as the plugin unloads", () => {
    const s = standIn(true);
    const toast = vi.fn(() => true);
    const stop = toastNotices(s.ctx, toast, s.settings, vi.fn());
    stop();
    s.fail();
    expect(toast).not.toHaveBeenCalled();
  });

  it("shows the notice's kind beside a notice about no game", () => {
    const s = standIn(true);
    const toast = vi.fn((_: unknown) => true);
    toastNotices(s.ctx, toast, s.settings, vi.fn());
    s.fail();
    const logo = toast.mock.calls[0]?.[0] as { logo: { type: unknown; props: unknown } };
    expect(logo.logo.type).toBe(NoticeImage);
    expect(logo.logo.props).toEqual({ kind: "save-failed" });
  });

  it("shows the game's picture with the kind beside a notice about a game", () => {
    const s = standIn(true);
    let current = { appId: 7, start: 1, activeMs: 0, uncertainMs: 0, startUncertain: false };
    const state = createStore({ saveFailed: false, tick: 0 });
    const art = { request: vi.fn() };
    const ctx = {
      ...s.ctx,
      engine: {
        state,
        current: () => current,
        detail: () => ({ sessions: [] }),
      } as unknown as Engine,
      art,
    } as unknown as EditionContext;
    s.settings.port.set("noticeDuration", true);
    s.settings.port.set("noticeDurationMinutes", 15);
    const toast = vi.fn((_: unknown) => true);
    toastNotices(ctx, toast, s.settings, vi.fn());
    current = { ...current, activeMs: 16 * 60_000 };
    state.set({ saveFailed: false, tick: 1 });
    const logo = toast.mock.calls[0]?.[0] as { logo: { type: unknown; props: unknown } };
    expect(logo.logo.type).toBe(NoticeImage);
    expect(logo.logo.props).toEqual({ kind: "duration", appId: 7, art });
    expect(art.request).toHaveBeenCalledWith([7]);
  });

  it.each([
    ["the notices are off", { showNotices: false }],
    ["that notice is off", { noticeSaveFailed: false }],
  ])("stays quiet while %s", (_, change) => {
    const s = standIn(true);
    for (const [id, value] of Object.entries(change)) s.settings.port.set(id, value);
    const toast = vi.fn(() => true);
    toastNotices(s.ctx, toast, s.settings, vi.fn());
    s.fail();
    expect(toast).not.toHaveBeenCalled();
  });
});

describe("the update notice", () => {
  it("tells each new version once, and nothing without the check", () => {
    const state = createStore<{ found: { version: string } | null }>({ found: null });
    const ctx = {
      updates: { state },
      i18n: { t: (key: string, values?: { version?: string }) => `${key} ${values?.version}` },
    } as unknown as EditionContext;
    const toast = vi.fn((_: unknown) => true);
    const stop = toastUpdates(ctx, toast);
    state.set({ found: { version: "1.2.0" } });
    state.set({ found: { version: "1.2.0" } });
    state.set({ found: null });
    expect(toast).toHaveBeenCalledOnce();
    expect(toast.mock.calls[0]?.[0]).toMatchObject({ body: "notice.update 1.2.0" });
    const logo = toast.mock.calls[0]?.[0] as { logo: { type: unknown; props: unknown } };
    expect(logo.logo.type).toBe(NoticeImage);
    expect(logo.logo.props).toEqual({ kind: "update" });
    stop?.();
    expect(toastUpdates({} as EditionContext, toast)).toBeUndefined();
  });
});
