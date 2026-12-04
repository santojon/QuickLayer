// The battery as the client tells it. Its registration hands back nothing to take it off, so one
// registration serves every copy of the plugin the client loads, through a relay kept on the
// client's global object; each copy reads the last report it holds.
import type { BatterySource } from "@shelveslabs/quicklayer-core";
import { memberOf, methodOf, numberOf } from "./shape";

const RELAY = Symbol.for("quicklayer.battery");

// The client's battery states: unknown, discharging, charging and full. Full reads as external
// power: the device is not charging.
const STATES: Readonly<Record<number, string>> = {
  0: "unknown",
  1: "discharging",
  2: "charging",
  3: "external",
};

// The client's power states: 0 unknown, 1 on the battery, 2 and up on external power.
const EXTERNAL_POWER = 2;

interface Relay {
  last: unknown;
}

type Reading = ReturnType<BatterySource["current"]>;

/** The battery's state, `external` while on external power without charging. */
function stateOf(report: unknown): string {
  const state = STATES[numberOf(memberOf(report, "eBatteryState")) ?? 0] ?? "unknown";
  const power = numberOf(memberOf(report, "eACState")) ?? 0;
  return state !== "charging" && power >= EXTERNAL_POWER ? "external" : state;
}

/** A battery report as the engine reads it: no level without a battery. */
export function readingOf(report: unknown): Reading {
  if (report === undefined) return null;
  if (memberOf(report, "bHasBattery") !== true) return { state: "none" };
  const state = stateOf(report);
  const level = numberOf(memberOf(report, "flLevel"));
  return level === undefined
    ? { state }
    : { state, level: Math.min(100, Math.max(0, level * 100)) };
}

function relayOf(scope: object, steam: unknown): Relay | undefined {
  const found = Reflect.get(scope, RELAY) as Relay | undefined;
  if (found) return found;
  const register = methodOf(memberOf(steam, "System"), "RegisterForBatteryStateChanges");
  if (!register) return undefined;
  const made: Relay = { last: undefined };
  register((report: unknown) => {
    made.last = report;
  });
  Object.defineProperty(scope, RELAY, { value: made, configurable: true });
  return made;
}

/** The battery source, or none on a client without the registration. */
export function batterySource(scope: object, steam: unknown): BatterySource | undefined {
  try {
    const relay = relayOf(scope, steam);
    return relay && { current: () => readingOf(relay.last) };
  } catch {
    return undefined;
  }
}
