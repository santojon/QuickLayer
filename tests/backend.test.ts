import { describe, expect, it, vi } from "vitest";
import { historyOpening, checkedBackend } from "../src/backend";

describe("the backend's program", () => {
  const over = (answers: Readonly<Record<string, () => unknown>>) =>
    checkedBackend(async (method) => answers[method]?.());
  const fail = () => {
    throw new Error("refused");
  };

  it("is told stopped only when a failed call finds it so", async () => {
    let status = "running";
    const { call, state } = over({ read_value: fail, backend_status: () => status });
    await expect(call("read_value")).rejects.toThrow("refused");
    await vi.waitFor(() => expect(state.get().status).toBe("running"));
    status = "stopped";
    await expect(call("read_value")).rejects.toThrow("refused");
    await vi.waitFor(() => expect(state.get().status).toBe("stopped"));
    await call("write_value");
    expect(state.get().status).toBe("running");
  });

  it("is told stopped when the loader answers nothing", async () => {
    const { call, state } = over({ read_value: fail, backend_status: fail });
    await expect(call("read_value")).rejects.toThrow("refused");
    await vi.waitFor(() => expect(state.get().status).toBe("stopped"));
  });

  it("starts again when asked to, and tells what came of it", async () => {
    const answers = ["missing", "running"];
    const { state, startAgain } = over({ start_backend: () => answers.shift() });
    await startAgain();
    expect(state.get().status).toBe("missing");
    await startAgain();
    expect(state.get().status).toBe("running");
  });
});

describe("the history's opening", () => {
  it("is tried once at a time until it works, and never again after", async () => {
    const start = vi.fn().mockRejectedValueOnce(new Error("gone")).mockResolvedValue(undefined);
    const onError = vi.fn();
    const opening = historyOpening({ start }, onError);
    await Promise.all([opening.open(), opening.open()]);
    expect(start).toHaveBeenCalledOnce();
    expect(opening.state.get().hasFailed).toBe(true);
    expect(onError).toHaveBeenCalledOnce();
    await opening.open();
    await opening.opened;
    expect(opening.state.get().hasFailed).toBe(false);
    await opening.open();
    expect(start).toHaveBeenCalledTimes(2);
  });
});
