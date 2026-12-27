import {
  createStore,
  type Engine,
  type LeaseState,
  memoryKeyValue,
} from "@shelveslabs/quicklayer-core";
import { NoticeImage } from "@shelveslabs/quicklayer-core/presentation";
import { afterEach, describe, expect, it, vi } from "vitest";
import { version } from "../package.json";
import type { EditionContext } from "../src/context";
import { loaderOf } from "../src/loader";
import { noticeOnDemand, toastNotices, toastUpdates } from "../src/notices";
import { settingsOver } from "../src/settings";
import { memberOf, methodOf } from "../src/shape";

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

describe("the notice a build that counts the library's reads shows on demand", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const i18n = { t: (key: string, values?: { version?: string }) => `${key} ${values?.version}` };
  const toaster = () => ({ toast: vi.fn() });

  function countedLoad(entry: object, scope: object) {
    vi.stubGlobal("__QL_QA_LIBRARY_ACCESS__", "count");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    noticeOnDemand(scope, { i18n } as unknown as EditionContext, loaderOf(entry, scope).toast);
    const qa = memberOf(scope, "__QUICKLAYER_QA__");
    const notices = () =>
      memberOf(memberOf(methodOf(qa, "libraryAccess")?.(), "capabilities"), "notifications");
    return { show: () => methodOf(qa, "notice")?.(), notices };
  }

  it("takes the entry's toaster, with the update notice's look, and leaves the library", () => {
    const own = toaster();
    const { show, notices } = countedLoad({ toaster: own }, { DFL: { toaster: toaster() } });
    expect(show()).toBe(true);
    const toast = own.toast.mock.calls[0]?.[0];
    expect(toast).toMatchObject({ title: "QuickLayer", body: `notice.update ${version}` });
    expect(toast.logo.props).toEqual({ kind: "update" });
    expect(notices()).toBeUndefined();
  });

  it("takes the connected toaster next, asked for at the first notice", () => {
    const linked = toaster();
    const connect = vi.fn(() => ({ toaster: linked }));
    const scope = {
      __DECKY_SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED_deckyLoaderAPIInit: { connect },
      DFL: { toaster: toaster() },
    };
    const { show, notices } = countedLoad({}, scope);
    expect(connect).not.toHaveBeenCalled();
    expect([show(), show()]).toEqual([true, true]);
    expect(connect).toHaveBeenCalledOnce();
    expect(linked.toast).toHaveBeenCalledTimes(2);
    expect(notices()).toBeUndefined();
  });

  it("reads the library's toaster at the notice, and only with no other lent", () => {
    const lent = toaster();
    const { show, notices } = countedLoad({}, { DFL: { toaster: lent } });
    expect(notices()).toBeUndefined();
    expect(show()).toBe(true);
    expect(lent.toast).toHaveBeenCalledOnce();
    // Once to find the toaster and once to call it.
    expect(notices()).toEqual({ count: 2, denied: 0, members: { toaster: 2 } });
  });

  it("answers false with no toaster lent", () => {
    expect(countedLoad({}, { DFL: {} }).show()).toBe(false);
  });
});
