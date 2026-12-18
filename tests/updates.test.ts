import { memoryKeyValue } from "@shelveslabs/quicklayer-core";
import { describe, expect, it, vi } from "vitest";
import { settingsOver } from "../src/settings";
import { foundIn, updatesOver } from "../src/updates";

const settle = () => new Promise((done) => setTimeout(done, 0));

const RELEASES = "https://github.com/santojon/QuickLayer/releases";
const PAGE = `${RELEASES}/tag/v1.2.0`;

function standIn(answer: unknown) {
  const settings = settingsOver(memoryKeyValue(), vi.fn());
  const device = memoryKeyValue();
  const call = vi.fn(async (): Promise<unknown> => answer);
  const clock = { at: 0 };
  const browse = vi.fn();
  const updates = updatesOver(call, settings.port, device, vi.fn(), browse, () => clock.at);
  return { settings, device, call, clock, browse, updates };
}

const MINUTE = 60_000;

describe("the update check", () => {
  it("reads a version and its release's page, and nothing else", () => {
    expect(foundIn({ version: "1.2.0", page: PAGE, notes: "Fixes" })).toEqual({
      version: "1.2.0",
      page: PAGE,
    });
    expect(foundIn(null)).toBeNull();
    expect(foundIn({ version: 3 })).toBeNull();
  });

  it("takes only a page under the releases', else the releases' own", () => {
    for (const page of [undefined, "https://example.com/v1.2.0", `${RELEASES}-elsewhere/v1.2.0`])
      expect(foundIn({ version: "1.2.0", page })?.page).toBe(RELEASES);
  });

  it("opens the release's page in the browser, and offers no opening without one", async () => {
    const s = standIn({ version: "1.2.0", page: PAGE });
    s.updates.follow();
    await settle();
    s.updates.open?.();
    expect(s.browse).toHaveBeenCalledWith(PAGE);
    const blind = updatesOver(s.call, s.settings.port, s.device, vi.fn());
    expect(blind.open).toBeUndefined();
  });

  it("asks only once it follows the switches, and on the beta channel when chosen", async () => {
    const s = standIn({ version: "1.2.0" });
    expect(s.call).not.toHaveBeenCalled();
    const stop = s.updates.follow();
    await settle();
    expect(s.call).toHaveBeenCalledWith("latest_release", { beta: false });
    expect(s.updates.state.get().found?.version).toBe("1.2.0");
    s.settings.port.set("betaChannel", true);
    await settle();
    expect(s.call).toHaveBeenLastCalledWith("latest_release", { beta: true });
    stop();
  });

  it("asks nothing with the check off, and forgets what it found", async () => {
    const s = standIn({ version: "1.2.0" });
    s.settings.port.set("checkUpdates", false);
    s.updates.follow();
    await settle();
    expect(s.call).not.toHaveBeenCalled();
    expect(s.updates.state.get().found).toBeNull();
  });

  it("leaves a dismissed version out on this device", async () => {
    const s = standIn({ version: "1.2.0" });
    s.updates.follow();
    await settle();
    s.updates.dismiss("1.2.0");
    expect(s.updates.state.get().found).toBeNull();
    expect(await s.device.get("dismissed-update")).toBe("1.2.0");
    const again = updatesOver(s.call, s.settings.port, s.device, vi.fn());
    again.follow();
    await settle();
    expect(again.state.get().found).toBeNull();
  });

  it("asks again as the panel opens a minute after the last answer", async () => {
    const s = standIn(null);
    s.updates.follow();
    await settle();
    s.call.mockResolvedValue({ version: "0.2.0" });
    s.clock.at = MINUTE - 1;
    s.updates.refresh();
    await settle();
    expect(s.call).toHaveBeenCalledTimes(1);
    s.clock.at = MINUTE;
    s.updates.refresh();
    await settle();
    expect(s.call).toHaveBeenCalledTimes(2);
    expect(s.call).toHaveBeenLastCalledWith("latest_release", { beta: false });
    expect(s.updates.state.get().found?.version).toBe("0.2.0");
  });

  it("asks again right after a check that failed", async () => {
    const s = standIn({ version: "0.2.0" });
    s.call.mockRejectedValueOnce(new Error("offline"));
    s.updates.follow();
    await settle();
    expect(s.updates.state.get().found).toBeNull();
    s.updates.refresh();
    await settle();
    expect(s.call).toHaveBeenCalledTimes(2);
    expect(s.updates.state.get().found?.version).toBe("0.2.0");
  });

  it("asks nothing as the panel opens with the check off or not yet followed", async () => {
    const s = standIn({ version: "0.2.0" });
    s.updates.refresh();
    s.settings.port.set("checkUpdates", false);
    s.updates.follow();
    s.clock.at = 60 * MINUTE;
    s.updates.refresh();
    await settle();
    expect(s.call).not.toHaveBeenCalled();
  });

  it("retries a failed check at 3, 10, 20 and 40 s, then each minute, 12 times", async () => {
    vi.useFakeTimers();
    const s = standIn(null);
    s.call.mockRejectedValue(new Error("offline"));
    s.updates.follow();
    const calls: number[] = [];
    for (const ms of [0, 3000, 10_000, 20_000, 40_000, 60_000]) {
      await vi.advanceTimersByTimeAsync(ms);
      calls.push(s.call.mock.calls.length);
    }
    expect(calls).toEqual([1, 2, 3, 4, 5, 6]);
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    expect(s.call).toHaveBeenCalledTimes(13);
    vi.useRealTimers();
  });

  it("tries no more once a check answers, the check is off or it stops following", async () => {
    vi.useFakeTimers();
    const answers = standIn({ version: "0.2.0" });
    answers.call.mockRejectedValueOnce(new Error("offline"));
    answers.updates.follow();
    await vi.advanceTimersByTimeAsync(3000);
    expect(answers.updates.state.get().found?.version).toBe("0.2.0");
    const off = standIn(null);
    off.call.mockRejectedValue(new Error("offline"));
    off.updates.follow();
    await vi.advanceTimersByTimeAsync(0);
    off.settings.port.set("checkUpdates", false);
    const stopped = standIn(null);
    stopped.call.mockRejectedValue(new Error("offline"));
    const stop = stopped.updates.follow();
    await vi.advanceTimersByTimeAsync(0);
    stop();
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    expect([answers, off, stopped].map((s) => s.call.mock.calls.length)).toEqual([2, 1, 1]);
    vi.useRealTimers();
  });
});
