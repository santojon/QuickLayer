// Play as the engine records it, from the client's app lifecycle: starts and stops, sleeps and
// wakes, and the user's activity. An event the reader inferred reaches the engine as uncertain.
import type { AppLifecycle, AppLifecycleEvent, RunningApp } from "@open-gaming-tools/steam";
import {
  type CaptureSignal,
  type CaptureSink,
  type CaptureSource,
  isAppId,
} from "@shelveslabs/quicklayer-core";

export const SOURCE_ID = "steam:app-lifecycle";

function started(appId: number, name: string | undefined, snapshot: boolean): CaptureSignal {
  return { kind: "app.start", appId, ...(name ? { name } : {}), ...(snapshot ? { snapshot } : {}) };
}

function appSignal(event: AppLifecycleEvent): CaptureSignal | null {
  if (!isAppId(event.appId)) return null;
  return event.kind === "app.start"
    ? started(event.appId, event.name, !event.exact)
    : { kind: "app.stop", appId: event.appId, ...(!event.exact && { uncertain: true }) };
}

function sleepSignal(event: AppLifecycleEvent): CaptureSignal {
  const kind = event.kind === "suspend" ? "suspend" : "resume";
  return event.exact ? { kind } : { kind, uncertain: true };
}

function activitySignal(event: AppLifecycleEvent): CaptureSignal {
  return { kind: "idle", state: event.kind === "idle" ? "idle" : "active" };
}

const SIGNALS: Readonly<
  Record<AppLifecycleEvent["kind"], (e: AppLifecycleEvent) => CaptureSignal | null>
> = {
  "app.start": appSignal,
  "app.stop": appSignal,
  suspend: sleepSignal,
  resume: sleepSignal,
  active: activitySignal,
  idle: activitySignal,
};

export const signalOf = (event: AppLifecycleEvent): CaptureSignal | null =>
  SIGNALS[event.kind]?.(event) ?? null;

// An app already running when capture starts: dated by its start when the reader heard it, and a
// snapshot otherwise.
function reconcile(app: RunningApp, sink: CaptureSink): void {
  if (isAppId(app.appId)) sink(started(app.appId, app.name, app.since === undefined), app.since);
}

/** The source over the lifecycle; unavailable on a client that sends no app notices. */
export function lifecycleSource(lifecycle: AppLifecycle): CaptureSource {
  return {
    id: SOURCE_ID,
    start(sink) {
      if (!lifecycle.report().notices.includes("lifetime")) return null;
      const off = lifecycle.subscribe((event) => {
        const signal = signalOf(event);
        if (signal) sink(signal, event.at);
      });
      for (const app of lifecycle.running()) reconcile(app, sink);
      return { stop: off };
    },
  };
}
