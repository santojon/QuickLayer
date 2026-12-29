// The battery as the client tells it. Its registration hands back nothing to take it off, so one
// reader serves every copy of the plugin the client loads, kept on the client's global object;
// each copy reads the last report it holds.
import { type Battery, type BatteryReport, createBattery } from "@open-gaming-tools/steam";
import {
  type BatterySource,
  type PowerSource,
  powerFromBattery,
} from "@shelveslabs/quicklayer-core";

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

type Reading = ReturnType<BatterySource["current"]>;

/** The battery's state, `external` while on external power without charging. */
function stateOf(report: BatteryReport): string {
  const state = STATES[report.state ?? 0] ?? "unknown";
  return state !== "charging" && (report.power ?? 0) >= EXTERNAL_POWER ? "external" : state;
}

/** A battery report as the engine reads it: no level without a battery. */
export function readingOf(report: BatteryReport | undefined): Reading {
  if (report === undefined) return null;
  if (!report.hasBattery) return { state: "none" };
  const state = stateOf(report);
  return report.level === undefined
    ? { state }
    : { state, level: Math.min(100, Math.max(0, report.level * 100)) };
}

// Only a relay that reads as a battery reader is taken; any other is replaced.
function keptReader(scope: object): Battery | undefined {
  const found: unknown = Reflect.get(scope, RELAY);
  const reads = typeof found === "object" && found !== null && "last" in found;
  return reads && typeof found.last === "function" ? (found as Battery) : undefined;
}

function relayOf(scope: object): Battery | undefined {
  const found = keptReader(scope);
  if (found) return found;
  const battery = createBattery({ global: scope });
  battery.subscribe(() => {});
  if (!battery.report().registered) return undefined;
  Object.defineProperty(scope, RELAY, { value: battery, configurable: true });
  return battery;
}

/** The battery source, or none on a client without the registration. */
export function batterySource(scope: object): BatterySource | undefined {
  const battery = relayOf(scope);
  return battery && { current: () => readingOf(battery.last()) };
}

/** The battery as the engine's power source: what feeds the device and the level. */
export function powerSource(scope: object): PowerSource | undefined {
  const battery = batterySource(scope);
  return battery && powerFromBattery(battery);
}
