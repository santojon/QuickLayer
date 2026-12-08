import { afterEach, describe, expect, it, vi } from "vitest";
import { backendKeyValue, limited } from "../src/storage";

describe("the backend's values", () => {
  afterEach(() => vi.useRealTimers());

  it("keeps each key as a value of its folder, and reads none as undefined", async () => {
    const files = new Map<string, unknown>();
    const answers: Record<string, (name: string, value: unknown) => void> = {
      write_value: (name, value) => void files.set(name, value),
      remove_value: (name) => void files.delete(name),
    };
    const call = vi.fn(async (method: string, args?: Readonly<Record<string, unknown>>) => {
      const name = String(args?.name);
      answers[method]?.(name, args?.value);
      return files.get(name) ?? null;
    });
    const kv = backendKeyValue(call, "history");
    expect(await kv.get("raw")).toBeUndefined();
    await kv.set("raw", [1, 2]);
    expect(files.get("history/raw")).toEqual([1, 2]);
    expect(await kv.get("raw")).toEqual([1, 2]);
    await kv.remove("raw");
    expect(await kv.get("raw")).toBeUndefined();
  });

  it("gives up on a call that outlives its limit and clears its timer", async () => {
    vi.useFakeTimers();
    const slow = limited(() => new Promise(() => {}), 1_000);
    const late = expect(slow("read_value")).rejects.toThrow("read_value took longer");
    await vi.advanceTimersByTimeAsync(1_000);
    await late;
    await limited(async () => "fast", 1_000)("user_folder");
    expect(vi.getTimerCount()).toBe(0);
  });
});
