// The games' saves, which only the compiled backend reads, with the achievements the client gives,
// and Reentry over both.
import {
  type AchievementsSource,
  createAchievementsProvider,
  createSavesClient,
} from "@open-gaming-tools/game-progress";
import type { AppStore } from "@open-gaming-tools/steam";
import { type Engine, systemClock } from "@shelveslabs/quicklayer-core";
import {
  createReentry,
  createSavesReading,
  type ReentryPort,
  type SavesPort,
} from "@shelveslabs/quicklayer-core/presentation";
import type { ShSettingsPort } from "@shelveslabs/ui";
import type { Call } from "./loader";
import { limited } from "./storage";

// The backend gives the list's download thirty seconds and reads the list after it.
const CALL_LIMIT_MS = 60_000;

export interface Progress {
  readonly saves: SavesPort;
  readonly reentry: ReentryPort;
  /** Follows the settings and the sessions; returns the stop. */
  follow(): () => void;
}

export interface ProgressParts {
  readonly call: Call;
  readonly apps: Pick<AppStore, "achievementsRead">;
  readonly settings: ShSettingsPort;
  readonly engine: Engine;
  readonly scope: Window;
  readonly warn: (what: string, error?: unknown) => void;
}

// From this number on an app id is a shortcut's. One without a list always reads as unread, and
// that is no failure to report.
const FIRST_SHORTCUT = 0x8000_0000;
const unread = (appId: number) => (appId >= FIRST_SHORTCUT ? [] : undefined);

/** The client's achievements: an empty list for an app that has none, nothing for one not read. */
export function clientAchievements(apps: Pick<AppStore, "achievementsRead">): AchievementsSource {
  return {
    async achievements(appId) {
      const found = await apps.achievementsRead(appId);
      if (found.state === "read") return found.achievements;
      return found.state === "none" ? [] : unread(appId);
    },
  };
}

function everyIn(scope: Window) {
  return (run: () => void, ms: number) => {
    const timer = scope.setInterval(run, ms);
    return () => scope.clearInterval(timer);
  };
}

export function gameProgress(parts: ProgressParts): Progress {
  const { settings, engine, warn: onError } = parts;
  const saves = createSavesReading({
    saves: createSavesClient(limited(parts.call, CALL_LIMIT_MS)),
    settings,
    engine,
    onError,
  });
  const reentry = createReentry({
    achievements: createAchievementsProvider({ source: clientAchievements(parts.apps) }),
    reading: saves,
    settings,
    engine,
    clock: systemClock,
    every: everyIn(parts.scope),
    onError,
  });
  return {
    saves,
    reentry,
    follow() {
      const stops = [saves.follow(), reentry.follow()];
      return () => {
        for (const stop of stops) stop();
      };
    },
  };
}
