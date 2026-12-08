import { describe, expect, it, vi } from "vitest";
import { loaderOf } from "../src/loader";

describe("the loader", () => {
  it("calls through an entry's API that wraps the answer", async () => {
    const callPluginMethod = vi.fn(async () => ({ success: true, result: 42 }));
    const loader = loaderOf({ callPluginMethod }, {});
    expect(await loader.call("read_value", { name: "history/raw" })).toBe(42);
    expect(callPluginMethod).toHaveBeenCalledWith("read_value", { name: "history/raw" });
    expect(await loader.call("user_folder")).toBe(42);
    expect(callPluginMethod).toHaveBeenLastCalledWith("user_folder", {});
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

  it("takes the router hook and the picker from the library when the API lacks them", () => {
    const openFilePicker = vi.fn();
    const library = { routerHook: "library hook", openFilePicker };
    const loader = loaderOf({ call: vi.fn() }, { DFL: library });
    expect(loader.library).toBe(library);
    expect(loader.routerHook).toBe("library hook");
    loader.pick?.(1, "/home");
    expect(openFilePicker).toHaveBeenCalledWith(1, "/home");
  });

  it("rejects a call when the loader offers none", async () => {
    const loader = loaderOf({}, {});
    await expect(loader.call("read_value")).rejects.toThrow("no backend call");
    expect(loader.pick).toBeUndefined();
  });
});
