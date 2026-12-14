import { memoryKeyValue } from "@shelveslabs/quicklayer-core";
import { describe, expect, it, vi } from "vitest";
import { settingsOver } from "../src/settings";
import { foundIn, updatesOver } from "../src/updates";

const settle = () => new Promise((done) => setTimeout(done, 0));

function standIn(answer: unknown) {
  const settings = settingsOver(memoryKeyValue(), vi.fn());
  const device = memoryKeyValue();
  const call = vi.fn(async () => answer);
  const updates = updatesOver(call, settings.port, device, vi.fn());
  return { settings, device, call, updates };
}

describe("the update check", () => {
  it("reads a version and its notes, and nothing else", () => {
    expect(foundIn({ version: "1.2.0", notes: "Fixes" })).toEqual({
      version: "1.2.0",
      notes: "Fixes",
    });
    expect(foundIn({ version: "1.2.0", notes: "" })).toEqual({ version: "1.2.0" });
    expect(foundIn(null)).toBeNull();
    expect(foundIn({ version: 3 })).toBeNull();
  });

  it("asks only once it follows the switches, and on the beta channel when chosen", async () => {
    const s = standIn({ version: "1.2.0" });
    expect(s.call).not.toHaveBeenCalled();
    const stop = s.updates.follow();
    await settle();
    expect(s.call).toHaveBeenCalledWith("latest_release", { beta: false });
    expect(s.updates.state.get().found).toEqual({ version: "1.2.0" });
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
});
