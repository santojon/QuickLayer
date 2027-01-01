import { afterEach, describe, expect, it, vi } from "vitest";
import { loaderOf } from "../src/loader";
import { memberOf, methodOf } from "../src/shape";

describe("the loader", () => {
  it("calls through an entry's API that wraps the answer", async () => {
    const callPluginMethod = vi.fn(async () => ({ success: true, result: 42 }));
    const loader = loaderOf({ callPluginMethod }, {});
    expect(await loader.call("read_value", { name: "history/raw" })).toBe(42);
    expect(callPluginMethod).toHaveBeenCalledWith("read_value", { name: "history/raw" });
    expect(await loader.call("user_folder")).toBe(42);
    expect(callPluginMethod).toHaveBeenLastCalledWith("user_folder", {});
  });

  it("rejects a call the loader answers as failed", async () => {
    const callPluginMethod = async () => ({ success: false, result: "the backend keeps stopping" });
    const { call } = loaderOf({ callPluginMethod }, {});
    await expect(call("read_value", { name: "history/raw" })).rejects.toThrow("keeps stopping");
  });

  it("connects when the entry is called with nothing, and calls with one object", async () => {
    const call = vi.fn(async () => "answer");
    const connect = vi.fn(() => ({ call, routerHook: "hook" }));
    const scope = {
      __DECKY_SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED_deckyLoaderAPIInit: { connect },
    };
    const loader = loaderOf(undefined, scope);
    expect(connect).toHaveBeenCalledWith(1, "QuickLayer");
    expect(await loader.call("account_id", { steam_id: "x" })).toBe("answer");
    expect(call).toHaveBeenCalledWith("account_id", { steam_id: "x" });
    expect(loader.routerHook).toBe("hook");
  });

  it("takes the router hook from the library when the API lacks it", () => {
    const library = { routerHook: "library hook" };
    const loader = loaderOf({ call: vi.fn() }, { DFL: library });
    expect(loader.library).toBe(library);
    expect(loader.routerHook).toBe("library hook");
  });

  it("shows toasts on the entry's toaster, then the connected one's, then the library's", () => {
    const toaster = () => ({ toast: vi.fn() });
    const [own, linked, lent] = [toaster(), toaster(), toaster()];
    const connect = vi.fn(() => ({ toaster: linked }));
    const scope = {
      __DECKY_SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED_deckyLoaderAPIInit: { connect },
      DFL: { toaster: lent },
    };
    expect(loaderOf({ toaster: own }, scope).toast({ title: "a" })).toBe(true);
    expect(own.toast).toHaveBeenCalledWith({ title: "a" });
    expect(connect).not.toHaveBeenCalled();
    expect(loaderOf({}, scope).toast({ title: "b" })).toBe(true);
    expect(linked.toast).toHaveBeenCalledWith({ title: "b" });
    expect(loaderOf({}, { DFL: { toaster: lent } }).toast({ title: "c" })).toBe(true);
    expect(lent.toast).toHaveBeenCalledWith({ title: "c" });
  });

  it("answers false for a toast where nothing lends a toaster", () => {
    expect(loaderOf({}, {}).toast({ title: "d" })).toBe(false);
  });

  it("rejects a call when the loader offers none", async () => {
    const loader = loaderOf({}, {});
    await expect(loader.call("read_value")).rejects.toThrow("no backend call");
  });
});

describe("the loader in a build that counts the library's reads", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const builtWith = (flag: string) => {
    vi.stubGlobal("__QL_QA_LIBRARY_ACCESS__", flag);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  };

  const countOn = (scope: object) =>
    methodOf(memberOf(scope, "__QUICKLAYER_QA__"), "libraryAccess")?.();

  const thrownBy = (attempt: () => unknown) => {
    try {
      attempt();
    } catch (error) {
      return error;
    }
  };

  it("counts a read of the library, and goes on when the plugin starts again", () => {
    builtWith("count");
    const library = { showModal: vi.fn(), routerHook: "library hook" };
    const scope = { DFL: library };
    const loader = loaderOf({ call: vi.fn() }, scope);
    expect(loader.routerHook).toBe("library hook");
    expect(memberOf(loader.library, "showModal")).toBe(library.showModal);
    expect(countOn(scope)).toMatchObject({
      mode: "count",
      lib_access_count: 3,
      lib_denied_count: 0,
      capabilities: {
        global: { count: 1 },
        routes: { members: { routerHook: 1 } },
        "menus-modals": { members: { showModal: 1 } },
      },
    });
    memberOf(loaderOf({ call: vi.fn() }, scope).library, "showModal");
    expect(countOn(scope)).toMatchObject({
      lib_access_count: 6,
      capabilities: { global: { count: 2 }, "menus-modals": { members: { showModal: 2 } } },
    });
  });

  it("refuses the library under deny, each time the plugin starts", () => {
    builtWith("deny");
    const scope = { DFL: { showModal: vi.fn() } };
    for (const times of [1, 2]) {
      expect(thrownBy(() => loaderOf({}, scope))).toMatchObject({ name: "LibraryAccessDenied" });
      expect(countOn(scope)).toMatchObject({
        mode: "deny",
        lib_access_count: times,
        lib_denied_count: times,
      });
    }
  });

  it("refuses a read of a listed capability, each time the plugin starts", () => {
    builtWith("deny:menus-modals");
    const library = { showModal: vi.fn(), Focusable: () => null };
    const scope = { DFL: library };
    for (const times of [1, 2]) {
      const lent = loaderOf({ routerHook: "hook" }, scope).library;
      expect(memberOf(lent, "Focusable")).toBe(library.Focusable);
      expect(thrownBy(() => memberOf(lent, "showModal"))).toMatchObject({
        name: "LibraryAccessDenied",
      });
      expect(countOn(scope)).toMatchObject({
        denies: ["menus-modals"],
        lib_access_count: 3 * times,
        lib_denied_count: times,
      });
    }
    expect(library.showModal).not.toHaveBeenCalled();
  });

  it("does not start with a value it does not know", () => {
    builtWith("yes");
    expect(() => loaderOf({}, { DFL: {} })).toThrow("count, deny or deny:<capability>");
  });

  it("adds its count to the global object and touches nothing else there", () => {
    builtWith("count");
    const library = Object.freeze({ showModal: vi.fn() });
    const scope = { DFL: library, other: 1 };
    expect(memberOf(loaderOf({}, scope).library, "showModal")).toBe(library.showModal);
    expect(Object.keys(scope)).toEqual(["DFL", "other", "__QUICKLAYER_QA__"]);
    expect(scope.DFL).toBe(library);
  });

  it("stays out of a build made without the variable", () => {
    const scope = { DFL: {} };
    expect(loaderOf({}, scope).library).toBe(scope.DFL);
    expect(scope).not.toHaveProperty("__QUICKLAYER_QA__");
  });
});
